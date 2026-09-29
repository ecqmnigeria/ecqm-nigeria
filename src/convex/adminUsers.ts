import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireAdminId, requireUserId } from "./helpers";
import { ROLES } from "./schema";

/** All users with booking counts (admin). */
export const allUsers = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminId(ctx);
    const users = await ctx.db.query("users").collect();
    const bookings = await ctx.db.query("bookings").collect();
    return users.map((u) => ({
      _id: u._id,
      name: u.name ?? null,
      email: u.email ?? null,
      phone: u.phone ?? null,
      vehicleReg: u.vehicleReg ?? null,
      role: u.role ?? "user",
      isAnonymous: u.isAnonymous ?? false,
      createdAt: u._creationTime,
      totalBookings: bookings.filter((b) => b.userId === u._id).length,
    }));
  },
});

/** Promote or demote a user's role (admin). */
export const setRole = mutation({
  args: { userId: v.id("users"), role: v.union(v.literal("admin"), v.literal("user")) },
  handler: async (ctx, args) => {
    await requireAdminId(ctx);
    const user = await ctx.db.get(args.userId);
    if (!user) throw new Error("User not found.");
    const me = await requireUserId(ctx);
    if (me === args.userId) {
      throw new Error("You can't change your own role.");
    }
    await ctx.db.patch(args.userId, { role: args.role });
    return { ok: true };
  },
});

/**
 * Delete a user (admin). Removes the user, their bookings and their personal
 * records (notification logs, push subscriptions, notification preferences).
 * Any bay still assigned to one of their bookings is freed so live operations
 * aren't blocked. Cannot delete yourself or another admin.
 */
export const deleteUser = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    await requireAdminId(ctx);
    const me = await requireUserId(ctx);
    if (me === args.userId) {
      throw new Error("You can't delete your own account.");
    }
    const target = await ctx.db.get(args.userId);
    if (!target) throw new Error("User not found.");
    if (target.role === "admin") {
      throw new Error(
        "Admins can't be deleted — demote them to a user first.",
      );
    }

    // Free any bay still assigned to this user's bookings.
    const bookings = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    for (const b of bookings) {
      if (b.stationId) {
        const station = await ctx.db.get(b.stationId);
        if (station && station.currentBookingId === b._id) {
          await ctx.db.patch(station._id, {
            status: "available",
            currentBookingId: undefined,
          });
        }
      }
      await ctx.db.delete(b._id);
    }

    // Personal records.
    const logs = await ctx.db
      .query("notificationLogs")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    for (const l of logs) await ctx.db.delete(l._id);

    const subs = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    for (const s of subs) await ctx.db.delete(s._id);

    const prefs = await ctx.db
      .query("userNotificationPrefs")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    for (const p of prefs) await ctx.db.delete(p._id);

    await ctx.db.delete(args.userId);
    return { ok: true };
  },
});

/** Full history for one user (admin). */
export const userBookings = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    await requireAdminId(ctx);
    const rows = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    return rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
  },
});
