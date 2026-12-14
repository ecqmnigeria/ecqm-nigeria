
import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import {
  requirePermission,
} from "./helpers";
import { PERMISSIONS } from "./rbac";
import { todayKey, fmtTime, gunLabel } from "./util";
import { getGunQueue, getQueue, getWaitingDrivers, notifyUser, promoteNextAtStation, promoteNextInQueue, releaseStation, renumberQueue } from "./bookingCore";
import { GRACE_PERIOD_MINUTES } from "./util";
import { chargeSessionEnergy } from "./wallet";

/** All bookings for a day (admin), with user + station names. */
export const dayBookings = query({
  args: { date: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.BOOKINGS_MANAGE);
    const dateKey = args.date ?? todayKey();
    const rows = await ctx.db
      .query("bookings")
      .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
      .collect();
    return await Promise.all(
      rows
        .sort((a, b) => (a.slotStartTime ?? a.createdAt) - (b.slotStartTime ?? b.createdAt))
        .map(async (b) => {
          const user = await ctx.db.get(b.userId);
          const station = b.stationId ? await ctx.db.get(b.stationId) : null;
          return {
            _id: b._id,
            userName: user?.name ?? user?.email ?? "Driver",
            userEmail: user?.email ?? null,
            status: b.status,
            isQueued: b.isQueued,
            queuePosition: b.queuePosition ?? null,
            slotStartTime: b.slotStartTime ?? null,
            slotEndTime: b.slotEndTime ?? null,
            chargingStartedAt: b.chargingStartedAt ?? null,
            completedAt: b.completedAt ?? null,
            graceDeadline: b.graceDeadline ?? null,
            releasedAt: b.releasedAt ?? null,
            stationName: station ? gunLabel(station) : null,
            stationLocation: station?.location ?? null,
            bookingDate: b.bookingDate,
            requestedMinutes: b.requestedMinutes ?? null,
            overtimeMinutes: b.overtimeMinutes ?? null,
            overtimeCoins: b.overtimeCoins ?? null,
            moveCode: b.moveCode ?? null,
            moveCodeRequestedAt: b.moveCodeRequestedAt ?? null,
          };
        }),
    );
  },
});

/**
 * Queue with user details (admin): the global waitlist first, then each
 * gun's own waitlist (gun-queued drivers keep their per-gun position), then
 * slot holders. Each queued row names the gun it waits for (null = any free
 * gun) — positions shown are per-queue, matching every email and the user
 * dashboard, never mixed across guns.
 */
export const queueDetail = query({
  args: { date: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.BOOKINGS_MANAGE);
    const dateKey = args.date ?? todayKey();
    const globalQ = await getQueue(ctx, dateKey);
    const stations = (await ctx.db.query("chargingStations").collect()).sort(
      (a, b) => a.orderIndex - b.orderIndex,
    );
    const gunQueues: { station: (typeof stations)[number]; entries: typeof globalQ }[] = [];
    for (const s of stations) {
      const entries = await getGunQueue(ctx, dateKey, s._id);
      if (entries.length > 0) {
        gunQueues.push({ station: s, entries });
      }
    }
    const slotHolders = await getWaitingDrivers(ctx, dateKey);
    // Render order: global pool, then gun boards, then slot holders (deduped).
    const listedIds = new Set([...globalQ, ...gunQueues.flatMap((g) => g.entries)].map((b) => b._id));
    const extraSlotHolders = slotHolders.filter((b) => !listedIds.has(b._id));
    const rows: {
      b: typeof globalQ[number];
      position: number;
      gunLabel: string | null;
    }[] = [
      ...globalQ.map((b, i) => ({ b, position: i + 1, gunLabel: null })),
      ...gunQueues.flatMap((g) =>
        g.entries.map((b, i) => ({ b, position: i + 1, gunLabel: gunLabel(g.station) })),
      ),
      ...extraSlotHolders.map((b) => ({ b, position: 0, gunLabel: null })),
    ];
    return await Promise.all(
      rows.map(async ({ b, position, gunLabel: gun }) => {
        const user = await ctx.db.get(b.userId);
        return {
          position,
          bookingId: b._id,
          name: user?.name ?? user?.email ?? "Driver",
          email: user?.email ?? null,
          joinedAt: b.createdAt,
          isQueued: b.isQueued,
          slotStartTime: b.slotStartTime ?? null,
          gun: gun ?? null,
        };
      }),
    );
  },
});

