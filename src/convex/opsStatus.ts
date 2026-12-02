import { internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { todayKey } from "./util";
import {
  emailFromAddress,
  emailProviderLabel,
  oneSignalAppId,
  oneSignalAppIdProblem,
} from "./emailConfig";

/**
 * Read-only snapshot behind the public GET /api/ops/status diagnostic (http.ts).
 *
 * Purpose: answer — without any private data — the exact questions behind
 * "the four lifecycle emails never arrive":
 *   1. Is the lifecycle sweep actually running?        (sweepLagSeconds)
 *   2. Does the system know who is next, and when?     (queue.nextTurnEtaMinutes)
 *   3. Did the four event types actually SEND?         (notifications.*)
 *   4. Is the email gateway configured and healthy?    (emailGateway)
 *
 * Contains no booking ids, emails or user names, so it is safe to expose over
 * HTTP for the ops console.
 */
export const build = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, args) => {
    const now = args.now;
    const today = todayKey(now);

    // ── Sweep liveness (heartbeat stamped at the end of every sweep run) ──
    const heartbeat = await ctx.db.query("opsHeartbeat").first();
    const sweptAt = heartbeat?.lastRunAt ?? null;
    const sweepLagSeconds = sweptAt !== null ? Math.round((now - sweptAt) / 1000) : null;

    // ── Bays ──
    const stations = await ctx.db.query("chargingStations").collect();
    const bays = {
      total: stations.length,
      available: stations.filter((s) => s.status === "available").length,
      occupied: stations.filter((s) => s.status === "occupied").length,
      maintenance: stations.filter((s) => s.status === "maintenance").length,
    };

    // ── Bay-release projection, same rule the sweep uses for Pro-Code Solutions 12 ──
    // When could the next queued driver start? The earliest moment any
    // non-maintenance bay can accept an EV: now (free / held by a completed
    // session), or the charging session's end time.
    let nextTurnEtaMinutes = null as number | null;
    let nextTurnBlockedBy = null as string | null;
    if (bays.maintenance < stations.length) {
      let earliest = Infinity;
      let blocker: { status: string; graceDeadline: number | null } | null = null;
      for (const s of stations) {
        if (s.status === "maintenance") continue;
        if (s.status === "available" || s.currentBookingId === undefined) {
          earliest = 0;
          blocker = null;
          break;
        }
        const occ = await ctx.db.get(s.currentBookingId);
        const freeTs = occ
          ? occ.status === "completed"
            ? now // frees as soon as the EV is moved
            : Math.max(occ.slotEndTime ?? now, now)
          : now;
        if (freeTs < earliest) {
          earliest = freeTs;
          blocker = occ
            ? { status: occ.status, graceDeadline: occ.graceDeadline ?? null }
            : null;
        }
      }
      if (Number.isFinite(earliest)) {
        nextTurnEtaMinutes = Math.max(0, Math.round((earliest - now) / 60_000));
        if (blocker && blocker.graceDeadline !== null && now > blocker.graceDeadline) {
          nextTurnBlockedBy = "overstay awaiting bay release/escalation";
        }
      }
    }

    // ── Queue ──
    const rows = await ctx.db
      .query("bookings")
      .withIndex("by_date", (q) => q.eq("bookingDate", today))
      .collect();
    const queue = rows
      .filter((b) => b.isQueued && b.status === "confirmed")
      .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));

    // ── Lifecycle notification outcomes for the four reported events, 24h ──
    const TYPES = ["your_turn", "queue_update", "turn_soon", "admin_escalation"];
    const logs = await ctx.db.query("notificationLogs").collect();
    const notifications: Record<string, { sent: number; failed: number; pending: number }> = {};
    for (const t of TYPES) {
      notifications[t] = { sent: 0, failed: 0, pending: 0 };
    }
    for (const l of logs) {
      if (now - l.createdAt > 24 * 3_600_000) continue;
      const bucket = (notifications as Record<string, { sent: number; failed: number; pending: number } | undefined>)[l.notificationType];
      if (!bucket) continue;
      if (l.status === "sent") bucket.sent += 1;
      else if (l.status === "failed") bucket.failed += 1;
      else bucket.pending += 1;
    }

    // ── Full event trail (48 h, all types, no PII): proves whether test
    // activity reached THIS deployment and what happened to each alert. ──
    const recent = logs
      .filter((l) => now - l.createdAt < 48 * 3_600_000)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 20)
      .map((l) => ({
        type: l.notificationType as string,
        status: l.status as string,
        minutesAgo: Math.round((now - l.createdAt) / 60_000),
      }));
    // Dispatches that never completed: pending for > 10 minutes means the
    // scheduled delivery action is failing or was lost (e.g. mid-republish).
    const stuckPending = logs.filter(
      (l) => l.status === "pending" && now - l.createdAt > 10 * 60_000,
    ).length;

    // Did ANY booking activity touch this deployment recently?
    const bookingsAll = await ctx.db.query("bookings").collect();
    let lastActivityMinutesAgo: number | null = null;
    for (const b of bookingsAll) {
      const age = Math.round((now - b.updatedAt) / 60_000);
      if (lastActivityMinutesAgo === null || age < lastActivityMinutesAgo) {
        lastActivityMinutesAgo = age;
      }
    }

    // ── Email gateway configuration (no secrets) ──
    // Notification email goes through the deployment's own provider first
    // (OneSignal, then Brevo) before the testing-mode VLY gateway, so report the
    // transport that will actually carry the mail.
    const emailProvider = emailProviderLabel();
    const emailGateway = {
      configured: emailProvider !== null,
      provider: emailProvider,
      // The address drivers actually see: OneSignal's branded sender on the
      // verified domain, else the fallback provider's sender.
      fromAddress: emailFromAddress(),
      // The app id is a public identifier (OneSignal's docs say so explicitly),
      // and naming the app the deployment actually targets is what separates
      // "wrong app id" from "wrong key" when a send is rejected.
      appId: emailProvider === "onesignal" ? oneSignalAppId() : null,
      // A configured-but-unusable app id is the one failure this panel can
      // name before a send is attempted.
      error:
        emailProvider === "onesignal" ? oneSignalAppIdProblem() : null,
    };

    return {
      stationOpen: stations.length > 0,
      sweptAt: sweptAt !== null ? new Date(sweptAt).toISOString() : null,
      sweepLagSeconds,
      sweepStale: sweptAt === null || now - sweptAt > 90_000,
      bays,
      queue: {
        waiting: queue.length,
        nextTurnEtaMinutes,
        nextTurnBlockedBy,
        positioned: queue.slice(0, 3).map((q, i) => ({
          position: i + 1,
          turnHeadsUpSentAt: q.turnSoonNotifiedAt
            ? new Date(q.turnSoonNotifiedAt).toISOString()
            : null,
        })),
      },
      notifications,
      stuckPending,
      recentEvents: recent,
      lastActivityMinutesAgo,
      emailGateway,
    };
  },
});
