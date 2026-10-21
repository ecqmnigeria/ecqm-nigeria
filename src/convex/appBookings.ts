import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { requireUserId } from "./helpers";
import { todayKey, fmtTime, isValidDateKey, isWeekday, gunLabel } from "./util";
import { buildSlots, getQueue, getWaitingDrivers, notifyUser, promoteNextInQueue, releaseStation, renumberQueue, type SlotInfo } from "./bookingCore";

/**
 * Slot grid for the signed-in user. Full windows AND windows whose start time
 * has already passed are hidden entirely so the list always shows only
 * genuinely bookable times — as drivers book (and as the clock moves), taken
 * or passed slots disappear for everyone else.
 */
export const slots = query({
  args: { date: v.string() },
  handler: async (ctx, args): Promise<SlotInfo[]> => {
    await requireUserId(ctx);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) return [];
    const all = await buildSlots(ctx, args.date);
    const now = Date.now();
    return all.filter((s) => s.status === "available" && s.startTs > now);
  },
});

/**
 * Full day grid (every window with its status, including past/full) for the
 * booking UI. Callers must derive pass-due state against the current time —
 * Convex queries only re-run when DB rows change, not when the clock moves.
 */
export const allSlots = query({
  args: { date: v.string() },
  handler: async (ctx, args): Promise<SlotInfo[]> => {
    await requireUserId(ctx);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) return [];
    return await buildSlots(ctx, args.date);
  },
});

/** The signed-in user's bookings, newest first, with station names. */
export const myBookings = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const rows = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const sorted = rows.sort((a, b) => b.createdAt - a.createdAt);
    return await Promise.all(
      sorted.slice(0, args.limit ?? 50).map(async (b) => {
        const station = b.stationId ? await ctx.db.get(b.stationId) : null;
        return {
          _id: b._id,
          bookingDate: b.bookingDate,
          slotStartTime: b.slotStartTime ?? null,
          slotEndTime: b.slotEndTime ?? null,
          status: b.status,
          isQueued: b.isQueued,
          queuePosition: b.queuePosition ?? null,
          chargingStartedAt: b.chargingStartedAt ?? null,
          completedAt: b.completedAt ?? null,
          graceDeadline: b.graceDeadline ?? null,
          stationName: station ? gunLabel(station) : null,
          stationLocation: station?.location ?? null,
          createdAt: b.createdAt,
        };
      }),
    );
  },
});

/** The user's active booking today (any status still in play). */
export const myToday = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const today = todayKey();
    const rows = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const active = rows.find(
      (b) =>
        b.bookingDate === today &&
        (["pending", "confirmed", "charging"].includes(b.status) ||
          // Completed sessions awaiting "I've moved my EV" confirmation are
          // still live for the driver — the move button renders from this
          // query. Once the bay is handed back (driver confirmed, admin
          // cleared, or escalation closed it), releasedAt is stamped and the
          // session stops blocking the slot grid.
          (b.status === "completed" &&
            b.graceDeadline !== undefined &&
            b.releasedAt === undefined)),
    );
    if (!active) return null;
    const station = active.stationId ? await ctx.db.get(active.stationId) : null;
    return {
      _id: active._id,
      bookingDate: active.bookingDate,
      status: active.status,
      isQueued: active.isQueued,
      queuePosition: active.queuePosition ?? null,
      slotStartTime: active.slotStartTime ?? null,
      slotEndTime: active.slotEndTime ?? null,
      chargingStartedAt: active.chargingStartedAt ?? null,
      completedAt: active.completedAt ?? null,
      graceDeadline: active.graceDeadline ?? null,
      releasedAt: active.releasedAt ?? null,
      stationName: station ? gunLabel(station) : null,
      stationLocation: station?.location ?? null,
    };
  },
});

/** Public view of today's queue with position numbers (signed-in users). */
export const queue = query({
  args: { date: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireUserId(ctx);
    const dateKey = args.date ?? todayKey();
    const q = await getQueue(ctx, dateKey);
    return await Promise.all(
      q.map(async (b, i) => {
        const user = await ctx.db.get(b.userId);
        return {
          position: i + 1,
          bookingId: b._id,
          name: user?.name ?? user?.email ?? "Driver",
          userId: b.userId,
          slotStartTime: b.slotStartTime ?? null,
        };
      }),
    );
  },
});

