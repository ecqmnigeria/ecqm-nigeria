"use node";

import { action } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { emailShell } from "./emailTemplates";
import { directEmailProvider } from "./emailConfig";
import { sendEmail } from "./emailTransport";
import type { EmailSendResult } from "./emailTransport";

/**
 * The result is spelled out instead of inferred: this action reads
 * `internal.notifications.*`, and on a stale `_generated/api.d.ts` Convex's
 * inference can loop through it (TS7022/TS7023 "referenced in its own
 * initializer"). An explicit type keeps the action's contract stable either
 * way.
 */
type TestEmailResult = EmailSendResult & {
  to: string;
  provider: ReturnType<typeof directEmailProvider>;
};

/**
 * Admin: send a real test email through the SAME transport notification mail
 * uses (SendByte → Brevo → VLY gateway) and report exactly what the provider
 * answered.
 *
 * This exists because "the email didn't arrive" cannot be diagnosed from the
 * app alone: a provider can accept a message and still not deliver it (sandbox
 * key, unverified domain, exhausted quota). The result here names the
 * provider, its error code/message and its request id.
 */
export const sendTestEmail = action({
  args: { to: v.optional(v.string()) },
  handler: async (ctx, args): Promise<TestEmailResult> => {
    const isAdmin = await ctx.runQuery(internal.notifications.callerIsAdmin, {});
    if (!isAdmin) throw new Error("Admin access required.");

    const explicit = args.to?.trim();
    const target =
      explicit && explicit.length > 0
        ? explicit
        : await ctx.runQuery(internal.notifications.callerEmail, {});
    if (!target) {
      throw new Error(
        "No destination address — add an email to your admin account or pass one.",
      );
    }

    const subject = "ECQM email delivery test";
    const html = emailShell(
      "Email delivery test",
      `<p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">This is a test notification from ECQM EV Charging.</p>
       <p style="margin:0;color:#6b7280;font-size:13px;">If it reached your inbox, charging, wallet and queue notifications are being delivered through the same provider.</p>`,
    );
    const text =
      "ECQM email delivery test — if this reached your inbox, notification email is being delivered.";

    const result = await sendEmail(target, subject, html, text);
    return {
      to: target,
      provider: directEmailProvider(),
      ...result,
    };
  },
});
