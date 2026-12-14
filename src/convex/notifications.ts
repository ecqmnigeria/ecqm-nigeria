import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { Id, Doc } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { emailShell, emailTemplate, interpolateTemplate } from "./emailTemplates";
import { brandedSubject, brandedTemplate, resolveAppUrl } from "./brandedTemplates";
import {
  hasLegacyAppUrl,
  hasLegacyBrand,
  rebrandAppLinks,
  rebrandBrandText,
} from "./brandMigration";
import {
  getSettingsOrDefault,
  requirePermission,
  requireUserId,
} from "./helpers";
import { PERMISSIONS } from "./rbac";
import { notificationTypeValidator, ROLES } from "./schema";
import { fmtHm12, fmtTime } from "./util";

/** The signed-in caller's email address (used by the admin test-send action). */
export const callerEmail = internalQuery({
  args: {},
  handler: async (ctx) => {
    try {
      const userId = await requireUserId(ctx);
      const user = await ctx.db.get(userId);
      return user?.email ?? null;
    } catch {
      return null;
    }
  },
});

/** Whether the calling session is an admin (action-side authorization). */
export const callerIsAdmin = internalQuery({
  args: {},
  handler: async (ctx) => {
    try {
      const userId = await requireUserId(ctx);
      const user = await ctx.db.get(userId);
      return user?.role === ROLES.ADMIN;
    } catch {
      return false;
    }
  },
});

/**
 * True when an escalation was SUPERSEDED by a genuine move: the bay was
 * handed back ("I've moved my EV" tapped, admin cleared it) WITHOUT an ops
 * escalation ever being stamped. Used by the async dispatch to drop those.
 *
 * IMPORTANT: a bay release that happens WITH an escalation stamp — the
 * sweep's stage-2 (Pro-Code Solutions 10) releases the bay and stamps escalationSentAt in
 * the same transaction — is NOT superseded. The earlier version of this
 * guard returned true merely because releasedAt was set, which silently
 * cancelled the sweep's own admin_escalation dispatch every single time
 * (driver_escalation worked because stage-1 never releases the bay).
 */
export const bookingReleased = internalQuery({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    const b = await ctx.db.get(args.bookingId);
    if (b === null) return true;
    return b.releasedAt !== undefined && b.escalationSentAt === undefined;
  },
});

/**
 * "Mon 13 Oct, 9:00 AM" (station time, WAT) for a booking's date + slot —
 * the human-readable "when" line used when an event payload omits it.
 */
function fmtWhen(dateKey: string, startTs: number): string {
  const d = new Date(`${dateKey}T12:00:00Z`);
  const day = d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  const mon = d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  return `${day} ${d.getUTCDate()} ${mon}, ${fmtHm12(dateFromTs(startTs))}`;
}