/** Day summary: slots remaining today + queue length, for the stats strip. */
export const daySummary = query({
  args: {},
  handler: async (ctx) => {
    await requireUserId(ctx);
    const dateKey = todayKey();
    const slots = await buildSlots(ctx, dateKey);
    const now = Date.now();
    const upcoming = slots.filter((s) => s.status !== "past");

    // Free bay-slots across the whole day: decrements with every booking,
    // regardless of how many bays exist — so the stat moves for everyone.
    const freeBaySlots = upcoming.reduce(
      (acc, s) => acc + Math.max(0, s.capacity - s.booked),
      0,
    );
    // A window is full when every bay for it is taken.
    const fullWindows = upcoming.filter((s) => s.status === "full").length;
    const allFull =
      upcoming.length > 0 &&
      upcoming.every((s) => s.status === "full" || s.status === "maintenance");

    // "Drivers in queue" = everyone waiting for charging time today: FIFO
    // queue entries AND drivers holding a booked slot but not yet charging.
    const waiting = await getWaitingDrivers(ctx, dateKey);
    return {
      slotsRemaining: freeBaySlots,
      slotsTotal: freeBaySlots + upcoming.reduce((acc, s) => acc + s.booked, 0),
      fullWindows,
      allFull,
      nextSlotStart:
        upcoming.find((s) => s.status === "available")?.startTs ?? null,
      queueLength: waiting.length,
    };
  },
});

/** Join the queue without picking a slot (FIFO, assigned to first free moment). */
export const joinQueue = mutation({
  args: { date: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const dateKey = args.date ?? todayKey();
    if (dateKey < todayKey()) throw new Error("You can't queue for a past day.");
    if (!isWeekday(dateKey)) {
      throw new Error(
        "The station is closed on weekends — bookings are Monday to Friday.",
      );
    }
    const now = Date.now();

    const existing = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    if (
      existing.some(
        (b) =>
          b.bookingDate === dateKey &&
          ["pending", "confirmed", "charging"].includes(b.status),
      )
    ) {
      throw new Error("You already have an active booking for this day.");
    }

    const settingsRow = await ctx.db.query("businessSettings").first();
    const maxQueueSize = settingsRow?.maxQueueSize ?? 10;
    const slotDuration = settingsRow?.slotDurationMinutes ?? 45;

    // Compact stale positions first (a departed member must never inflate
    // this number) then place the new entry at the end of the clean 1..N.
    await renumberQueue(ctx, dateKey);
    const q = await getQueue(ctx, dateKey);
    if (q.length >= maxQueueSize) {
      throw new Error(`The queue for this day is full (${maxQueueSize} max).`);
    }

    const bookingId: Id<"bookings"> = await ctx.db.insert("bookings", {
      userId,
      bookingDate: dateKey,
      status: "confirmed",
      isQueued: true,
      queuePosition: q.length + 1,
      slotStartTime: undefined,
      slotEndTime: undefined,
      createdAt: now,
      updatedAt: now,
    });

    await notifyUser(ctx, {
      userId,
      bookingId,
      type: "booking_confirmed",
      title: "Added to queue",
      message: `You're #${q.length + 1} in the queue for ${dateKey}. We'll notify you when it's your turn.`,
      payload: {
        queuePosition: String(q.length + 1),
        when: dateKey,
        chargeMinutes: String(slotDuration),
      },
    });
    return { bookingId, queuePosition: q.length + 1 };
  },
});

