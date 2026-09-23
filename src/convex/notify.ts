"use node";

import { internalAction } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import webpush from "web-push";
import axios from "axios";

/** Fire an n8n workflow webhook (best-effort — never throws). */
async function callN8n(event: string, payload: Record<string, unknown>): Promise<boolean> {
  const base = process.env.N8N_WEBHOOK_BASE_URL;
  if (!base) return false;
  const urls: Record<string, string> = {
    ev_fully_charged: `${base}/ev-fully-charged`,
    your_turn: `${base}/your-turn`,
    booking_confirmed: `${base}/booking-confirmed`,
    reminder: `${base}/slot-reminder`,
    cancelled: `${base}/booking-cancelled`,
    queue_update: `${base}/queue-update`,
  };
  const url = urls[event] ?? `${base}/${event}`;
  try {
    await axios.post(
      url,
      { ...payload, secret: process.env.N8N_WEBHOOK_SECRET },
      { timeout: 5000 },
    );
    return true;
  } catch {
    return false;
  }
}

/** Send a Web Push message to one subscription (best-effort). */
async function sendPush(
  sub: { endpoint: string; p256dh: string; auth: string },
  title: string,
  body: string,
): Promise<"sent" | "failed" | "skipped"> {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return "skipped";
  try {
    webpush.setVapidDetails(
      process.env.VAPID_EMAIL || "mailto:admin@example.com",
      publicKey,
      privateKey,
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

/** Send a transactional email through the VLY integration (best-effort). */
async function sendEmail(
  to: string,
  subject: string,
  text: string,
): Promise<"sent" | "failed" | "skipped"> {
  try {
    const { vly } = await import("../lib/vly-integrations");
    const result = await vly.email.send({ to, subject, text });
    return result.success ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

export const dispatch = internalAction({
  args: {
    logId: v.id("notificationLogs"),
    userId: v.id("users"),
    email: v.union(v.string(), v.null()),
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
    const results: { channel: string; status: string }[] = [];

    const eventPayload: Record<string, unknown> = {
      event_type: args.type,
      user: {
        id: args.userId,
        email: args.email,
        push_subscription: args.pushSubscription,
      },
      message: args.message,
      ...(typeof args.payload === "object" && args.payload !== null
        ? (args.payload as Record<string, unknown>)
        : {}),
      timestamp: new Date().toISOString(),
    };

    // 1. n8n workflow webhook (primary automation channel)
    const n8nOk = await callN8n(args.type, eventPayload);
    results.push({ channel: "n8n", status: n8nOk ? "sent" : "skipped" });

    // 2. Web Push
    if (args.pushEnabled && args.pushSubscription) {
      const status = await sendPush(args.pushSubscription, args.title, args.message);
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

    // 3. Email fallback
    if (args.emailEnabled && args.email) {
      const status = await sendEmail(args.email, args.title, args.message);
      results.push({ channel: "email", status });
    } else {
      results.push({ channel: "email", status: "skipped" });
    }

    const anySent = results.some((r) => r.status === "sent");
    const allFailed = results.every((r) => r.status === "failed");
    await ctx.runMutation(internal.notifications.updateLogStatus, {
      logId: args.logId,
      status: anySent ? "sent" : allFailed ? "failed" : "pending",
      detail: results,
    });
  },
});