function dateFromTs(ts: number): string {
  // ts is UTC epoch; slot times were built with combineTs which stores UTC, so
  // re-derive the "HH:MM" WAT clock string the way util.fmtTime would.
  const d = new Date(ts + 3_600_000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** Stored (self-provisioned) VAPID keypair, used when env vars are absent. */
export const storedPushKeys = internalQuery({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db.query("pushKeys").first();
    return row ? { publicKey: row.publicKey, privateKey: row.privateKey } : null;
  },
});

/** Read stored VAPID keys for the provisioning action ("use node" can't query). */
export const getDbPushKeys = internalQuery({
  args: {},
  handler: async (ctx) => await ctx.db.query("pushKeys").first(),
});

/**
 * Email template for a notification type, falling back to the built-in
 * template when the admin has never saved one. Implemented as an
 * internal query (read-only) so `dispatch` can call it via `runQuery`; the
 * handler reads `ctx.db` only, which `QueryCtx` provides.
 *
 * A saved custom template may use {{token}} placeholders (and may be an
 * branded full-HTML document inserted from the admin editor); both the
 * subject and body are interpolated with the live event payload at send
 * time. A full HTML document (starting with <html or <!doctype) is returned
 * as `fullHtml` so notify.dispatch can send it without the shared shell.
 *
 * A row saved before the Pro-Code Solutions rebrand would otherwise keep
 * sending ECQM copy forever, so its subject/body are rewritten onto the
 * current brand as they are read (see brandMigration.rebrandBrandText).
 * `migrateEmailTemplateBrands` applies the same rule to the stored rows.
 */
export const loadEmailTemplate = internalQuery({
  args: {
    type: v.string(),
    extra: v.any(),
    bookingId: v.optional(v.id("bookings")),
    // The event's own headline and copy. Several events share one notification
    // type (overtime, empty wallet, move-code ready, overstay) — the built-in
    // template uses these so each arrives as its own email.
    title: v.optional(v.string()),
    message: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Base payload: the event's extra fields plus app_url (CTA deep links).
    // A bookingId fallback lets any template get the bay/registration/fallback
    // tokens at send time.
    const appUrl = resolveAppUrl(
      typeof args.extra?.app_url === "string" && args.extra.app_url
        ? args.extra.app_url
        : process.env.APP_URL,
    );
    let extra: Record<string, unknown> = {
      ...(args.extra ?? {}),
      app_url: appUrl,
    };
    const booking = args.bookingId ? await ctx.db.get(args.bookingId) : null;
    if (booking) {
      extra.bookingId = booking._id;
      if (extra.station === undefined && booking.stationId) {
        const s = await ctx.db.get(booking.stationId);
        extra.station = s?.name;
      }
      if (extra.when === undefined && booking.slotStartTime) {
        extra.when = fmtWhen(booking.bookingDate, booking.slotStartTime);
      }
      if (extra.completedAt === undefined && booking.completedAt !== undefined) {
        // "Fully charged at" — derived from the booking row when the event
        // payload omitted it, so the fully_charged template never shows "—".
        extra.completedAt = fmtTime(booking.completedAt);
      }
    }
    if (extra.chargeMinutes === undefined) {
      // "Session length" from the admin's current slot-duration setting.
      extra.chargeMinutes = (await getSettingsOrDefault(ctx)).slotDurationMinutes;
    }
    const row = await ctx.db
      .query("emailTemplates")
      .withIndex("by_type", (q) => q.eq("notificationType", args.type))
      .first();
    // Saved templates can still carry the old hosted URL, so every subject and
    // body is pointed at the current app URL on the way out.
    const clean = (text: string) =>
      rebrandAppLinks(hasLegacyBrand(text) ? rebrandBrandText(text) : text, appUrl);
    if (row && (row.subject || row.body)) {
      const subject = clean(interpolateTemplate(row.subject, extra));
      const body = clean(interpolateTemplate(row.body, extra));
      const isFullDoc = /^\s*(<!doctype|<html)/i.test(body);
      return { subject, body: isFullDoc ? body : emailShell(subject, body), fullHtml: isFullDoc };
    }
    const builtIn = emailTemplate(
      args.type,
      args.title ?? "",
      args.message ?? "",
      extra,
    );
    return {
      subject: clean(builtIn.subject),
      body: clean(emailShell(builtIn.subject, builtIn.body)),
      fullHtml: false,
    };
  },
});

/**
 * Admin: the Pro-Code Solutions branded template (subject + full HTML body) for one
 * notification type, for the "Insert Pro-Code Solutions branded template" button in the
 * admin template editor. Tokens are left un-interpolated so the saved
 * template renders live values at send time.
 */
export const adminGetBrandedTemplate = query({
  args: { notificationType: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.NOTIFICATIONS_MANAGE);
    return {
      subject: brandedSubject(args.notificationType),
      body: brandedTemplate(args.notificationType, "", "", {}),
    };
  },
});

