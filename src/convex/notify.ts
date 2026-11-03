"use node";

import { internalAction } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import webpush from "web-push";
import axios from "axios";
import { emailShell, emailTemplate } from "./emailTemplates";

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
/**
 * SendByte transactional email — the app's own provider. The same account and
 * verified sender that delivers sign-in codes also delivers every notification
 * template (booking confirmed, fully charged, overtime, escalation, …) so
 * branded mail does not depend on the VLY gateway's testing mode.
 * Returns null when SendByte is not configured, so callers fall through.
 */
/**
 * Strip emoji and pictographs from a subject line.
 *
 * The built-in subjects led with ⚡/⏰/🚨. Emoji-led, urgent-looking subjects are
 * a spam signal at Gmail, especially from a sender with no reputation yet, and
 * the message text is what actually tells the driver what happened.
 */
function plainSubject(subject: string): string {
  const cleaned = subject
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{2190}-\u{21FF}]/gu, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s·|—-]+/, "")
    .trim();
  return cleaned.length > 0 ? cleaned : "ECQM EV Charging update";
}

/**
 * Readable plain-text version of the HTML body.
 *
 * Every message now ships text/html AND text/plain. HTML-only notification
 * mail is scored worse by Gmail, and the old text part was a single sentence
 * that did not match the HTML body at all.
 */
