import { v } from "convex/values";
import { Id } from "./_generated/dataModel";
import { query, mutation } from "./_generated/server";
import { ensureSettings, requireUserId } from "./helpers";
import {
  estimateSessionCoins,
  fmtTime,
  gunLabel,
  pricingFrom,
  todayKey,
} from "./util";
import { chargeSessionEnergy, getWallet } from "./wallet";
import {
  buildSlots,
  createBooking,
  getQueue,
  notifyUser,
  promoteNextInQueue,
  releaseStation,
  renumberQueue,
  type SlotInfo,
} from "./bookingCore";

/**
 * Driver-facing booking module: every query and mutation the user dashboard
 * and the booking screen call (api.appBookings.*). Shared booking logic lives
 * in bookingCore.createBooking; lifecycle helpers (queue, release, promotion)
 * live in bookingCore as well.
 */

/* ---------------- Queries ---------------- */

/** Live slot grid for a date with each window's free-gun count. */
export const allSlots = query({
  args: { date: v.string() },
  handler: async (ctx, args): Promise<SlotInfo[]> => {
    const { date } = args;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
    return await buildSlots(ctx, date);
  },
});

/** The signed-in driver's active booking for today (null when none). */
export const myToday = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const today = todayKey();
    const mine = (
      await ctx.db
        .query("bookings")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect()
    )
      .filter(
        (b) =>
          b.bookingDate === today &&
          (["pending", "confirmed", "charging"].includes(b.status) ||
            (b.status === "completed" && b.releasedAt === undefined)),
      )
      .sort((a, b) => b.createdAt - a.createdAt);
    const b = mine[0];
    if (!b) return null;

    const station = b.stationId ? await ctx.db.get(b.stationId) : null;
    return {
      _id: b._id,
      status: b.status,
      bookingDate: b.bookingDate,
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
      // Pay-as-you-go figures for the session card.
      energyKwh: b.energyKwh ?? null,
      coinsCharged: b.coinsCharged ?? null,
      overtimeMinutes: b.overtimeMinutes ?? null,
      overtimeCoins: b.overtimeCoins ?? null,
    };
  },
});

/** Today's capacity summary for the stat strip and the admin slot monitor. */
export const daySummary = query({
  args: {},
  handler: async (ctx) => {
    await requireUserId(ctx);
    const today = todayKey();
    const slots = await buildSlots(ctx, today);
    const now = Date.now();
    const remaining = slots.filter((s) => s.endTs > now);
    const slotsTotal = remaining.reduce((n, s) => n + s.capacity, 0);
    const slotsRemaining = remaining.reduce(
      (n, s) =>
        n + (s.status === "available" ? Math.max(0, s.capacity - s.booked) : 0),
      0,
    );
    const fullWindows = remaining.filter((s) => s.status === "full").length;
    const nextSlotStart =
      remaining.find((s) => s.status === "available")?.startTs ?? null;
    // "Drivers in queue" counts every waiter: the global pool plus everyone
    // holding a place on a specific gun's independent waitlist.
    const waiting = (
      await ctx.db
        .query("bookings")
        .withIndex("by_date", (q) => q.eq("bookingDate", today))
        .collect()
    ).filter((b) => b.isQueued && b.status === "confirmed");
    return {
      slotsRemaining,
      slotsTotal,
      fullWindows,
      allFull: remaining.length > 0 && slotsRemaining === 0,
      nextSlotStart,
      queueLength: waiting.length,
    };
  },
});

/**
 * Waitlists for a date, in position order, with driver names. Entries carry
 * `gun` (label of the specific charging gun they're waiting for) or null for
 * the global pool behind auto-assignment, so the UI renders one list per
 * gun plus the general waitlist. Positions are per-queue, exactly as the
 * booking engine stores them.
 */
export const queue = query({
  args: { date: v.string() },
  handler: async (ctx, args) => {
    await requireUserId(ctx);
    const dateKey = args.date;
    const rows = (
      await ctx.db
        .query("bookings")
        .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
        .collect()
    )
      .filter((b) => b.isQueued && b.status === "confirmed")
      .sort((a, b) => {
        // Global pool first, then guns by station id; stored position breaks
        // ties inside a queue.
        if ((a.stationId === undefined) !== (b.stationId === undefined)) {
          return a.stationId === undefined ? -1 : 1;
        }
        return (
          (a.stationId ?? "").localeCompare(b.stationId ?? "") ||
          (a.queuePosition ?? 0) - (b.queuePosition ?? 0)
        );
      });
    // Positions are per-queue: walk each group, assigning 1..N within it.
    const positions = new Map<string, number>();
    const withPos = rows.map((b) => {
      const key = b.stationId ?? "global";
      const pos = (positions.get(key) ?? 0) + 1;
      positions.set(key, pos);
      return { b, pos };
    });
    return Promise.all(
      withPos.map(async ({ b, pos }) => {
        const user = await ctx.db.get(b.userId);
        const station = b.stationId ? await ctx.db.get(b.stationId) : null;
        return {
          position: pos,
          bookingId: b._id,
          name: user?.name ?? user?.email ?? "Guest",
          userId: b.userId,
          gun: station ? gunLabel(station) : null,
        };
      }),
    );
  },
});