/** Admin overview: stations + today's active sessions at a glance. */
export const overview = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, PERMISSIONS.BOOKINGS_MANAGE);
    const today = todayKey();
    const now = Date.now();
    const stations = await ctx.db.query("chargingStations").collect();
    const sorted = stations.sort((a, b) => a.orderIndex - b.orderIndex);
    const todays = await ctx.db
      .query("bookings")
      .withIndex("by_date", (q) => q.eq("bookingDate", today))
      .collect();
    const queue = await getWaitingDrivers(ctx, today);
    const active = todays.filter((b) =>
      ["pending", "confirmed", "charging"].includes(b.status),
    );

    const stationViews = await Promise.all(
      sorted.map(async (s) => {
        const booking = s.currentBookingId
          ? await ctx.db.get(s.currentBookingId)
          : null;
        const user = booking ? await ctx.db.get(booking.userId) : null;
        const overdue =
          booking?.graceDeadline !== undefined && booking.graceDeadline < now;
        const awaitingStart =
          booking?.status === "confirmed" && booking.turnAt !== undefined;
        return {
          _id: s._id,
          name: gunLabel(s),
          gun: s.gun ?? null,
          location: s.location ?? null,
          status: s.status,
          adminOpen: s.adminOpen === true,
          booking: booking
            ? {
                _id: booking._id,
                userName: user?.name ?? user?.email ?? "Driver",
                status: booking.status,
                awaitingStart,
                slotStartTime: booking.slotStartTime ?? null,
                slotEndTime: booking.slotEndTime ?? null,
                chargingStartedAt: booking.chargingStartedAt ?? null,
                graceDeadline: booking.graceDeadline ?? null,
                overdue,
                overtimeMinutes: booking.overtimeMinutes ?? null,
                overtimeCoins: booking.overtimeCoins ?? null,
                moveCode: booking.moveCode ?? null,
                moveCodeRequestedAt: booking.moveCodeRequestedAt ?? null,
              }
            : null,
        };
      }),
    );

    // Bays stuck occupied past grace (driver hasn't confirmed move) and
    // sessions that actually escalated to ops today.
    const escalations = todays.filter(
      (b) => b.status === "completed" && b.escalationSentAt !== undefined,
    ).length;

    return {
      stations: stationViews,
      queueLength: queue.length,
      activeCount: active.length,
      completedToday: todays.filter((b) => b.status === "completed").length,
      cancelledToday: todays.filter((b) => b.status === "cancelled").length,
      escalations,
    };
  },
});

/** Admin: cancel any booking. */
export const adminCancel = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.BOOKINGS_MANAGE);
    const booking = await ctx.db.get(args.bookingId);
    if (!booking) throw new Error("Booking not found.");
    if (["cancelled", "completed", "no_show"].includes(booking.status)) {
      throw new Error("Booking is already closed.");
    }
    const now = Date.now();
    const wasCharging = booking.status === "charging";
    // A cancelled session still pays for the energy it delivered — the
    // pay-per-kWh wallet must not be escapable by cancelling mid-charge.
    if (wasCharging && booking.chargingStartedAt !== undefined) {
      const gunStation = booking.stationId
        ? await ctx.db.get(booking.stationId)
        : null;
      const settled = await chargeSessionEnergy(ctx, {
        userId: booking.userId,
        bookingId: booking._id,
        gunLabel: gunStation ? gunLabel(gunStation) : "the charging gun",
        startedAt: booking.chargingStartedAt,
        endedAt: now,
      });
      await ctx.db.patch(booking._id, {
        energyKwh: settled.kwh,
        coinsCharged: settled.coins,
        settledAt: now,
      });
    }
    await ctx.db.patch(booking._id, {
      status: "cancelled",
      isQueued: false,
      queuePosition: undefined,
      updatedAt: now,
    });
    // Compact the queue so positions behind the leaver walk up immediately.
    if (booking.isQueued) await renumberQueue(ctx, booking.bookingDate);
    if (booking.stationId) {
      const station = await ctx.db.get(booking.stationId);
      if (station && station.currentBookingId === booking._id) {
        await ctx.db.patch(station._id, {
          status: "available",
          currentBookingId: undefined,
        });
        // A freed bay serves its own waitlist first — hand it to the head
        // driver who booked this exact gun before global promotion runs.
        await promoteNextAtStation(ctx, station._id, booking.bookingDate, now);
      }
    }
    await notifyUser(ctx, {
      userId: booking.userId,
      bookingId: booking._id,
      type: "cancelled",
      title: "Booking cancelled",
      message: `Your booking for ${booking.bookingDate} was cancelled by the station operator.`,
      payload: { when: booking.bookingDate },
    });
    if (wasCharging) await promoteNextInQueue(ctx, booking.bookingDate, now);
    return { ok: true };
  },
});

