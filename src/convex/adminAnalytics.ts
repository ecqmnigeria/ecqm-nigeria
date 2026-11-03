import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireAdminId } from "./helpers";
import { todayKey } from "./util";

/** Aggregated operational analytics for the admin dashboard. */
export const analytics = query({
  args: {
    days: v.optional(v.number()),
    /** True → window starts at midnight today (station time, WAT). */
    todayOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireAdminId(ctx);
    const days = Math.min(Math.max(args.days ?? 7, 1), 30);
    const now = Date.now();
    // Daily window: from local midnight (WAT) until now; otherwise a rolling
    // multi-day window ending now.
    const todayOnly = args.todayOnly === true;
    const cutoff = todayOnly
      ? Date.parse(`${todayKey()}T00:00:00+01:00`)
      : now - days * 86_400_000;

    // Read only the window being reported on (index range, not the whole
    // table), with a hard cap so a long-lived deployment can never make this
    // dashboard cost more than one bounded read.
    const bookings = await ctx.db
      .query("bookings")
      .withIndex("by_created", (q) => q.gte("createdAt", cutoff))
      .take(5_000);

    const completed = bookings.filter(
      (b) =>
        b.status === "completed" &&
        b.chargingStartedAt !== undefined &&
        (b.completedAt ?? b.slotEndTime ?? 0) >= cutoff,
    );

    const durations = completed
      .filter((b) => b.chargingStartedAt !== undefined)
      .map(
        (b) =>
          ((b.completedAt ?? b.slotEndTime ?? Date.now()) -
            b.chargingStartedAt!) /
          60_000,
      );
    const avgChargingMinutes =
      durations.length > 0
        ? durations.reduce((a, b) => a + b, 0) / durations.length
        : 0;

    // Utilization: occupied slot-seconds vs (bays × hours × days) within window.
    const stations = await ctx.db.query("chargingStations").collect();
    const bayCount = Math.max(stations.length, 1);
    const windowMs = Math.max(todayOnly ? now - cutoff : days * 86_400_000, 1);
    const occupiedMs = completed.reduce((sum, b) => {
      const start = b.chargingStartedAt ?? 0;
      const end = b.completedAt ?? b.slotEndTime ?? start;
      const from = Math.max(start, cutoff);
      const to = Math.min(end, now);
      return sum + Math.max(0, to - from);
    }, 0);
    const utilization = (occupiedMs / (bayCount * windowMs)) * 100;

    // Peak hours + users served per day.
    const hourCounts = new Array<number>(24).fill(0);
    const perDay = new Map<string, Set<string>>();
    for (const b of completed) {
      const start = b.chargingStartedAt ?? b.slotStartTime;
      if (start !== undefined) {
        hourCounts[new Date(start).getUTCHours()] += 1;
      }
      const set = perDay.get(b.bookingDate) ?? new Set<string>();
      set.add(b.userId);
      perDay.set(b.bookingDate, set);
    }
    const peakHour = hourCounts.indexOf(Math.max(...hourCounts));

    const usersPerDay = [...perDay.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, users]) => ({ date, users: users.size }));

    const totalBookings = bookings.filter((b) => b.createdAt >= cutoff).length;
    const cancelled = bookings.filter(
      (b) => b.status === "cancelled" && b.createdAt >= cutoff,
    ).length;

    return {
      windowDays: todayOnly ? 0 : days,
      todayOnly,
      totalBookings,
      completedSessions: completed.length,
      cancelled,
      avgChargingMinutes: Math.round(avgChargingMinutes),
      utilizationPct: Math.round(utilization * 10) / 10,
      peakHourUtc: hourCounts.some((c) => c > 0) ? peakHour : null,
      usersPerDay,
      hourHistogram: hourCounts,
      todayKey: todayKey(),
    };
  },
});
