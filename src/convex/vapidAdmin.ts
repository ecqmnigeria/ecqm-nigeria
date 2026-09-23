"use node";

import { v } from "convex/values";
import { action } from "./_generated/server";
import { api } from "./_generated/api";
import webpush from "web-push";

/** One-off VAPID key generation — run once from the dashboard, results are
 *  printed to Convex logs. Keys go into VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY. */
export const generateVapidKeys = action({
  args: {},
  handler: async () => {
    const keys = webpush.generateVAPIDKeys();
    console.log("VAPID_PUBLIC_KEY=", keys.publicKey);
    console.log("VAPID_PRIVATE_KEY=", keys.privateKey);
    return { publicKey: keys.publicKey };
  },
});
