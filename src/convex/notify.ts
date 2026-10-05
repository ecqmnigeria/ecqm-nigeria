"use node";

import { internalAction, internalQuery, ActionCtx } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import webpush from "web-push";
import axios from "axios";

/**
 * Circuit breaker for the n8n host. When the webhook host is down (DNS gone,
 * 404s, connection refused) every notification would otherwise wait on the
 * 5-second axios timeout before falling back to the built-in email — delaying
 * time-critical alerts like ECQM 06/08/12. After one failure we skip n8n for a
 * short window and deliver straight through the fallback; the host is retried
 * automatically once the window passes.
 */
let n8nDownUntil = 0;
const N8N_CIRCUIT_OPEN_MS = 60_000;

/** Fire an n8n workflow webhook (best-effort — never throws). */
async function callN8n(event: string, payload: Record<string, unknown>): Promise<boolean> {
  const base = process.env.N8N_WEBHOOK_BASE_URL;
  if (!base) return false;
  // Circuit open → don't even try; the caller falls back to built-in email.
  if (Date.now() < n8nDownUntil) return false;
  const urls: Record<string, string> = {
    ev_fully_charged: `${base}/ev-fully-charged`,
    your_turn: `${base}/your-turn`,
    booking_confirmed: `${base}/booking-confirmed`,
    charging_started: `${base}/charging-started`,
    reminder: `${base}/slot-reminder`,
    cancelled: `${base}/booking-cancelled`,
    queue_update: `${base}/queue-update`,
    almost_done: `${base}/ten-minute-warning`,
    admin_escalation: `${base}/admin-escalation`,
    driver_escalation: `${base}/driver-escalation`,
    turn_soon: `${base}/turn-soon`,
    welcome: `${base}/welcome`,
    login_code: `${base}/login-code`,
  };
  const url = urls[event] ?? `${base}/${event}`;
  try {
    await axios.post(
      url,
      { ...payload, secret: process.env.N8N_WEBHOOK_SECRET },
      { timeout: 5000 },
    );
    return true;
  } catch (err) {
    // Surface WHY the workflow didn't run (404 = inactive/not imported,
    // non-2xx = n8n error, no response = n8n down / wrong base URL) so
    // missing emails can be diagnosed from the Convex dashboard logs.
    const status = axios.isAxiosError(err)
      ? (err.response?.status ?? "no response")
      : "request error";
    console.warn(`[ECQM] n8n webhook ${url} failed (${status})`);
    // Trip the breaker so the next notifications skip the dead host and go
    // straight to the built-in email channel.
    n8nDownUntil = Date.now() + N8N_CIRCUIT_OPEN_MS;
    return false;
  }
}

/** Send a Web Push message to one subscription (best-effort). */
async function sendPush(
  sub: { endpoint: string; p256dh: string; auth: string },
  title: string,
  body: string,
  keys: { publicKey: string; privateKey: string } | null,
): Promise<"sent" | "failed" | "skipped"> {
  if (!keys) return "skipped";
  try {
    webpush.setVapidDetails(
      process.env.VAPID_EMAIL || "mailto:admin@example.com",
      keys.publicKey,
      keys.privateKey,
    );
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify({ title, body }),
      { TTL: 3600 },
    );
    return "sent";
  } catch {
    // 404/410 = subscription expired → caller removes it
    return "failed";
  }
}

/**
 * Send a transactional email through the VLY integration (best-effort).
 * Failures are reported (not thrown) so admins can see why delivery failed.
 */
async function sendEmail(
  to: string,
  subject: string,
  html: string,
  text: string,
): Promise<{ status: "sent" | "failed"; error?: string }> {    if (!process.env.VLY_INTEGRATION_KEY && !process.env.VLY_EMAIL_API_KEY && !process.env.VLY_API_KEY) {
    return { status: "failed", error: "no VLY integration key configured" };
  }
  try {
    const { vly } = await import("../lib/vly-integrations");
    // Branded sender: the human-facing name recipients see next to the
    // envelope address. EVENT_FROM_NAME defaults to the app name; EVENT_FROM
    // is your verified sending domain (kept as the raw envelope address).
    const sender = `${process.env.EVENT_FROM_NAME ?? "MTN EV Charging"} <${process.env.EVENT_FROM ?? "noreply@mtnnigeriaevqueuemanager.freebuff.app"}>`;
    const result = await vly.email.send({ to, subject, html, text, from: sender });
    if (result.success) return { status: "sent" };
    return {
      status: "failed",
      error: result.error ?? "provider rejected the message",
    };
  } catch (err) {
    return {
      status: "failed",
      error: err instanceof Error ? err.message : "unknown email error",
    };
  }
}

