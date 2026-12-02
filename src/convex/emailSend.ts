"use node";

/**
 * Action wrapper around the ONE transactional transport (`emailTransport`).
 *
 * Convex Auth's OTP sender runs in the default runtime and cannot import a
 * "use node" module, which is why it used to re-implement the OneSignal, Brevo
 * and gateway requests by hand. That copy had already drifted (it read
 * EVENT_FROM_NAME without the legacy-brand guard). Routing it through this
 * action keeps sign-in codes on exactly the same senders and fallback order as
 * every other notification.
 */

import { internalAction } from "./_generated/server";
import { v } from "convex/values";
import { sendEmail } from "./emailTransport";

export const send = internalAction({
  args: {
    to: v.string(),
    subject: v.string(),
    html: v.string(),
    text: v.string(),
  },
  handler: async (_ctx, args) =>
    sendEmail(args.to, args.subject, args.html, args.text),
});