/** Admin: mark an EV as fully charged (idempotent re-checks). */
export const adminMarkCharged = mutation({
  args: { stationId: v.id("chargingStations") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.BOOKINGS_MANAGE);
    const station = await ctx.db.get(args.stationId);
    if (!station) throw new Error("Station not found.");
    if (station.status !== "occupied" || !station.currentBookingId) {
      throw new Error("No EV is charging in this gun.");
    }
    const booking = await ctx.db.get(station.currentBookingId);
    if (!booking) throw new Error("Active booking not found.");
    const now = Date.now();
    // Bill the energy delivered before closing the session out.
    const settled =
      booking.status === "charging" && booking.chargingStartedAt !== undefined
        ? await chargeSessionEnergy(ctx, {
            userId: booking.userId,
            bookingId: booking._id,
            gunLabel: gunLabel(station),
            startedAt: booking.chargingStartedAt,
            endedAt: now,
          })
        : null;
    await ctx.db.patch(booking._id, {
      status: "completed",
      completedAt: now,
      notifiedFullyCharged: true,
      graceDeadline: now + GRACE_PERIOD_MINUTES * 60_000,
      // The EV is still physically in the gun — only "mark fully charged",
      // never "moved". The bay stays occupied and overtime keeps accruing
      // until the driver confirms the move (move code once past the first
      // minute) or an admin explicitly marks the EV moved.
      updatedAt: now,
      ...(settled
        ? {
            energyKwh: settled.kwh,
            coinsCharged: settled.coins,
            settledAt: now,
          }
        : {}),
    });
    await notifyUser(ctx, {
      userId: booking.userId,
      bookingId: booking._id,
      type: "fully_charged",
      title: "Your EV is fully charged!",
      message: `Your EV is fully charged! Please move your vehicle from ${gunLabel(station)} within ${GRACE_PERIOD_MINUTES} minutes.`,
      payload: {
        station: gunLabel(station),
        location: station.location ?? "the station premises",
        graceMinutes: GRACE_PERIOD_MINUTES,
      },
    });
    return { ok: true, graceDeadline: now + GRACE_PERIOD_MINUTES * 60_000 };
  },
});

/**
 * Admin: mark the user's EV as moved for a completed session (idempotent).
 * Stamps releasedAt — the driver's "I've moved my EV" button disappears on
 * their dashboard, the bay is freed and the queue advances (Pro-Code Solutions 08).
 */
export const adminClearBay = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.BOOKINGS_MANAGE);
    const booking = await ctx.db.get(args.bookingId);
    if (!booking) throw new Error("Booking not found.");
    // Already marked (by the driver or a previous admin action) — no-op so
    // the button is safe to tap twice.
    if (booking.releasedAt !== undefined) return { ok: true, already: true };
    const now = Date.now();
    await releaseStation(ctx, booking, now);
    await ctx.db.patch(booking._id, {
      moveCode: undefined,
      moveCodeRequestedAt: undefined,
      updatedAt: now,
    });
    await promoteNextInQueue(ctx, booking.bookingDate, now);
    return { ok: true };
  },
});

/**
 * Admin: issue the move code for an overstaying EV. The code is generated
 * here, shown to the operator, and entered by the driver after they physically
 * visit the station. It is the only way a driver can stop overtime once their
 * session is past its first minute.
 */
