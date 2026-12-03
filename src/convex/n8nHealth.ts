"use node";

import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import axios from "axios";

/**
 * One-click health check for every Pro-Code Solutions n8n workflow.
 *
 * For each webhook path it POSTs a probe with a deliberately-wrong secret:
 *  - HTTP 2xx → the workflow exists and is Active (its Verify Secret step
 *    drops the probe payload, so no email is sent; and the empty recipient
 *    fields ensure no mail can go out even if secret verification is off).
 *  - HTTP 404 → the workflow is not imported, not Active, or its path
 *    doesn't match the app's mapping — i.e. exactly why an event "didn't
 *    trigger".
 *  - anything else / no response → n8n error or wrong base URL.
 */

const WORKFLOWS: { path: string; name: string }[] = [
  { path: "welcome", name: "Pro-Code Solutions 01 · Welcome" },
  { path: "booking-confirmed", name: "Pro-Code Solutions 02 · Booking Confirmed" },
  { path: "your-turn", name: "Pro-Code Solutions 03 · Your Turn" },
  { path: "charging-started", name: "Pro-Code Solutions 04 · Charging Started" },
  { path: "ten-minute-warning", name: "Pro-Code Solutions 05 · 10-Minute Warning" },
  { path: "ev-fully-charged", name: "Pro-Code Solutions 06 · Charging Time Up" },
  { path: "driver-escalation", name: "Pro-Code Solutions 07 · Final Reminder to Driver" },
  { path: "queue-update", name: "Pro-Code Solutions 08 · Queue Update" },
  { path: "booking-cancelled", name: "Pro-Code Solutions 09 · Booking Cancelled" },
  { path: "admin-escalation", name: "Pro-Code Solutions 10 · Admin Escalation (Ops)" },
  { path: "login-code", name: "Pro-Code Solutions 11 · Login Code" },
  { path: "turn-soon", name: "Pro-Code Solutions 12 · 10 Minutes To Your Turn" },
];

export type WebhookCheck = {
  path: string;
  name: string;
  http: number;
  ok: boolean;
  hint: string;
};

export const checkWebhooks = action({
  args: {},
  handler: async (ctx): Promise<{ baseConfigured: boolean; results: WebhookCheck[] }> => {
    const isAdmin = await ctx.runQuery(internal.notifications.callerIsAdmin, {});
    if (!isAdmin) throw new Error("Admin access required.");

    const base = process.env.N8N_WEBHOOK_BASE_URL;
    if (!base) {
      return {
        baseConfigured: false,
        results: WORKFLOWS.map((w) => ({
          path: w.path,
          name: w.name,
          http: 0,
          ok: false,
          hint: "N8N_WEBHOOK_BASE_URL is not set in the Keys tab",
        })),
      };
    }

    const results = await Promise.all(
      WORKFLOWS.map(async (w): Promise<WebhookCheck> => {
        try {
          const res = await axios.post(
            `${base.replace(/\/$/, "")}/${w.path}`,
            {
              // Deliberately-wrong secret: an Active workflow receives the
              // hook (HTTP 200) and its Verify Secret step drops the payload.
              secret: "__ecqm_health_probe__",
              health_check: true,
              // Blanks: even with secret verification disabled, the Gmail
              // node has no valid recipient, so no mail can be sent.
              user_name: "Pro-Code Solutions Health Check",
              user_email: " ",
              email: " ",
              admin_email: " ",
            },
            { timeout: 6000, validateStatus: () => true },
          );
          const ok = res.status >= 200 && res.status < 300;
          return {
            path: w.path,
            name: w.name,
            http: res.status,
            ok,
            hint: ok
              ? "Reachable — workflow is imported & Active"
              : res.status === 404
                ? "404 — import ECQM_XX JSON, select Gmail credential, Save & Activate, and check the webhook path matches"
                : `HTTP ${res.status} — n8n returned an error`,
          };
        } catch (err) {
          return {
            path: w.path,
            name: w.name,
            http: 0,
            ok: false,
            hint: axios.isAxiosError(err)
              ? err.code ?? "no response — n8n unreachable / wrong base URL"
              : "request failed",
          };
        }
      }),
    );

    return { baseConfigured: true, results };
  },
});