/** Persist a freshly generated VAPID keypair (no-op if one already exists). */
export const saveDbPushKeys = internalMutation({
  args: { publicKey: v.string(), privateKey: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("pushKeys").first();
    if (existing) return existing._id;
    return await ctx.db.insert("pushKeys", {
      publicKey: args.publicKey,
      privateKey: args.privateKey,
      createdAt: Date.now(),
    });
  },
});

/**
 * How long one dispatch may hold the delivery claim on its log row. A
 * dispatch finishes in seconds (three provider timeouts at most), so a claim
 * older than this belongs to a run that died and may be taken over by the
 * sweep's requeue.
 */
const DISPATCH_LEASE_MS = 5 * 60_000;

/**
 * At-most-once delivery claim for one notification log.
 *
 * Dispatch is an action, and a scheduled action can be re-invoked (the sweep
 * requeues a log that still looks pending). Without a claim, two runs of the
 * same log each mail the recipient — the duplicate "Final reminder" /
 * "Admin escalation" emails. The claim is stored on the log's payload so no
 * schema column is needed, and it is a lease rather than a hard lock so a
 * genuinely lost dispatch can still be retried.
 */
export const claimDispatch = internalMutation({
  args: { logId: v.id("notificationLogs") },
  handler: async (ctx, args) => {
    const log = await ctx.db.get(args.logId);
    if (!log) return false;
    // Already delivered (or deliberately dropped) — never send again.
    if (log.status === "sent" || log.status === "skipped") return false;
    const payload =
      typeof log.payload === "object" && log.payload !== null
        ? (log.payload as Record<string, unknown>)
        : {};
    const claimedAt =
      typeof payload.dispatchClaimedAt === "number"
        ? payload.dispatchClaimedAt
        : undefined;
    if (claimedAt !== undefined && Date.now() - claimedAt < DISPATCH_LEASE_MS) {
      return false;
    }
    await ctx.db.patch(args.logId, {
      payload: { ...payload, dispatchClaimedAt: Date.now() },
    });
    return true;
  },
});

/** Create a notification log row and kick off delivery (n8n → push → email). */
export const logNotification = internalMutation({
  args: {
    userId: v.id("users"),
    bookingId: v.optional(v.id("bookings")),
    notificationType: notificationTypeValidator,
    title: v.string(),
    message: v.string(),
    payload: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const settings = await getSettingsOrDefault(ctx);
    const logId: Id<"notificationLogs"> = await ctx.db.insert(
      "notificationLogs",
      {
        userId: args.userId,
        bookingId: args.bookingId,
        notificationType: args.notificationType,
        channel: "push",
        status: "pending",
        payload: {
          title: args.title,
          message: args.message,
          ...(args.payload ?? {}),
        },
        createdAt: Date.now(),
      },
    );

    const [user, sub] = await Promise.all([
      ctx.db.get(args.userId),
      ctx.db
        .query("pushSubscriptions")
        .withIndex("by_user", (q) => q.eq("userId", args.userId))
        .first(),
    ]);

    // Per-user preferences win; businessSettings toggles are the fallback for
    // users who haven't customised their own settings yet.
    const prefs = await ctx.db
      .query("userNotificationPrefs")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .unique();
    // `!== false` (not a raw read): a settings row written before these
    // columns existed has them undefined, and passing `undefined` into the
    // dispatch action's required `emailEnabled: v.boolean()` made Convex reject
    // the scheduled call — every notification then silently delivered nothing
    // at all (no email, no push) while still appearing in the in-app bell.
    const emailEnabled = prefs
      ? prefs.emailEnabled
      : settings.emailNotifications !== false;
    const pushEnabled = prefs ? prefs.pushEnabled : settings.pushNotifications !== false;

    await ctx.scheduler.runAfter(0, internal.notify.dispatch, {
      logId,
      userId: args.userId,
      // Only include when present — Convex args must not carry explicit
      // `undefined` for optional fields.
      ...(args.bookingId !== undefined ? { bookingId: args.bookingId } : {}),
      email: user?.email ?? null,
      userName: user?.name ?? null,
      type: args.notificationType,
      title: args.title,
      message: args.message,
      payload: args.payload ?? {},
      pushSubscription: sub
        ? { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth }
        : null,
      emailEnabled,
      pushEnabled,
      removeSubscription: true,
    });

    return logId;
  },
});

