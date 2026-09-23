import { mutation } from "./_generated/server";import { requireUserId, ensureSettings } from "./helpers";import { ROLES } from "./schema";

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
      await ctx.db.patch(userId, { role: ROLES.USER });      return { role: ROLES.USER };    }    await ctx.db.patch(userId, { role: ROLES.ADMIN });    return { role: ROLES.ADMIN };  },});/** * Idempotent first-run provisioning, safe to call on every dashboard load: * creates the settings row and seeds two charging bays when none exist. */export const ensureBootstrap = mutation({  args: {},  handler: async (ctx) => {    await requireUserId(ctx);    await ensureSettings(ctx);    const stations = await ctx.db.query("chargingStations").collect();    if (stations.length > 0) return { seeded: 0 };    for (let i = 0; i < 2; i++) {      await ctx.db.insert("chargingStations", {        name: `Bay ${i + 1}`,        status: "available",        orderIndex: i,      });    }    return { seeded: 2 };  },});
