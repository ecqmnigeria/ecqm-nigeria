"use node";

import { internalAction } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import webpush from "web-push";
import axios from "axios";
import { sendEmail } from "./emailTransport";
import { resolveAppUrl } from "./brandedTemplates";


/**
 * Circuit breaker for the n8n host. When the webhook host is down (DNS gone,
 * 404s, connection refused) every notification would otherwise wait on the
 * 5-second axios timeout before falling back to the built-in email — delaying
 * time-critical alerts like Pro-Code Solutions 06/08/12. After one failure we skip n8n for a
 * short window and deliver straight through the fallback; the host is retried
 * automatically once the window passes.
 */
let n8nDownUntil = 0;
const N8N_CIRCUIT_OPEN_MS = 60_000;

/**
 * Webhook path for each notification type that has a Pro-Code Solutions n8n workflow.
 * Types NOT in this map (wallet_funded, payment_update) have no workflow, so
 * they are never posted: the old code fell back to `${base}/${event}`, which
 * n8n answers with 404 — and that 404 tripped the circuit breaker below,
 * suppressing n8n (and with it the only email channel some deployments have)
 * for every unrelated event in the next minute, charging_started included.
 */
const N8N_PATHS: Record<string, string> = {
  ev_fully_charged: "ev-fully-charged",
  your_turn: "your-turn",
  booking_confirmed: "booking-confirmed",
  charging_started: "charging-started",
  reminder: "slot-reminder",
  cancelled: "booking-cancelled",
  queue_update: "queue-update",
  almost_done: "ten-minute-warning",
  admin_escalation: "admin-escalation",
  driver_escalation: "driver-escalation",
  turn_soon: "turn-soon",
  welcome: "welcome",
  login_code: "login-code",
};

/**
 * Fire an n8n workflow webhook (best-effort — never throws).
 *
 * "sent" means n8n ACCEPTED the webhook (2xx). It does not prove the
 * workflow's mail node delivered anything, so it is never treated as email
 * delivery when this deployment has its own transactional provider.
 */