export const saveEmailTemplate = internalMutation({
  args: {
    notificationType: v.string(),
    subject: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    let row = await ctx.db
      .query("emailTemplates")
      .withIndex("by_type", (q) => q.eq("notificationType", args.notificationType))
      .first();
    if (row) {
      await ctx.db.patch(row._id, { subject: args.subject, body: args.body, updatedAt: now });
      return row._id;
    }
    return await ctx.db.insert("emailTemplates", {
      notificationType: args.notificationType,
      subject: args.subject,
      body: args.body,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const deleteEmailTemplate = internalMutation({
  args: { notificationType: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("emailTemplates")
      .withIndex("by_type", (q) => q.eq("notificationType", args.notificationType))
      .first();
    if (row) await ctx.db.delete(row._id);
  },
});

/**
 * Admin-facing wrapper around the internal template functions so the
 * Admin Dashboard can edit them. `loadEmailTemplate` returns only what the
 * admin has actually saved (null when they haven't), so the UI can show the
 * built-in template as the fallback rather than pretending it is a saved row.
 */
export const listEmailTemplates = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, PERMISSIONS.NOTIFICATIONS_MANAGE);
    const rows = await ctx.db.query("emailTemplates").collect();
    // Show what will actually be sent: a row saved before the rebrand is
    // displayed with the Pro-Code Solutions brand, exactly as loadEmailTemplate
    // rewrites it on the way out.
    const appUrl = resolveAppUrl(process.env.APP_URL);
    return rows.map((r) => ({
      notificationType: r.notificationType,
      subject: rebrandAppLinks(
        hasLegacyBrand(r.subject) ? rebrandBrandText(r.subject) : r.subject,
        appUrl,
      ),
      body: rebrandAppLinks(
        hasLegacyBrand(r.body) ? rebrandBrandText(r.body) : r.body,
        appUrl,
      ),
    }));
  },
});

/** Admin: create or update the saved template for one notification type. */
export const adminSaveEmailTemplate = mutation({
  args: {
    notificationType: v.string(),
    subject: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.NOTIFICATIONS_MANAGE);
    const now = Date.now();
    const row = await ctx.db
      .query("emailTemplates")
      .withIndex("by_type", (q) => q.eq("notificationType", args.notificationType))
      .first();
    if (row) {
      await ctx.db.patch(row._id, {
        subject: args.subject,
        body: args.body,
        updatedAt: now,
      });
      return;
    }
    await ctx.db.insert("emailTemplates", {
      notificationType: args.notificationType,
      subject: args.subject,
      body: args.body,
      createdAt: now,
      updatedAt: now,
    });
  },
});

/**
 * One-shot, idempotent brand migration for admin-saved templates.
 *
 * Rewrites every saved subject/body onto the Pro-Code Solutions brand (the
 * same rule `loadEmailTemplate` applies at read time) and stores the result,
 * so the admin editor shows the migrated copy instead of the old ECQM text.
 * A second run finds nothing to change and reports zero.
 *
 * `clear` (default false) deletes the saved rows instead, which makes every
 * notification fall back to the built-in Pro-Code Solutions templates — use it
 * when the saved copy is too old to salvage.
 *
 * Run it once per deployment:
 *   npx convex run notifications:migrateEmailTemplateBrands '{}'
 *   npx convex run notifications:migrateEmailTemplateBrands '{"clear":true}'
 */
