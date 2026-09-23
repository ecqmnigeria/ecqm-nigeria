import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { requireUserId } from "./helpers";
import { todayKey } from "./util";
import { buildSlots, getQueue, notifyUser, promoteNextInQueue, type SlotInfo } from "./bookingCore";

/** Slot grid + queue + stations + settings for the signed-in user's app view. */
export const slots = query({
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
          stationName: station?.name ?? null,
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
        ["pending", "confirmed", "charging"].includes(b.status),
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
      stationName: station?.name ?? null,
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
          isMe: false, // client compares with userId below
          userId: b.userId,
          slotStartTime: b.slotStartTime ?? null,
        };
      }),
    );
  },
});

/** Join the queue without picking a slot (FIFO, assigned to first free moment). */
export const joinQueue = mutation({
  args: { date: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const dateKey = args.date ?? todayKey();
    if (dateKey < todayKey()) throw new Error("You can't queue for a past day.");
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
    const slotDuration = settingsRow?.slotDurationMinutes ?? 60;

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
    void slotDuration;

    await notifyUser(ctx, {
      userId,
      bookingId,
      type: "booking_confirmed",
      title: "Added to queue",
      message: `You're #${q.length + 1} in the queue for ${dateKey}. We'll notify you when it's your turn.`,
    });
    return { bookingId, queuePosition: q.length + 1 };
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
        ["pending", "confirmed", "charging"].includes(b.status),
    );
    if (!active) throw new Error("You have no active booking today.");
    const now = Date.now();
    const wasCharging = active.status === "charging";
    await ctx.db.patch(active._id, {
      status: "cancelled",
      isQueued: false,
      queuePosition: undefined,
      updatedAt: now,
    });
    if (active.stationId) {
      const station = await ctx.db.get(active.stationId);
      if (station && station.currentBookingId === active._id) {
        await ctx.db.patch(station._id, {
          status: "available",
          currentBookingId: undefined,
        });
      }
    }
    await notifyUser(ctx, {
      userId: active.userId,
      bookingId: active._id,
      type: "cancelled",
      title: "Booking cancelled",
      message: `Your booking for ${active.bookingDate} has been cancelled.`,
    });
    if (wasCharging) await promoteNextInQueue(ctx, today, now);
    return { ok: true };
  },
});

/** Mark "I've moved my vehicle" after being told the EV is fully charged. */
export const confirmMoved = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const today = todayKey();
    const rows = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const b = rows.find(
      (x) =>
        x.bookingDate === today &&
        x.status === "completed" &&
        x.graceDeadline !== undefined &&
        Date.now() < x.graceDeadline,
    );
    if (!b) throw new Error("No recent fully-charged session to acknowledge.");
    const now = Date.now();
    if (b.stationId) {
      const station = await ctx.db.get(b.stationId);
      if (station && station.currentBookingId === b._id) {
        await ctx.db.patch(station._id, {
          status: "available",
          currentBookingId: undefined,
        });
      }
    }
    await ctx.db.patch(b._id, {
      releasedAt: now,
      updatedAt: now,
    });
    await promoteNextInQueue(ctx, today, now);
    return { ok: true };
  },
});