/** The driver's booking history, newest first. */
export const myBookings = query({
  args: { limit: v.number() },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const rows = (
      await ctx.db
        .query("bookings")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect()
    ).sort((a, b) => b.createdAt - a.createdAt);
    const limited = rows.slice(0, args.limit);
    return Promise.all(
      limited.map(async (b) => {
        const station = b.stationId ? await ctx.db.get(b.stationId) : null;
        return {
          _id: b._id,
          bookingDate: b.bookingDate,
          status: b.status,
          isQueued: b.isQueued,
          queuePosition: b.queuePosition ?? null,
          slotStartTime: b.slotStartTime ?? null,
          slotEndTime: b.slotEndTime ?? null,
          stationName: station ? gunLabel(station) : null,
          stationLocation: station?.location ?? null,
        };
      }),
    );
  },
});

/**
 * Charging-gun picker for the booking screen: every gun with its physical
 * station and location, plus whether it can still be booked for the chosen
 * day. A gun is bookable when it isn't in maintenance and no live booking
 * claims it that day — the same day-claim rule the booking path itself uses.
 * The UI groups these rows by station and lets the driver select the exact
 * gun before picking a slot window.
 */
export const stations = query({
  args: { date: v.string() },
  handler: async (ctx, args) => {
    await requireUserId(ctx);
    const dateKey = args.date;
    const all = (await ctx.db.query("chargingStations").collect()).sort(
      (a, b) => a.orderIndex - b.orderIndex,
    );
    // Every gun is selectable even when busy: booking a claimed gun puts the
    // driver on that gun's own waitlist (position shown live below), so the
    // picker needs each gun's current waitlist size — plus whether ANY live
    // claim (a direct slot or an active session) sits on the gun for the
    // chosen day, which is what "free vs booked" means in the picker.
    const dayQueued = (
      await ctx.db
        .query("bookings")
        .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
        .collect()
    );
    const waiters = new Map<Id<"chargingStations">, number>();
    const claimed = new Set<Id<"chargingStations">>();
    for (const b of dayQueued) {
      if (b.stationId === undefined) continue;
      if (
        b.isQueued &&
        b.status === "confirmed"
      ) {
        waiters.set(b.stationId!, (waiters.get(b.stationId!) ?? 0) + 1);
      }
      if (
        b.stationId &&
        b.releasedAt === undefined &&
        ["pending", "confirmed", "charging", "completed"].includes(b.status)
      ) {
        claimed.add(b.stationId);
      }
    }
    return all.map((s) => ({
      _id: s._id,
      label: gunLabel(s),
      stationName: s.name,
      gun: s.gun ?? null,
      location: s.location ?? null,
      status: s.status,
      // Only guns the admin marked Available for today are bookable.
      bookable: s.status !== "maintenance" && s.adminOpen === true,
      claimed: claimed.has(s._id),
      waiters: waiters.get(s._id) ?? 0,
    }));
  },
});

/* ---------------- Mutations ---------------- */

/** Book a slot window — the system assigns a free charging gun. */
export const bookSlot = mutation({
  args: { date: v.string(), slotStart: v.number() },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return await createBooking(ctx, {
      userId,
      dateKey: args.date,
      slotStart: args.slotStart,
    });
  },
});

/** Hold a FIFO place in today's queue (no slot window). */
export const joinQueue = mutation({
  args: { date: v.string() },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return await createBooking(ctx, { userId, dateKey: args.date });
  },
});

/** Book a slot on the exact charging gun the driver picked. */
export const bookAtStation = mutation({
  args: {
    date: v.string(),
    slotStart: v.number(),
    stationId: v.id("chargingStations"),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return await createBooking(ctx, {
      userId,
      dateKey: args.date,
      slotStart: args.slotStart,
      desiredStationId: args.stationId,
    });
  },
});

