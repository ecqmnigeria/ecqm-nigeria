import { query } from "./_generated/server";
import { requireUserId } from "./helpers";
import { emailProviderLabel } from "./emailConfig";

/**
 * The VAPID public key for Web Push — resolved in this order:
 *   1. VAPID_PUBLIC_KEY env var (manual override)
 *   2. pushKeys table (self-provisioned via vapidAdmin.ensureKeys action)
 * Returns null when neither is configured → UI shows "not configured".
 */
export const vapidPublicKey = query({
  args: {},
  handler: async (ctx) => {
    if (process.env.VAPID_PUBLIC_KEY) return process.env.VAPID_PUBLIC_KEY;
    const keys = await ctx.db.query("pushKeys").first();
    return keys?.publicKey ?? null;
  },
});

/** Which delivery channels are currently configured server-side. */
export const channelStatus = query({
  args: {},
  handler: async (ctx) => {
    await requireUserId(ctx);
    const dbKeys = await ctx.db.query("pushKeys").first();
    // Notification email is sent through the deployment's OWN provider first
    // (OneSignal, then Brevo) and only falls back to the shared VLY gateway —
    // which runs in testing mode and delivers to whitelisted test addresses
    // only. Report the transport that will actually carry the mail, so
    // "Active" here never means "accepted by a gateway that drops it", and
    // "Not configured" never hides a configured OneSignal key.
    const emailProvider = emailProviderLabel();
    return {
      n8n: Boolean(process.env.N8N_WEBHOOK_BASE_URL),
      push: Boolean(
        process.env.VAPID_PUBLIC_KEY ||
          (dbKeys?.publicKey && dbKeys?.privateKey),
      ),
      email: Boolean(emailProvider),
      emailProvider,
    };
  },
});
