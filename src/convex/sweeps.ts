import { internalMutation } from "./_generated/server";
import { GRACE_PERIOD_MINUTES, REMINDER_WINDOW_MINUTES, todayKey, fmtTime } from "./util";
import { notifyUser, promoteNextInQueue, releaseStation } from "./bookingCore";

/**
 * Runs every couple of minutes:
 *  1. Auto-start charging for confirmed bookings whose slot has begun.
 *  2. Send the 15-minute "your slot is approaching" reminder.
 *  3. Auto-complete charging sessions that ran past slot end + grace period.
 *  4. Cancel queue entries for days that are already over.
 */
export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const today = todayKey();
    const actions: string[] = [];

    const todays = await ctx.db
      .query("bookings")
      .withIndex("by_date", (q) => q.eq("bookingDate", today))
      .collect();

    for (const b of todays) {
      // 1. Auto-start when the slot begins.
      if (
        b.status === "confirmed" &&
        !b.isQueued &&
        b.stationId &&
        b.slotStartTime !== undefined &&
        b.slotStartTime <= now
      ) {
        await ctx.db.patch(b._id, {
          status: "charging",
          chargingStartedAt: now,
          updatedAt: now,
        });
        const station = await ctx.db.get(b.stationId);
        if (station && station.currentBookingId !== b._id) {
          await ctx.db.patch(station._id, {
            status: "occupied",
            currentBookingId: b._id,
          });
        }
        actions.push(`auto-start:${b._id}`);
        await notifyUser(ctx, {
          userId: b.userId,
          bookingId: b._id,
          type: "your_turn",
          title: "Charging session started",
          message: `Your charging session has started. Please plug in your EV now.`,
        });
        continue;
      }

      // 2. 15-minute reminder before slot start.
      if (
        b.status === "confirmed" &&
        !b.isQueued &&
        !b.reminded &&
        b.slotStartTime !== undefined &&
        b.slotStartTime > now &&
        b.slotStartTime - now <= REMINDER_WINDOW_MINUTES * 60_000
      ) {
        await ctx.db.patch(b._id, { reminded: true, updatedAt: now });
        actions.push(`reminder:${b._id}`);
        await notifyUser(ctx, {
          userId: b.userId,
          bookingId: b._id,
          type: "reminder",
          title: "Your slot is approaching",
          message: `Your charging slot starts at ${fmtTime(b.slotStartTime)} UTC (in about ${Math.max(1, Math.round((b.slotStartTime - now) / 60_000))} minutes). Please arrive on time.`,
        });
        continue;
      }

      // 3. Auto-complete sessions past slot end + grace period.
      if (
        b.status === "charging" &&
        b.slotEndTime !== undefined &&
        now > b.slotEndTime + GRACE_PERIOD_MINUTES * 60_000
      ) {
        await releaseStation(ctx, b, now);
        await ctx.db.patch(b._id, {
          status: "completed",
          completedAt: b.completedAt ?? b.slotEndTime,
          graceDeadline: now,
          notifiedFullyCharged: true,
          updatedAt: now,
        });
        actions.push(`auto-complete:${b._id}`);
        await notifyUser(ctx, {
          userId: b.userId,
          bookingId: b._id,
          type: "fully_charged",
          title: "Session ended",
          message: `Your charging window ended and the grace period has passed. The bay has been handed to the next driver.`,
        });
        await promoteNextInQueue(ctx, today, now);
      }
    }

    // 4. Queue entries for days that are over → cancel.
    const confirmed = await ctx.db
      .query("bookings")
      .withIndex("by_status", (q) => q.eq("status", "confirmed"))
      .collect();
    for (const b of confirmed) {
      if (b.isQueued && b.bookingDate < today) {
        await ctx.db.patch(b._id, {
          status: "cancelled",
          isQueued: false,
          queuePosition: undefined,
          updatedAt: now,
        });
        actions.push(`stale-queue-cancel:${b._id}`);
        await notifyUser(ctx, {
          userId: b.userId,
          bookingId: b._id,
          type: "cancelled",
          title: "Queue entry expired",
          message: `Your queue entry for ${b.bookingDate} expired because that day has ended.`,
        });
      }
    }

    return { actions, count: actions.length };
  },
});