export const migrateEmailTemplateBrands = internalMutation({
  args: { clear: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("emailTemplates").collect();
    const appUrl = resolveAppUrl(process.env.APP_URL);
    let migrated = 0;
    let removed = 0;
    let unchanged = 0;

    for (const row of rows) {
      if (args.clear === true) {
        await ctx.db.delete(row._id);
        removed++;
        continue;
      }
      const subject = row.subject ?? "";
      const body = row.body ?? "";
      const legacy =
        hasLegacyBrand(subject) ||
        hasLegacyBrand(body) ||
        hasLegacyAppUrl(subject) ||
        hasLegacyAppUrl(body);
      if (!legacy) {
        unchanged++;
        continue;
      }
      await ctx.db.patch(row._id, {
        subject: rebrandAppLinks(rebrandBrandText(subject), appUrl),
        body: rebrandAppLinks(rebrandBrandText(body), appUrl),
        updatedAt: Date.now(),
      });
      migrated++;
    }

    return { migrated, removed, unchanged };
  },
});

/** Admin: drop the saved template so the built-in Pro-Code Solutions one is used again. */
export const adminDeleteEmailTemplate = mutation({
  args: { notificationType: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.NOTIFICATIONS_MANAGE);
    const row = await ctx.db
      .query("emailTemplates")
      .withIndex("by_type", (q) => q.eq("notificationType", args.notificationType))
      .first();
    if (row) await ctx.db.delete(row._id);
  },
});

export const updateLogStatus = internalMutation({
  args: {
    logId: v.id("notificationLogs"),
    status: v.union(
      v.literal("sent"),
      v.literal("failed"),
      v.literal("pending"),
      v.literal("skipped"),
    ),
    detail: v.any(),
  },
  handler: async (ctx, args) => {
    const log = await ctx.db.get(args.logId);
    if (!log) return;
    const basePayload =
      typeof log.payload === "object" && log.payload !== null
        ? (log.payload as Record<string, unknown>)
        : {};
    await ctx.db.patch(args.logId, {
      status: args.status,
      sentAt: args.status === "sent" ? Date.now() : undefined,
      payload: { ...basePayload, delivery: args.detail },
    });
  },
});

export const removeBadSubscription = internalMutation({
  args: { userId: v.id("users"), endpoint: v.string() },
  handler: async (ctx, args) => {
    const sub = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .first();
    if (sub && sub.userId === args.userId) await ctx.db.delete(sub._id);
  },
});

/** Current user's notification history (newest first). */
export const myHistory = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return await ctx.db
      .query("notificationLogs")
      .withIndex("by_user_created", (q) => q.eq("userId", userId))
      .order("desc")
      .take(Math.min(args.limit ?? 50, 200));
  },
});

export const markRead = mutation({
  args: { ids: v.array(v.id("notificationLogs")) },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    for (const id of args.ids) {
      const log = await ctx.db.get(id);
      if (log && log.userId === userId && !log.readAt) {
        await ctx.db.patch(id, { readAt: Date.now() });
      }
    }
  },
});

/** Unread count for the notification bell. */
export const unreadCount = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const logs = await ctx.db
      .query("notificationLogs")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return logs.filter((l) => !l.readAt).length;
  },
});

/** All notification logs — admin only. */
export const allHistory = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.NOTIFICATIONS_MANAGE);
    return await ctx.db
      .query("notificationLogs")
      .withIndex("by_creation_time")
      .order("desc")
      .take(Math.min(args.limit ?? 100, 500));
  },
});

/** Save a Web Push subscription for the signed-in user. */
export const subscribePush = mutation({
  args: {
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    userAgent: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const existing = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        userId,
        p256dh: args.p256dh,
        auth: args.auth,
      });
      return existing._id;
    }
    return await ctx.db.insert("pushSubscriptions", {
      userId,
      endpoint: args.endpoint,
      p256dh: args.p256dh,
      auth: args.auth,
      userAgent: args.userAgent,
      createdAt: Date.now(),
    });
  },
});

export const unsubscribePush = mutation({
  args: { endpoint: v.string() },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const sub = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .first();
    if (sub && sub.userId === userId) await ctx.db.delete(sub._id);
  },
});

export const mySubscriptions = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    return await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
  },
});