export const adminIssueMoveCode = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.BOOKINGS_MANAGE);
    const booking = await ctx.db.get(args.bookingId);
    if (!booking) throw new Error("Booking not found.");
    if (booking.status !== "completed" || booking.releasedAt !== undefined) {
      throw new Error("Only an overstaying, not-yet-moved EV needs a move code.");
    }
    const now = Date.now();
    const code = String(Math.floor(100_000 + Math.random() * 900_000));
    await ctx.db.patch(booking._id, {
      moveCode: code,
      moveCodeGeneratedAt: now,
      moveCodeRequestedAt: booking.moveCodeRequestedAt ?? now,
      updatedAt: now,
    });
    const station = booking.stationId
      ? await ctx.db.get(booking.stationId)
      : null;
    await notifyUser(ctx, {
      userId: booking.userId,
      bookingId: booking._id,
      type: "driver_escalation",
      title: "Your move code is ready",
      message: `Your move code for ${station ? gunLabel(station) : "your charging gun"} is ready. Collect it from the station operator at the desk, then enter it in Pro-Code Solutions to confirm your EV is moved and stop overtime.`,
      payload: {
        station: station ? gunLabel(station) : "the charging gun",
        location: station?.location ?? "the station premises",
        graceMinutes: GRACE_PERIOD_MINUTES,
      },
    });
    return { ok: true, code };
  },
});

/**
 * Admin: nudge a queue position (move user to front). Works on the entry's
 * OWN queue — the gun's waitlist for gun-queued drivers, the global pool for
 * auto-assigned ones — so boosting one driver never jumps another gun's line.
 */
export const adminPrioritize = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.BOOKINGS_MANAGE);
    const target = await ctx.db.get(args.bookingId);
    if (!target || !target.isQueued) throw new Error("Not a queued booking.");
    const dateKey = target.bookingDate;
    const now = Date.now();
    const q = target.stationId
      ? await getGunQueue(ctx, dateKey, target.stationId)
      : await getQueue(ctx, dateKey);
    const targetPos = q.findIndex((b) => b._id === target._id);
    if (targetPos <= 0) return { ok: true };
    const targetStation = target.stationId ? await ctx.db.get(target.stationId) : null;
    const stationLabel = targetStation ? gunLabel(targetStation) : "an open charging gun";
    const stationLocation = targetStation?.location ?? "the station premises";
    // Shift everyone ahead of target down by one.
    for (let i = targetPos - 1; i >= 0; i--) {
      await ctx.db.patch(q[i]._id, { queuePosition: i + 2, updatedAt: now });
    }
    await ctx.db.patch(target._id, { queuePosition: 1, updatedAt: now });
    // Final compaction pass makes this the single source of truth for order.
    await renumberQueue(ctx, dateKey);
    await notifyUser(ctx, {
      userId: target.userId,
      bookingId: target._id,
      type: "queue_update",
      title: "Queue priority updated",
      message: `You've been moved to the front of the queue for ${dateKey}.`,
      payload: {
        when: dateKey,
        queuePosition: "1",
        station: stationLabel,
        location: stationLocation,
      },
    });
    return { ok: true };
  },
});

/** Admin: force-start a confirmed booking's charging session now. */
export const adminForceStart = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.BOOKINGS_MANAGE);
    const booking = await ctx.db.get(args.bookingId);
    if (!booking) throw new Error("Booking not found.");
    if (booking.status !== "confirmed" || booking.isQueued) {
      throw new Error("Only confirmed, non-queued bookings can be started.");
    }
    const now = Date.now();
    const settingsRow = await ctx.db.query("businessSettings").first();
    const sessionMs = (settingsRow?.slotDurationMinutes ?? 45) * 60_000;
    // The session runs for the configured duration from the force-start
    // moment — the sweep completes it (Pro-Code Solutions 06 · Charging Time Up) at this
    // end time, whatever slot duration the admin has configured.
    await ctx.db.patch(booking._id, {
      status: "charging",
      chargingStartedAt: now,
      slotStartTime: now,
      slotEndTime: now + sessionMs,
      reminded: true,
      readyNotifiedAt: undefined,
      updatedAt: now,
    });
    if (booking.stationId) {
      await ctx.db.patch(booking.stationId, {
        status: "occupied",
        currentBookingId: booking._id,
      });
    }
    const station = booking.stationId ? await ctx.db.get(booking.stationId) : null;
    await notifyUser(ctx, {
      userId: booking.userId,
      bookingId: booking._id,
      type: "your_turn",
      title: "Charging session started",
      message: `Your charging session has started${booking.slotStartTime !== undefined ? ` (scheduled ${fmtTime(booking.slotStartTime)} UTC)` : ""}. Please plug in your EV.`,
      payload: {
        station: station ? gunLabel(station) : "",
        location: station?.location ?? "",
        chargeMinutes: String(settingsRow?.slotDurationMinutes ?? 45),
        graceMinutes: String(GRACE_PERIOD_MINUTES),
      },
    });
    return { ok: true, slotEndTime: now + sessionMs };
  },
});
