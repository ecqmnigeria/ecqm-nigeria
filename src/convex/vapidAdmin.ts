"use node";

import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import webpush from "web-push";

/**
 * One-click VAPID provisioning for Web Push:
 *  1. VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY env vars win when present.
 *  2. Otherwise a keypair is generated once and persisted in the pushKeys
 *     table, so push works without any manual secret management.
 *
 * Safe to call repeatedly — returns the existing keypair when configured.
 */
export const ensureKeys = action({
  args: {},
  handler: async (
    ctx,
  ): Promise<{ source: "env" | "db"; publicKey: string }> => {
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
      return {
        source: "env" as const,
        publicKey: process.env.VAPID_PUBLIC_KEY,
      };
    }
    const existing = await ctx.runQuery(internal.notifications.getDbPushKeys, {});
    if (existing) {
      return { source: "db" as const, publicKey: existing.publicKey };
    }
    const keys = webpush.generateVAPIDKeys();
    await ctx.runMutation(internal.notifications.saveDbPushKeys, {
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
    });
    return { source: "db" as const, publicKey: keys.publicKey };
  },
});
