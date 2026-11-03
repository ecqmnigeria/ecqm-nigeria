import { internalMutation } from "./_generated/server";
import {
  MAINTENANCE_BATCH_LIMIT,
  NOTIFICATION_LOG_RETENTION_DAYS,
  PAYMENT_INTENT_RETENTION_DAYS,
  PAYMENT_PROOF_RETENTION_DAYS,
  USER_TRASH_RETENTION_DAYS,
} from "./util";

const DAY_MS = 86_400_000;

/**
 * Housekeeping — hourly.
 *
 * Purges accounts that have sat in the trash past the retention window, along
 * with everything that belongs to them. This used to run inside the 5-minute
 * lifecycle sweep, which meant scanning the whole `users` table 288 times a
 * day for a job whose answer changes about once a month. At hourly it costs
 * 1/12th of the database bandwidth and nothing user-visible gets slower.
 *
 * Capped at a few accounts per run so a large cleanup can never hit the
 * per-transaction write limit; the next hourly run picks up the rest.
 */
export const purgeTrashedUsers = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    // Bounded scan: trash is rare, so a window is enough to find it.
    const users = await ctx.db.query("users").take(2_000);
    const due = users.filter(
      (u) => u.deletedAt !== undefined && now >= u.deletedAt + USER_TRASH_RETENTION_DAYS * DAY_MS,
    );
    const purged: string[] = [];

    for (const u of due.slice(0, 5)) {
      const bookings = await ctx.db
        .query("bookings")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .take(500);
      for (const b of bookings) {
        if (b.stationId) {
          const station = await ctx.db.get(b.stationId);
          if (station && station.currentBookingId === b._id) {
            await ctx.db.patch(station._id, {
              status: "available",
              currentBookingId: undefined,
            });
          }
        }
        await ctx.db.delete(b._id);
      }

      const logs = await ctx.db
        .query("notificationLogs")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .take(500);
      for (const l of logs) await ctx.db.delete(l._id);

      const subs = await ctx.db
        .query("pushSubscriptions")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .take(50);
      for (const s of subs) await ctx.db.delete(s._id);

      const prefs = await ctx.db
        .query("userNotificationPrefs")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .take(50);
      for (const p of prefs) await ctx.db.delete(p._id);

      const wallet = await ctx.db
        .query("walletAccounts")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .first();
      if (wallet) await ctx.db.delete(wallet._id);

      const txns = await ctx.db
        .query("walletTransactions")
        .withIndex("by_user_created", (q) => q.eq("userId", u._id))
        .take(500);
      for (const t of txns) await ctx.db.delete(t._id);

      const intents = await ctx.db
        .query("paymentIntents")
        .withIndex("by_user_created", (q) => q.eq("userId", u._id))
        .take(500);
      for (const i of intents) await ctx.db.delete(i._id);

      await ctx.db.delete(u._id);
      purged.push(u._id);
    }

    return { purged: purged.length, remaining: Math.max(due.length - purged.length, 0) };
  },
});

/**
 * Retention — daily.
 *
 * Trims the three tables that grow with every session and never stop growing
 * on their own. Each pass deletes at most MAINTENANCE_BATCH_LIMIT rows, so the
 * first run after this ships clears a backlog over a few days instead of in one
 * oversized transaction.
 *
 * Deliberately NOT pruned: bookings, walletAccounts, walletTransactions and
 * approved proofs still inside their window. Those are the operational and
 * accounting record.
 */
export const pruneOldRecords = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const deleted = { notificationLogs: 0, paymentIntents: 0, paymentProofs: 0, files: 0 };

    // 1. Notification history older than 90 days.
    const logCutoff = now - NOTIFICATION_LOG_RETENTION_DAYS * DAY_MS;
    const logs = await ctx.db
      .query("notificationLogs")
      .withIndex("by_created", (q) => q.lt("createdAt", logCutoff))
      .take(MAINTENANCE_BATCH_LIMIT);
    for (const l of logs) {
      await ctx.db.delete(l._id);
      deleted.notificationLogs += 1;
    }

    // 2. Settled or failed mobile-money attempts older than 90 days. Pending
    //    ones are kept so an in-flight top-up can still settle.
    const intentCutoff = now - PAYMENT_INTENT_RETENTION_DAYS * DAY_MS;
    const intents = await ctx.db
      .query("paymentIntents")
      .withIndex("by_created", (q) => q.lt("createdAt", intentCutoff))
      .take(MAINTENANCE_BATCH_LIMIT);
    for (const i of intents) {
      if (i.status === "pending") continue;
      await ctx.db.delete(i._id);
      deleted.paymentIntents += 1;
    }

    // 3. Reviewed payment receipts older than 180 days, including the uploaded
    //    file (file storage is the tightest allowance of all).
    const proofCutoff = now - PAYMENT_PROOF_RETENTION_DAYS * DAY_MS;
    for (const status of ["approved", "rejected"] as const) {
      const proofs = await ctx.db
        .query("paymentProofs")
        .withIndex("by_status_created", (q) =>
          q.eq("status", status).lt("createdAt", proofCutoff),
        )
        .take(MAINTENANCE_BATCH_LIMIT);
      for (const p of proofs) {
        if (p.storageId) {
          await ctx.storage.delete(p.storageId);
          deleted.files += 1;
        }
        await ctx.db.delete(p._id);
        deleted.paymentProofs += 1;
      }
    }

    return deleted;
  },
});
