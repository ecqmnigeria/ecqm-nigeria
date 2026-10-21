
import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireAdminId } from "./helpers";
import { todayKey, fmtTime, gunLabel } from "./util";
import { getQueue, getWaitingDrivers, notifyUser, promoteNextInQueue, releaseStation, renumberQueue } from "./bookingCore";
import { GRACE_PERIOD_MINUTES } from "./util";

/** All bookings for a day (admin), with user + station names. */
export const dayBookings = query({
  args: { date: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAdminId(ctx);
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
          };
        }),
    );
  },
});

/** Queue with user details (admin): FIFO entries first, then slot holders. */
export const queueDetail = query({
  args: { date: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAdminId(ctx);
    const dateKey = args.date ?? todayKey();
    const waiting = await getWaitingDrivers(ctx, dateKey);
    return await Promise.all(
      waiting.map(async (b, i) => {
        const user = await ctx.db.get(b.userId);
        return {
          position: i + 1,
          bookingId: b._id,
          name: user?.name ?? user?.email ?? "Driver",
          email: user?.email ?? null,
          joinedAt: b.createdAt,
          isQueued: b.isQueued,
          slotStartTime: b.slotStartTime ?? null,
        };
      }),
    );
  },
});

/** Admin overview: stations + today's active sessions at a glance. */
export const overview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminId(ctx);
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
    await requireAdminId(ctx);
    const booking = await ctx.db.get(args.bookingId);
    if (!booking) throw new Error("Booking not found.");
    if (["cancelled", "completed", "no_show"].includes(booking.status)) {
      throw new Error("Booking is already closed.");
    }
    const now = Date.now();
    const wasCharging = booking.status === "charging";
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
    await requireAdminId(ctx);
    const station = await ctx.db.get(args.stationId);
    if (!station) throw new Error("Station not found.");
    if (station.status !== "occupied" || !station.currentBookingId) {
      throw new Error("No EV is charging in this gun.");
    }
    const booking = await ctx.db.get(station.currentBookingId);
    if (!booking) throw new Error("Active booking not found.");
    const now = Date.now();
    await ctx.db.patch(booking._id, {
      status: "completed",
      completedAt: now,
      notifiedFullyCharged: true,
      graceDeadline: now + GRACE_PERIOD_MINUTES * 60_000,
      // Bay handed back immediately (admin confirmed the EV is gone/charging
      // done) — closes the driver's move-EV card.
      releasedAt: now,
      updatedAt: now,
    });
    await ctx.db.patch(station._id, {
      status: "available",
      currentBookingId: undefined,
    });
    await notifyUser(ctx, {
      userId: booking.userId,
      bookingId: booking._id,
      type: "fully_charged",
      title: "Your EV is fully charged!",
      message: `Your EV is fully charged! Please move your vehicle from ${gunLabel(station)} within ${GRACE_PERIOD_MINUTES} minutes.`,
      payload: {
        station: gunLabel(station),
        location: station.location ?? "",
        graceMinutes: GRACE_PERIOD_MINUTES,
      },
    });
    await promoteNextInQueue(ctx, booking.bookingDate, now);
    return { ok: true, graceDeadline: now + GRACE_PERIOD_MINUTES * 60_000 };
  },
});

/**
 * Admin: mark the user's EV as moved for a completed session (idempotent).
 * Stamps releasedAt — the driver's "I've moved my EV" button disappears on
 * their dashboard, the bay is freed and the queue advances (ECQM 08).
 */
export const adminClearBay = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    await requireAdminId(ctx);
    const booking = await ctx.db.get(args.bookingId);
    if (!booking) throw new Error("Booking not found.");
    // Already marked (by the driver or a previous admin action) — no-op so
    // the button is safe to tap twice.
    if (booking.releasedAt !== undefined) return { ok: true, already: true };
    const now = Date.now();
    await releaseStation(ctx, booking, now);
    await ctx.db.patch(booking._id, { updatedAt: now });
    await promoteNextInQueue(ctx, booking.bookingDate, now);
    return { ok: true };
  },
});

/** Admin: nudge a queue position (move user to front). */
export const adminPrioritize = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    await requireAdminId(ctx);
    const target = await ctx.db.get(args.bookingId);
    if (!target || !target.isQueued) throw new Error("Not a queued booking.");
    const dateKey = target.bookingDate;
    const now = Date.now();
    const q = await getQueue(ctx, dateKey);
    const targetPos = q.findIndex((b) => b._id === target._id);
    if (targetPos <= 0) return { ok: true };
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
      payload: { when: dateKey, queuePosition: "1" },
    });
    return { ok: true };
  },
});

/** Admin: force-start a confirmed booking's charging session now. */
export const adminForceStart = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    await requireAdminId(ctx);
    const booking = await ctx.db.get(args.bookingId);
    if (!booking) throw new Error("Booking not found.");
    if (booking.status !== "confirmed" || booking.isQueued) {
      throw new Error("Only confirmed, non-queued bookings can be started.");
    }
    const now = Date.now();
    const settingsRow = await ctx.db.query("businessSettings").first();
    const sessionMs = (settingsRow?.slotDurationMinutes ?? 45) * 60_000;
    // The session runs for the configured duration from the force-start
    // moment — the sweep completes it (ECQM 06 · Charging Time Up) at this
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