async function callN8n(
  event: string,
  payload: Record<string, unknown>,
): Promise<"sent" | "failed" | "skipped"> {
  const base = process.env.N8N_WEBHOOK_BASE_URL;
  const path = N8N_PATHS[event];
  if (!base || !path) return "skipped";
  // Circuit open → don't even try; the caller falls back to built-in email.
  if (Date.now() < n8nDownUntil) return "skipped";
  const url = `${base.replace(/\/+$/, "")}/${path}`;
  try {
    await axios.post(
      url,
      { ...payload, secret: process.env.N8N_WEBHOOK_SECRET },
      { timeout: 5000 },
    );
    return "sent";
  } catch (err) {
    // Surface WHY the workflow didn't run (404 = inactive/not imported,
    // non-2xx = n8n error, no response = n8n down / wrong base URL) so
    // missing emails can be diagnosed from the Convex dashboard logs.
    const status = axios.isAxiosError(err)
      ? (err.response?.status ?? "no response")
      : "request error";
    console.warn(`[Pro-Code Solutions] n8n webhook ${url} failed (${status})`);
    // Trip the breaker so the next notifications skip the dead host and go
    // straight to the built-in email channel.
    n8nDownUntil = Date.now() + N8N_CIRCUIT_OPEN_MS;
    return "failed";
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
 * Email template for one notification type: the admin-editable DB row when a
 * row exists (falls back to the built-in Pro-Code Solutions template), plus the snake_case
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
    // At-most-once: take the claim on this log row first. A log that was
    // already delivered (or is being delivered by another run) is dropped
    // here, so a requeue or a re-invoked action can never mail the same
    // notification twice.
    const claimed = await ctx.runMutation(internal.notifications.claimDispatch, {
      logId: args.logId,
    });
    if (!claimed) return;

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
      via?: string;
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
      app_url: resolveAppUrl(process.env.APP_URL),
      message: args.message,
      // snake_case aliases matching the Pro-Code Solutions email templates:
      grace_minutes: extra.graceMinutes,
      charge_minutes: extra.chargeMinutes,
      queue_position: extra.queuePosition,
      end_time: extra.endTime,
      completed_at: extra.completedAt,
      vehicle_reg: extra.vehicleReg,
      // Pro-Code Solutions 12 (turn-soon) carries camelCase fields; the template reads the
      // snake_case names, so map them explicitly (they previously rendered as
      // the literal "10"/blank).
      turn_minutes: extra.turnMinutes,
      estimated_turn: extra.estimatedTurn,
      ...(typeof args.payload === "object" && args.payload !== null
        ? (args.payload as Record<string, unknown>)
        : {}),
      timestamp: new Date().toISOString(),
    };

    // 1. Web Push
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

    // 2. Email — branded per-event template, always sent by this deployment.
    //
    // Email is NOT delegated to n8n and is never skipped because a webhook
    // answered 2xx: a 2xx only proves the workflow fired, not that its Send
    // Email node delivered anything. Treating that as "already mailed" silently
    // dropped every admin-configured notification. The notification path now
    // uses the SAME transport as the sign-in OTP code — SendByte first (then
    // Brevo, then the VLY gateway) — so anything that reaches a driver's inbox
    // with an OTP also reaches it with a charging/wallet/booking alert.
    //
    // This side is the source of truth for transactional mail: the n8n webhook
    // below only fires when this transport could not deliver, so a workflow's
    // own mail node can never add a second copy of the same notification.
    //
    // Admin-editable per-type templates live in emailTemplates (see admin
    // template panel); when a row exists we render from it instead of the
    // built-in, and we re-read it at send time so an edit is reflected in the
    // queued dispatch.
    if (args.emailEnabled && args.email) {
      const tpl = await ctx.runQuery(internal.notifications.loadEmailTemplate, {
        type: args.type,
        extra,
        title: args.title,
        message: args.message,
        // Only include when present — Convex args must not carry explicit
        // `undefined` for optional fields.
        ...(args.bookingId !== undefined ? { bookingId: args.bookingId } : {}),
      });
      // loadEmailTemplate always returns a COMPLETE HTML document — the
      // built-in template already wrapped in the shared branded shell, or
      // the admin's full-HTML document as-is — so it is sent verbatim.
      // (Wrapping it again nested a whole document inside another one.)
      const email = await sendEmail(args.email, tpl.subject, tpl.body, args.message);
      results.push({
        channel: "email",
        status: email.status,
        // Record WHO got it, WHICH provider delivered, and the provider
        // message id, so the admin delivery panel can answer "was it sent,
        // and to where?" — and tell a real provider apart from the test-mode
        // gateway.
        ...(email.to ? { to: email.to } : {}),
        ...(email.channel ? { via: email.channel } : {}),
        ...(email.messageId ? { messageId: email.messageId } : {}),
        ...(email.error ? { error: email.error } : {}),
      });
    } else {
      results.push({
        channel: "email",
        status: "skipped",
        // A missing address or a switched-off preference used to look exactly
        // like "email handled elsewhere" in the delivery log.
        error: args.email
          ? "email notifications are turned off"
          : "no email address on file for this account",
      });
    }

    // 3. n8n workflow webhook (automation channel) — a RESCUE channel only.
    //
    // Every n8n workflow in this repo ends in a Gmail node that mails the same
    // recipient, so calling it alongside the built-in email delivered each
    // notification twice (the duplicate "Final reminder" and "Admin
    // escalation" emails). It now runs only when email was enabled for this
    // notification but the direct transport could not deliver — then it is a
    // second attempt at ONE message, not a second copy. A switched-off email
    // preference is never overridden by a workflow mailing the user anyway.
    const emailAttempted = args.emailEnabled && !!args.email;
    const emailDelivered = results.some(
      (r) => r.channel === "email" && r.status === "sent",
    );
    if (emailAttempted && !emailDelivered) {
      const n8nState = await callN8n(args.type, eventPayload);
      results.push({
        channel: "n8n",
        status:
          n8nState === "sent"
            ? "sent"
            : n8nState === "failed"
              ? "failed"
              : "skipped",
        ...(n8nState === "failed"
          ? { error: "webhook call failed" }
          : n8nState === "skipped"
            ? {
                error: !process.env.N8N_WEBHOOK_BASE_URL
                  ? "N8N_WEBHOOK_BASE_URL not set"
                  : `no n8n workflow for ${args.type}`,
              }
            : {}),
      });
    } else {
      results.push({
        channel: "n8n",
        status: "skipped",
        error: emailDelivered
          ? "built-in email delivered — skipped so the recipient gets one copy"
          : "email is off for this notification — not posted",
      });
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