/** Book a specific slot window — joins the queue if the window is full. */
export const bookSlot = mutation({
  args: { date: v.string(), slotStart: v.number() },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const dateKey = args.date;
    if (dateKey < todayKey()) throw new Error("You can't book a past day.");
    const now = Date.now();

    const existing = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    if (
      existing.some(
        (b) =>
          b.bookingDate === dateKey &&
          ["pending", "confirmed", "charging"].includes(b.status),
      )
    ) {
      throw new Error("You already have an active booking for this day.");
    }

    if (!isValidDateKey(dateKey)) {
      throw new Error("Date must be in YYYY-MM-DD format.");
    }
    if (!isWeekday(dateKey)) {
      throw new Error(
        "The station is closed on weekends — bookings are Monday to Friday.",
      );
    }
    // A window whose start time has already passed can't be booked — the
    // grid may still show it briefly if the page was open for a while.
    if (dateKey === todayKey() && args.slotStart <= now) {
      throw new Error("That time has already passed — pick a later slot.");
    }

    const settingsRow = await ctx.db.query("businessSettings").first();
    const duration = (settingsRow?.slotDurationMinutes ?? 45) * 60_000;
    const stations = await ctx.db.query("chargingStations").collect();
    const capacity = stations.filter((s) => s.status !== "maintenance").length;
    if (capacity === 0)
      throw new Error("All charging guns are under maintenance.");

    const dayBookings = await ctx.db
      .query("bookings")
      .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
      .collect();
    const overlapping = dayBookings.filter(
      (b) =>
        b.slotStartTime !== undefined &&
        ["pending", "confirmed", "charging"].includes(b.status) &&
        b.slotStartTime! < args.slotStart + duration &&
        (b.slotEndTime ?? 0) > args.slotStart,
    );

    // A bay may only be handed out if NO live booking still holds or claims
    // it. Window-overlap alone is not enough: a driver who started charging
    // late extends their real session end, so a later "free" window would
    // still hand out the same physically-occupied bay — creating ghost
    // "confirmed" bookings that sit outside the queue forever (no your_turn,
    // no queue_update, no turn_soon, never promoted). Any booking that still
    // owns a bay today (not yet released) blocks that bay for the day.
    const busyBays = new Set<Id<"chargingStations">>();
    for (const b of dayBookings) {
      if (
        b.stationId &&
        b.releasedAt === undefined &&
        ["pending", "confirmed", "charging", "completed"].includes(b.status)
      ) {
        busyBays.add(b.stationId);
      }
    }
    const freeBay = stations
      .filter((s) => s.status !== "maintenance" && !busyBays.has(s._id))
      .sort((a, b) => a.orderIndex - b.orderIndex)[0];

    if (overlapping.length >= capacity || !freeBay) {
      // Window full (or every bay is genuinely claimed) → enqueue instead of
      // rejecting, so the driver still gets a position and their turn.
      await renumberQueue(ctx, dateKey);
      const q = await getQueue(ctx, dateKey);
      const maxQueueSize = settingsRow?.maxQueueSize ?? 10;
      if (q.length >= maxQueueSize) {
        throw new Error(`The queue for this day is full (${maxQueueSize} max).`);
      }
      const bookingId: Id<"bookings"> = await ctx.db.insert("bookings", {
        userId,
        bookingDate: dateKey,
        status: "confirmed",
        isQueued: true,
        queuePosition: q.length + 1,
        createdAt: now,
        updatedAt: now,
      });
      await notifyUser(ctx, {
        userId,
        bookingId,
        type: "booking_confirmed",
        title: "Added to queue",
        message: `All charging guns were taken for that window — you're #${q.length + 1} in the queue for ${dateKey}.`,
        payload: {
          queuePosition: String(q.length + 1),
          when: dateKey,
          chargeMinutes: String(settingsRow?.slotDurationMinutes ?? 45),
        },
      });
      return { bookingId, isQueued: true, queuePosition: q.length + 1 };
    }

    // Direct booking: the free bay found above (no live claim on it).
    const bookingId: Id<"bookings"> = await ctx.db.insert("bookings", {
      userId,
      stationId: freeBay?._id,
      bookingDate: dateKey,
      slotStartTime: args.slotStart,
      slotEndTime: args.slotStart + duration,
      status: "confirmed",
      isQueued: false,
      createdAt: now,
      updatedAt: now,
    });

    // Booking ordinal for the day: first booking of the day = #1, the next
    // driver = #2, and so on (mirrors the FIFO queue position for queued
    // bookings). This is what the confirmation email shows.
    const dayBookingCount = dayBookings.filter(
      (b) => ["pending", "confirmed", "charging", "completed"].includes(b.status),
    ).length;

    await notifyUser(ctx, {
      userId,
      bookingId,
      type: "booking_confirmed",
      title: "Booking confirmed",
      message: `Your ${settingsRow?.slotDurationMinutes ?? 45}-minute charging slot on ${dateKey} is confirmed. You'll be notified when it's your turn.`,
      payload: {
        when: dateKey,
        chargeMinutes: String(settingsRow?.slotDurationMinutes ?? 45),
        station: freeBay ? gunLabel(freeBay) : "the charging gun",
        location: freeBay?.location ?? "",
        queuePosition: String(dayBookingCount + 1),
      },
    });
    return { bookingId, isQueued: false, queuePosition: null };
  },
});

