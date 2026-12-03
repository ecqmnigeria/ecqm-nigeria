import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import { requireUserId, getSettingsOrDefault } from "./helpers";

/**
 * The signed-in user's notification preferences. Falls back to the global
 * businessSettings toggles when the user hasn't saved their own.
 */
export const myPrefs = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const row = await ctx.db
      .query("userNotificationPrefs")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (row) {
      return { email: row.emailEnabled, push: row.pushEnabled, custom: true };
    }
    const settings = await getSettingsOrDefault(ctx);
    return {
      // A legacy settings row may predate these columns; absent means on.
      email: settings.emailNotifications !== false,
      push: settings.pushNotifications !== false,
      custom: false,
    };
  },
});

/** Update the signed-in user's notification preferences. */
export const updateMine = mutation({
  args: {
    email: v.optional(v.boolean()),
    push: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const existing = await ctx.db
      .query("userNotificationPrefs")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        emailEnabled: args.email ?? existing.emailEnabled,
        pushEnabled: args.push ?? existing.pushEnabled,
        updatedAt: Date.now(),
      });
      return { ok: true };
    }
    const settings = await getSettingsOrDefault(ctx);
    await ctx.db.insert("userNotificationPrefs", {
      userId,
      emailEnabled: args.email ?? settings.emailNotifications !== false,
      pushEnabled: args.push ?? settings.pushNotifications !== false,
      updatedAt: Date.now(),
    });
    return { ok: true };
  },
});