function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h1|h2|h3|li|tr|table)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function sendViaSendByte(
  to: string,
  subject: string,
  html: string,
  text: string,
  unsubscribeUrl: string | null = null,
): Promise<{
  status: "sent" | "failed";
  error?: string;
  to?: string;
  messageId?: string;
} | null> {
  const key = process.env.SENDBYTE_API_KEY;
  const senderEmail = process.env.SENDBYTE_SENDER_EMAIL;
  if (!key || !senderEmail) return null;
  const configuredName = (process.env.EVENT_FROM_NAME ?? "").trim();
  const senderName =
    configuredName && !/mtn/i.test(configuredName)
      ? configuredName
      : "ECQM EV Charging";
  try {
    const res = await fetch("https://api.sendbyte.africa/v1/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `${senderName} <${senderEmail}>`,
        to: [to],
        subject: plainSubject(subject),
        html,
        // SendByte recommends a plain-text part alongside the HTML; missing it
        // is itself a spam signal.
        text,
        // Replies reach a human, not a no-reply black hole — another signal
        // Gmail looks at for notification mail.
        reply_to: process.env.SENDBYTE_REPLY_TO ?? senderEmail,
        ...(unsubscribeUrl
          ? {
              headers: {
                "List-Unsubscribe": `<${unsubscribeUrl}>`,
                "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
              },
            }
          : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as {
      id?: string;
      sandbox?: boolean;
      error?: { message?: string } | string;
    };
    if (res.ok && body.sandbox !== true) {
      return { status: "sent", to, ...(body.id ? { messageId: body.id } : {}) };
    }
    if (res.ok) {
      // Sandbox keys simulate the pipeline but deliver nothing: report as a
      // failure so the delivery panel never claims an inbox was reached.
      return {
        status: "failed",
        error: "sendbyte sandbox key (sk_test_) — nothing delivered",
        to,
      };
    }
    const detail =
      typeof body.error === "string" ? body.error : body.error?.message;
    return {
      status: "failed",
      error: `sendbyte: HTTP ${res.status}${detail ? " — " + detail : ""}`,
      to,
    };
  } catch (err) {
    const why =
      err instanceof Error && /timeout|abort/i.test(err.message)
        ? "timeout"
        : err instanceof Error
          ? err.message
          : "unknown error";
    return { status: "failed", error: `sendbyte: ${why}`, to };
  }
}

async function sendEmail(
  to: string,
  subject: string,
  html: string,
  text: string,
  unsubscribeUrl: string | null = null,
): Promise<{
  status: "sent" | "failed";
  error?: string;
  to?: string;
  messageId?: string;
}> {
  // Provider 1: SendByte. When it accepts the message we are done; otherwise
  // remember why so the log explains a total failure even if VLY is absent.
  const sendbyte = await sendViaSendByte(to, subject, html, text, unsubscribeUrl);
  if (sendbyte?.status === "sent") return sendbyte;

  // Provider 2: VLY gateway (fallback).
  if (!process.env.VLY_INTEGRATION_KEY && !process.env.VLY_EMAIL_API_KEY && !process.env.VLY_API_KEY) {
    return {
      status: "failed",
      error: sendbyte?.error ?? "no email provider configured (SendByte or VLY)",
      to,
    };
  }
  try {
    const { vly } = await import("../lib/vly-integrations");
    // Branded sender: the human-facing name recipients see next to the
    // envelope address. EVENT_FROM_NAME defaults to the app name; EVENT_FROM
    // is your verified sending domain (kept as the raw envelope address).
    // Any legacy "MTN" naming left in the environment is scrubbed here so the
    // sender always reads ECQM, whatever EVENT_FROM_NAME was set to.
    const configuredName = (process.env.EVENT_FROM_NAME ?? "").trim();
    const senderName =
      configuredName && !/mtn/i.test(configuredName)
        ? configuredName
        : "ECQM EV Charging";
    const sender = `${senderName} <${process.env.EVENT_FROM ?? "noreply@ecqmevqueuemanager.freebuff.app"}>`;
    const result = await vly.email.send({ to, subject, html, text, from: sender });
    // The gateway reports sent/queued/failed. Accepted-and-in-flight
    // (sent/queued) counts as sent from our side; only a provider rejection
    // is a failure, surfaced verbatim (e.g. unverified sender domain) so the
    // admin delivery panel shows WHY mail didn't drop.
    if (result.success && result.data?.status !== "failed") {
      return {
        status: "sent",
        to,
        ...(result.data?.id ? { messageId: result.data.id } : {}),
      };
    }
    return {
      status: "failed",
      error: result.data?.error ?? result.error ?? "provider rejected the message",
      to,
    };
  } catch (err) {
    return {
      status: "failed",
      error: err instanceof Error ? err.message : "unknown email error",
      to,
    };
  }
}

/**
 * Email template for one notification type: the admin-editable DB row when a
 * row exists (falls back to the built-in ECQM template), plus the snake_case
 * fields the template's {{ $json.* }} placeholders need.
 *
 * Implemented as an internal query so that `dispatch` (an action, whose ctx
 * carries `runQuery` rather than `db`) can call it via `ctx.runQuery`.
 */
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
    // Superseded-escalation guard: skip only a bay release that happened
    // WITHOUT an escalation stamp (the driver tapped "I've moved my EV" or
    // an admin cleared the bay before the escalation dispatched). The
    // sweep's stage-2 release carries escalationSentAt in the same commit
    // and MUST still send — the old check (any releasedAt) silently
    // cancelled the sweep's own admin_escalation every time.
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

    const results: {
      channel: string;
      status: string;
      error?: string;
      to?: string;
      messageId?: string;
    }[] = [];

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
      // snake_case aliases matching the ECQM email templates:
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
    // SendByte owns every notification template when it is configured: the
    // app's branded (and admin-editable) templates are rendered here and sent
    // through the same verified sender as sign-in codes, so delivery no longer
    // depends on an n8n workflow being imported and Active. n8n still receives
    // the webhook for any automation it runs; with SendByte configured its
    // email step no longer suppresses ours.
    const sendbyteConfigured = Boolean(
      process.env.SENDBYTE_API_KEY && process.env.SENDBYTE_SENDER_EMAIL,
    );
    if (args.emailEnabled && args.email) {
      if (n8nOk && !sendbyteConfigured) {
        results.push({
          channel: "email",
          status: "skipped",
          error: "handled by n8n workflow",
        });
      } else {
        const tpl = await ctx.runQuery(internal.notifications.loadEmailTemplate, {
          type: args.type,
          extra,
        });
        // loadEmailTemplate returns either the built-in template wrapped in
        // the shared branded shell, or a full-HTML custom document (e.g. an
        // ECQM branded template inserted in the admin editor) already fully
        // assembled — send whichever as-is, never double-wrap.
        // Deliverability: one-click unsubscribe in both the header and the
        // footer, a matching plain-text part, and a de-emoji'd subject. Gmail
        // rejects notification mail from a new domain with 5.7.1
        // "unsolicited mail" when the message gives no way out.
        // One-click unsubscribe URL (Convex exposes CONVEX_SITE_URL, which is
        // where the /api/unsubscribe route lives). Null just means no header.
        let unsubscribeUrl: string | null = null;
        if (process.env.CONVEX_SITE_URL) {
          const token = await ctx.runMutation(
            internal.notifications.ensureUnsubscribeToken,
            { userId: args.userId },
          );
          if (token) {
            unsubscribeUrl = `${process.env.CONVEX_SITE_URL.replace(/\/+$/, "")}/api/unsubscribe?token=${encodeURIComponent(token)}`;
          }
        }
        const supportEmail =
          process.env.SENDBYTE_REPLY_TO ?? process.env.SENDBYTE_SENDER_EMAIL ?? null;
        const html = tpl.fullHtml
          ? tpl.body
          : emailShell(tpl.subject, tpl.body, {
              unsubscribeUrl,
              supportEmail,
            });
        const email = await sendEmail(
          args.email,
          tpl.subject,
          html,
          htmlToText(html),
          unsubscribeUrl,
        );
        results.push({
          channel: "email",
          status: email.status,
          // Record WHO got it (and the provider message id when known) so the
          // admin delivery panel can answer "was it sent, and to where?".
          ...(email.to ? { to: email.to } : {}),
          ...(email.messageId ? { messageId: email.messageId } : {}),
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
