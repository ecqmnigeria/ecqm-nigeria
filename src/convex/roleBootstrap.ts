import { mutation } from "./_generated/server";
import { v } from "convex/values";
import { requireUserId } from "./helpers";
import { ROLES } from "./schema";

/**
 * Bootstrap: the first non-anonymous signed-in user becomes the admin.
 * Once any admin exists, this is a no-op and just reports the caller's role.
 */
export const claimFirstAdmin = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const me = await ctx.db.get(userId);
    if (!me) return { role: null as string | null };
    if (me.role) return { role: me.role };
    if (me.isAnonymous) return { role: null };

    const admins = await ctx.db
      .query("users")
      .withIndex("by_creation_time")
      .collect();
    const hasAdmin = admins.some((u) => u.role === ROLES.ADMIN);
    if (hasAdmin) {
      await ctx.db.patch(userId, { role: ROLES.USER });
      return { role: ROLES.USER };
    }
    await ctx.db.patch(userId, { role: ROLES.ADMIN });
    return { role: ROLES.ADMIN };
  },
});