/**
 * Email template for one notification type: the admin-editable DB row when a
 * row exists (falls back to the built-in MTN template), plus the snake_case
 * fields the template's {{ $json.* }} placeholders need.
 *
 * Implemented as an internal query so that `dispatch` (an action, whose ctx
 * carries `runQuery` rather than `db`) can call it via `ctx.runQuery`.
 */
export const loadEmailTemplate = internalQuery({
  args: {
    type: v.string(),
    extra: v.any(),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("emailTemplates")
      .withIndex("by_type", (q) => q.eq("notificationType", args.type))
      .first();
    if (row && (row.subject || row.body)) return { subject: row.subject, body: row.body };
    return emailTemplate(args.type, "", "", args.extra);
  },
});

const MTN_YELLOW = "#ffcc00";
const MTN_INK = "#111111";

/** Branded email shell for all MTN ECQM notifications. */
function emailShell(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f4f5f2;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
          <tr>
            <td style="background:${MTN_INK};padding:20px 28px;">
              <span style="display:inline-block;width:34px;height:34px;line-height:34px;text-align:center;border-radius:8px;background:${MTN_YELLOW};color:#000000;font-size:15px;font-weight:800;">ECQM</span>
              <span style="color:#ffffff;font-size:16px;font-weight:700;margin-left:8px;vertical-align:middle;">MTN EV Charging</span>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 12px;font-size:19px;color:#101711;">${title}</h1>
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background:#f4f5f2;color:#6b7280;font-size:12px;">
              You're receiving this because you have an MTN EV Charging (ECQM) account.
            </td>
          </tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

/** Event-specific email subject + body. Returns null to skip email for a type. */
function emailTemplate(type: string, title: string, message: string, extra: Record<string, unknown>) {
  const p = (k: string) => (typeof extra[k] === "string" ? (extra[k] as string) : "");
  switch (type) {
    case "welcome":
      return {
        subject: `Welcome to MTN EV Charging, ${p("name") || "driver"}!`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Your account is ready. Here's how charging works:</p>
          <ol style="margin:0 0 12px;padding-left:20px;color:#374151;font-size:14px;line-height:1.8;">
            <li><b>Book a slot</b> — every driver gets a ${p("chargeMinutes") || "45"}-minute session.</li>
            <li><b>Arrive &amp; confirm</b> — tap “I've started charging” once plugged in.</li>
            <li><b>Get warned at 10 min left</b> — in-app + email.</li>
            <li><b>Move within 10 minutes</b> of the full-charge alert.</li>
          </ol>
          <p style="margin:0;color:#6b7280;font-size:13px;">Overstay past your grace window and the operator is alerted automatically.</p>`,
      };
    case "booking_confirmed":
      return {
        subject: `Booking confirmed · ${p("when")}`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Your charging session is booked:</p>
          <table style="width:100%;border-collapse:collapse;font-size:14px;color:#374151;">
            <tr><td style="padding:6px 0;color:#6b7280;">When</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("when")}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Session length</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("chargeMinutes") || "45"} minutes</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Queue position</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("queuePosition") || "—"}</td></tr>
          </table>
          <p style="margin:14px 0 0;color:#6b7280;font-size:13px;">Once you're plugged in, open MTN EV Charging (ECQM) and confirm “I've started charging” to begin your session timer.</p>`,
      };
    case "your_turn":
      return {
        subject: `It's your turn — plug in now`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">A bay is ready for you at ${p("station") || "the station"}.</p>
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;"><b>Move your EV now</b>, plug in, then confirm “I've started charging” in ECQM to start your ${p("chargeMinutes") || "45"}-minute session.</p>
          <p style="margin:0;color:#6b7280;font-size:13px;">Your session timer only starts after you confirm — but don't linger, other drivers are waiting.</p>`,
      };
    case "charging_started":
      return {
        subject: `Charging started · ${p("station") || "session active"}`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Your ${p("chargeMinutes") || "45"}-minute session at ${p("station") || "the station"} has begun.</p>
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">We'll email you when <b>10 minutes remain</b> and again when your EV is <b>fully charged</b>.</p>
          <p style="margin:0;color:#6b7280;font-size:13px;">Ends around ${p("endTime")}.</p>`,
      };
    case "almost_done":
      return {
        subject: `⏰ 10 minutes left — get ready to move`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Your charging session at ${p("station") || "the station"} has <b>10 minutes remaining</b>.</p>
          <p style="margin:0;color:#374151;font-size:14px;line-height:1.6;">Please make your way back to your EV so you can move it promptly when the full-charge alert arrives.</p>`,
      };
    case "fully_charged":
      return {
        subject: `⚡ Fully charged — move your EV within ${p("graceMinutes") || "10"} min`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Your EV at ${p("station") || "the station"} is <b>fully charged</b>.</p>
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;"><b>Move your vehicle within ${p("graceMinutes") || "10"} minutes.</b> After that the bay is reassigned to the next driver and the operator is notified.</p>
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Tap “I've moved my EV” in MTN EV Charging once done.</p>`,
      }
    case "admin_escalation":
      return {
        subject: `🚨 Overstay: ${p("userName")} — ${p("station") || "bay"}`,        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;"><b>${p("userName")}</b> (${p("userEmail")}) has not moved their EV from ${p("station") || "the bay"}.</p>
          <table style="width:100%;border-collapse:collapse;font-size:14px;color:#374151;">
            <tr><td style="padding:6px 0;color:#6b7280;">Vehicle reg</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("vehicleReg") || "—"}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Phone</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("phone") || "—"}</td>
            <tr><td style="padding:6px 0;color:#6b7280;">Fully charged at</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("completedAt") || "—"}</td></tr>
          </table>
          <p style="margin:14px 0 0;color:#6b7280;font-size:13px;">The grace period has expired. Contact the driver or arrange a tow/move.</p>`,
      };
    case "cancelled":
      return {
        subject: `Booking cancelled · ${p("when")}`,
        body: `<p style="margin:0;color:#374151;font-size:14px;line-height:1.6;">Your charging booking for ${p("when")} has been cancelled${p("byAdmin") === "true" ? " by the station operator" : ""}. Book a new slot any time.</p>`,
      };
    case "queue_update":
      return {
        subject: `Queue update — you're #${p("queuePosition")}`,
        body: `<p style="margin:0;color:#374151;font-size:14px;line-height:1.6;">Your queue position for ${p("when")} is now <b>#${p("queuePosition")}</b>. We'll notify you the moment a bay frees up.</p>`,
      };
    case "turn_soon":
      return {
        subject: `⏱ ${p("turnMinutes") || "10"} minutes to your turn`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">You're <b>#${p("queuePosition")}</b> in the queue and your turn is expected around <b>${p("estimatedTurn")}</b>.</p>
          <p style="margin:0;color:#374151;font-size:14px;line-height:1.6;">Please get your EV ready to move into the bay — we'll alert you the moment it frees up.</p>`,
      };
    default:
      return { subject: title, body: `<p style="margin:0;color:#374151;font-size:14px;line-height:1.6;">${message}</p>` };
  }
}

