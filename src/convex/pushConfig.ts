import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireUserId } from "./helpers";

/** Expose the VAPID public key so the client can subscribe to Web Push. */
export const vapidPublicKey = query({
  args: {},
  handler: async () => process.env.VAPID_PUBLIC_KEY ?? null,
});

/** Which delivery channels are currently configured server-side. */
export const channelStatus = query({
  args: {},
  handler: async (ctx) => {
    await requireUserId(ctx);
    return {
      n8n: Boolean(process.env.N8N_WEBHOOK_BASE_URL),
      push: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
      email: Boolean(process.env.VLY_EMAIL_API_KEY ?? process.env.VLY_API_KEY),
    };
  },
});