/** Cancel the driver's active booking today (frees the bay / re-queues). */
export const cancelMine = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const today = todayKey();
    const booking = (
      await ctx.db
        .query("bookings")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect()
    )
      .filter(
        (b) =>
          b.bookingDate === today &&
          ["pending", "confirmed", "charging"].includes(b.status),
      )
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!booking) {
      throw new Error("You have no booking to cancel today.");
    }

    const now = Date.now();
    const wasCharging = booking.status === "charging";
    const wasQueued = booking.isQueued;

    // Cancelling mid-charge still bills the energy already delivered.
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
    await renumberQueue(ctx, booking.bookingDate);
    // Free the gun the booking held (station + booking bookkeeping).
    if (wasCharging || (!wasQueued && booking.stationId)) {
      await releaseStation(ctx, booking, now);
    }

    await notifyUser(ctx, {
      userId: booking.userId,
      bookingId: booking._id,
      type: "cancelled",
      title: "Booking cancelled",
      message: `Your booking for ${booking.bookingDate} has been cancelled.`,
      payload: { when: booking.bookingDate },
    });

    // Free bay → promote next in queue.
    if (wasCharging) {
      await promoteNextInQueue(ctx, booking.bookingDate, now);
    }

    return { ok: true };
  },
});

/** The driver confirms "I've started charging" on their turn. */
export const startCharging = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const today = todayKey();
    const booking = (
      await ctx.db
        .query("bookings")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect()
    )
      .filter(
        (b) =>
          b.bookingDate === today &&
          !b.isQueued &&
          ["pending", "confirmed"].includes(b.status),
      )
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!booking) {
      throw new Error("You don't have a confirmed slot to start today.");
    }
    if (booking.isQueued) {
      throw new Error("It's not your turn yet — you're still in the queue.");
    }
    if (booking.status !== "confirmed") {
      throw new Error("That session already started.");
    }

    // Pay-as-you-go gate: a session needs the coins the admin's pricing says
    // one full charge costs. Without them the driver tops up first, so nobody
    // can start charging on an empty (or debt-only) wallet.
    const settings = await ensureSettings(ctx);
    const pricing = pricingFrom(settings);
    const neededCoins = estimateSessionCoins(pricing, settings.slotDurationMinutes);
    const wallet = await getWallet(ctx, userId);
    const balance = wallet?.coins ?? 0;
    if (balance < neededCoins) {
      throw new Error(
        `Top up your wallet first — a ${settings.slotDurationMinutes}-minute session needs ${neededCoins} charge coins and you have ${balance}. Buy coins in the wallet card, then tap "I've started charging" again.`,
      );
    }

    const now = Date.now();
    // The session length is ALWAYS the admin's configured minutes, counted
    // from the moment charging actually starts. Starting early never adds
    // time, and starting late never shortens the driver's charge.
    const slotEndTime = now + settings.slotDurationMinutes * 60_000;
    await ctx.db.patch(booking._id, {
      status: "charging",
      chargingStartedAt: now,
      // The booked window becomes the real plug-in time so every countdown,
      // notification and settlement uses the same clock.
      slotStartTime: now,
      slotEndTime,
      readyNotifiedAt: undefined,
      updatedAt: now,
    });
    const station = booking.stationId ? await ctx.db.get(booking.stationId) : null;
    if (station) {
      await ctx.db.patch(station._id, {
        status: "occupied",
        currentBookingId: booking._id,
      });
    }

    await notifyUser(ctx, {
      userId,
      bookingId: booking._id,
      type: "charging_started",
      title: "Session started",
      message: `Your charging session at ${station ? gunLabel(station) : "the charging gun"} has started. Ends around ${fmtTime(slotEndTime)} — we'll alert you when your EV is fully charged.`,
      payload: {
        station: station ? gunLabel(station) : "",
        location: station?.location ?? "",
        endTime: fmtTime(slotEndTime),
        chargeMinutes: String(settings.slotDurationMinutes),
        coinsCharged: String(neededCoins),
      },
    });

    return { ok: true, slotEndTime };
  },
});

/** The driver confirms the EV is off the gun after "fully charged". */
export const confirmMoved = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const today = todayKey();
    const booking = (
      await ctx.db
        .query("bookings")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect()
    )
      .filter(
        (b) =>
          b.bookingDate === today &&
          b.status === "completed" &&
          b.releasedAt === undefined,
      )
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!booking) {
      throw new Error("Nothing to confirm — your session is fully settled.");
    }

    const now = Date.now();
    await ctx.db.patch(booking._id, {
      releasedAt: now,
      updatedAt: now,
    });
    if (booking.stationId) {
      const station = await ctx.db.get(booking.stationId);
      if (station && station.currentBookingId === booking._id) {
        // The EV is physically gone — hand the bay back and promote.
        await ctx.db.patch(station._id, {
          status: "available",
          currentBookingId: undefined,
        });
      }
    }
    await promoteNextInQueue(ctx, booking.bookingDate, now);

    return { ok: true };
  },
});