export const dispatch = internalAction({
  args: {
    logId: v.id("notificationLogs"),
    userId: v.id("users"),
    bookingId: v.optional(v.id("bookings")),
    email: v.union(v.string(), v.null()),
    userName: v.optional(v.union(v.string(), v.null())),
    type: v.string(),
    title: v.string(),
    message: v.string(),
    payload: v.any(),
    pushSubscription: v.union(
      v.object({
        endpoint: v.string(),
        p256dh: v.string(),
        auth: v.string(),
      }),
      v.null(),
    ),
    emailEnabled: v.boolean(),
    pushEnabled: v.boolean(),
    removeSubscription: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    // Superseded-escalation guard: the sweep may have decided to escalate
    // while this dispatch was still queued — by the time it runs, the driver
    // or an admin may already have marked the EV as moved. Re-check at send
    // time so ECQM 07 (driver) and ECQM 10 (ops) can never fire after
    // "EV moved" is recorded. Fails open: a query error must never block a
    // genuine escalation.
    if (
      (args.type === "driver_escalation" || args.type === "admin_escalation") &&
      args.bookingId !== undefined
    ) {
      let released = false;
      try {
        released = await ctx.runQuery(internal.notifications.bookingReleased, {
          bookingId: args.bookingId,
        });
      } catch {
        released = false;
      }
      if (released) {
        await ctx.runMutation(internal.notifications.updateLogStatus, {
          logId: args.logId,
          status: "skipped",
          detail: [
            {
              channel: "n8n",
              status: "skipped",
              error: "superseded — EV marked as moved",
            },
          ],
        });
        return;
      }
    }

    const results: { channel: string; status: string; error?: string }[] = [];

    // Resolve VAPID keys: env override first, then self-provisioned DB keys.
    let pushKeys: { publicKey: string; privateKey: string } | null = null;
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
      pushKeys = {
        "publicKey": process.env.VAPID_PUBLIC_KEY,
        "privateKey": process.env.VAPID_PRIVATE_KEY,
      };
    } else {
      try {
        pushKeys = await ctx.runQuery(internal.notifications.storedPushKeys, {});
      } catch {
        pushKeys = null;
      }
    }

    const extra =
      typeof args.payload === "object" && args.payload !== null
        ? (args.payload as Record<string, unknown>)
        : {};
    const eventPayload: Record<string, unknown> = {
      event_type: args.type,
      user: {
        id: args.userId,
        email: args.email,
        name: args.userName ?? null,
        push_subscription: args.pushSubscription,
      },
      // Convenience fields the n8n email templates reference directly:
      // {{ $json.user_name }}, {{ $json.user_email }}
      user_name: args.userName ?? null,
      user_email: args.email ?? null,
      // Aliases for the welcome template ({{ $json.name }}, {{ $json.email }})
      name: args.userName ?? null,
      email: args.email ?? null,
      // Base app URL for email CTA deep links, e.g.
      // {{ $json.app_url }}/dashboard?tab=charge — set APP_URL in the Keys tab
      // (prod URL, no trailing slash).
      app_url: process.env.APP_URL ?? null,
      message: args.message,
      // snake_case aliases matching the MTN email templates:
      grace_minutes: extra.graceMinutes,
      charge_minutes: extra.chargeMinutes,
      queue_position: extra.queuePosition,
      end_time: extra.endTime,
      completed_at: extra.completedAt,
      vehicle_reg: extra.vehicleReg,
      // ECQM 12 (turn-soon) carries camelCase fields; the template reads the
      // snake_case names, so map them explicitly (they previously rendered as
      // the literal "10"/blank).
      turn_minutes: extra.turnMinutes,
      estimated_turn: extra.estimatedTurn,
      ...(typeof args.payload === "object" && args.payload !== null
        ? (args.payload as Record<string, unknown>)
        : {}),
      timestamp: new Date().toISOString(),
    };

    // 1. n8n workflow webhook (primary automation channel)
    const n8nOk = await callN8n(args.type, eventPayload);
    results.push({
      channel: "n8n",
      status: n8nOk ? "sent" : "skipped",
      ...(n8nOk
        ? {}
        : {
            error: process.env.N8N_WEBHOOK_BASE_URL
              ? "webhook call failed"
              : "N8N_WEBHOOK_BASE_URL not set",
          }),
    });

    // 2. Web Push
    if (args.pushEnabled && args.pushSubscription) {
      const status = await sendPush(args.pushSubscription, args.title, args.message, pushKeys);
      results.push({ channel: "push", status });
      if (args.removeSubscription && status === "failed") {
        await ctx.runMutation(internal.notifications.removeBadSubscription, {
          userId: args.userId,
          endpoint: args.pushSubscription.endpoint,
        });
      }
    } else {
      results.push({ channel: "push", status: "skipped" });
    }

    // 3. Email — branded per-event template.
    // n8n is the primary email channel (ECQM email workflows). The built-in
    // branded template is the DURABLE FALLBACK: it is used whenever the n8n
    // webhook did not succeed — not only when n8n is unconfigured, but also
    // when the n8n host is unreachable, the workflow isn't imported/Active, or
    // its path doesn't match. Previously a configured-but-broken
    // N8N_WEBHOOK_BASE_URL silently swallowed every alert (ECQM 06/08/12
    // included); now the same event always produces exactly one email.
    // Admin-editable per-type templates live in emailTemplates (see admin
    // template panel); when a row exists we render from it instead of the
    // built-in, and we re-read it at send time so an in-memory edit is
    // reflected in the queued dispatch.
    if (args.emailEnabled && args.email) {
      if (n8nOk) {
        results.push({
          channel: "email",
          status: "skipped",
          error: "handled by n8n workflow",
        });
      } else {
        const tpl = await ctx.runQuery(internal.notify.loadEmailTemplate, {
          type: args.type,
          extra,
        });
        const email = await sendEmail(args.email, tpl.subject, emailShell(tpl.subject, tpl.body), args.message);
        results.push({
          channel: "email",
          status: email.status,
          ...(email.error ? { error: email.error } : {}),
        });
      }
    } else {
      results.push({ channel: "email", status: "skipped" });
    }

    const anySent = results.some((r) => r.status === "sent");
    const allFailed = results.every((r) => r.status !== "sent");
    await ctx.runMutation(internal.notifications.updateLogStatus, {
      logId: args.logId,
      status: anySent ? "sent" : allFailed ? "failed" : "pending",
      detail: results,
    });
  },
});