/** Driver confirms they've plugged in — starts the session timer. */
export const startCharging = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const today = todayKey();
    const now = Date.now();
    const rows = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const b = rows.find(
      (x) =>
        x.bookingDate === today &&
        x.status === "confirmed" &&
        !x.isQueued &&
        x.stationId,
    );
    if (!b)
      throw new Error(
        "No charging gun assigned to you yet — wait for your turn notification.",
      );
    if (b.chargingStartedAt) throw new Error("Your session has already started.");

    const settingsRow = await ctx.db.query("businessSettings").first();
    const sessionMs = (settingsRow?.slotDurationMinutes ?? 45) * 60_000;
    const slotEndTime = now + sessionMs;

    await ctx.db.patch(b._id, {
      status: "charging",
      chargingStartedAt: now,
      slotStartTime: now,
      slotEndTime,
      reminded: true,
      readyNotifiedAt: undefined,
      updatedAt: now,
    });
    if (b.stationId) {
      // CLAIM the bay, not just its status: releaseStation / no-show reclaim
      // / escalation all key off currentBookingId. Without this the bay went
      // "occupied" with no owner, stayed occupied forever after the driver
      // moved their EV, and the queue could never promote again (ECQM 03/08/12
      // all stopped firing).
      await ctx.db.patch(b.stationId, {
        status: "occupied",
        currentBookingId: b._id,
      });
    }

    const station = b.stationId ? await ctx.db.get(b.stationId) : null;
    await notifyUser(ctx, {
      userId,
      bookingId: b._id,
      type: "charging_started",
      title: "Charging started",
      message: `Your session at ${station ? gunLabel(station) : "the station"} has started. Ends around ${fmtTime(slotEndTime)}.`,
      payload: {
        station: station ? gunLabel(station) : "",
        location: station?.location ?? "",
        endTime: fmtTime(slotEndTime),
        chargeMinutes: String(settingsRow?.slotDurationMinutes ?? 45),
      },
    });
    return { ok: true, slotEndTime };
  },
});

/** Leave the queue / cancel any active booking (owner only). */
export const cancelMine = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const today = todayKey();
    const rows = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const active = rows.find(
      (b) =>
        b.bookingDate === today &&
        (["pending", "confirmed", "charging"].includes(b.status) ||
          // Completed sessions awaiting "I've moved my EV" confirmation are
          // still live for the driver — the move button renders from this
          // query. Once the bay is handed back (driver confirmed, admin
          // cleared, or escalation closed it), releasedAt is stamped and the
          // session stops blocking the slot grid.
          (b.status === "completed" &&
            b.graceDeadline !== undefined &&
            b.releasedAt === undefined)),
    );
    if (!active) throw new Error("You have no active booking today.");
    const now = Date.now();
    const wasCharging = active.status === "charging";
    const hadBay = !active.isQueued && active.stationId;

    await ctx.db.patch(active._id, {
      status: "cancelled",
      isQueued: false,
      queuePosition: undefined,
      updatedAt: now,
    });
    // Compact the queue so positions behind the leaver walk up immediately.
    await renumberQueue(ctx, active.bookingDate);
    if (hadBay || wasCharging) {
      await releaseStation(ctx, active, now);
    }
    await notifyUser(ctx, {
      userId: active.userId,
      bookingId: active._id,
      type: "cancelled",
      title: "Booking cancelled",
      message: `Your booking for ${active.bookingDate} has been cancelled.`,
      payload: { when: active.bookingDate },
    });
    // A queued driver can now be promoted into the freed bay.
    if (hadBay || wasCharging) {
      await promoteNextInQueue(ctx, today, now);
    }
    return { ok: true };
  },
});

/** Driver confirms "I've moved my EV" — frees the bay and advances the queue. */
export const confirmMoved = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const today = todayKey();
    const now = Date.now();
    const rows = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const b = rows.find(
      (x) =>
        x.bookingDate === today &&
        x.status === "completed" &&
        x.graceDeadline !== undefined &&
        // Only the LIVE session counts: a driver can have more than one
        // completed session in a day (book again after completing). Matching
        // an already-released one would no-op and leave the live session
        // un-released — which later fired the move escalation despite the
        // driver having tapped the button.
        x.releasedAt === undefined,
    );
    if (!b) {
      // Idempotent: already acknowledged (by the admin or an earlier tap).
      const done = rows.find(
        (x) =>
          x.bookingDate === today &&
          x.status === "completed" &&
          x.releasedAt !== undefined,
      );
      if (done) return { ok: true, already: true };
      throw new Error("No recently completed session to acknowledge.");
    }
    await releaseStation(ctx, b, now);
    await ctx.db.patch(b._id, { updatedAt: now });
    await promoteNextInQueue(ctx, today, now);
    return { ok: true };
  },
});
