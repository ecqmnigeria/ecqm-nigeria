import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import {
  requirePermission,
  requireUserId,
} from "./helpers";
import { PERMISSIONS, roleOf } from "./rbac";
import { ROLES } from "./schema";
import { USER_TRASH_RETENTION_DAYS } from "./util";

/** All users with booking counts (admin). Active (non-trashed) users only. */
export const allUsers = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, PERMISSIONS.USERS_MANAGE);
    const users = await ctx.db.query("users").collect();
    const bookings = await ctx.db.query("bookings").collect();
    return users
      .filter((u) => u.deletedAt === undefined)
      .map((u) => ({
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

/** Trashed (soft-deleted) users with days-remaining until auto-purge (admin). */
export const trashedUsers = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, PERMISSIONS.USERS_MANAGE);
    const users = await ctx.db.query("users").collect();
    const now = Date.now();
    return users
      .filter((u) => u.deletedAt !== undefined)
      .map((u) => {
        const purgeAt = (u.deletedAt ?? 0) + USER_TRASH_RETENTION_DAYS * 86_400_000;
        const daysLeft = Math.max(0, Math.ceil((purgeAt - now) / 86_400_000));
        return {
          _id: u._id,
          name: u.name ?? null,
          email: u.email ?? null,
          phone: u.phone ?? null,
          vehicleReg: u.vehicleReg ?? null,
          role: u.role ?? "user",
          isAnonymous: u.isAnonymous ?? false,
          deletedAt: u.deletedAt ?? now,
          purgeAt,
          daysLeft,
        };
      })
      .sort((a, b) => a.purgeAt - b.purgeAt); // soonest purge first
  },
});

/**
 * Promote or demote an account's role (admin only).
 *
 * Promotion and demotion are the same call: pick the role the person should
 * hold. Guards:
 * - you cannot change your own role, so an admin can never lock themselves out;
 * - the last admin cannot be demoted, so a site always has someone who can
 *   manage people and setup;
 * - trashed accounts keep their role until restored.
 */
export const setRole = mutation({
  args: {
    userId: v.id("users"),
    role: v.union(
      v.literal(ROLES.ADMIN),
      v.literal(ROLES.OPERATOR),
      v.literal(ROLES.USER),
    ),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.USERS_MANAGE);
    const me = await requireUserId(ctx);
    if (me === args.userId) {
      throw new Error("You can't change your own role.");
    }
    const target = await ctx.db.get(args.userId);
    if (!target) throw new Error("User not found.");
    if (target.deletedAt !== undefined) {
      throw new Error("Restore this account before changing its role.");
    }
    const current = target.role ?? ROLES.USER;
    if (current === args.role) return { ok: true, previous: current, role: args.role };

    // Demoting an admin: never leave the site with no admin.
    if (current === ROLES.ADMIN && args.role !== ROLES.ADMIN) {
      const users = await ctx.db.query("users").collect();
      const admins = users.filter(
        (u) => u.role === ROLES.ADMIN && u.deletedAt === undefined,
      );
      if (admins.length <= 1) {
        throw new Error(
          "This is the only admin. Promote another account to admin first, then demote this one.",
        );
      }
    }

    await ctx.db.patch(args.userId, { role: args.role });
    return { ok: true, previous: current, role: args.role };
  },
});

/**
 * Count active accounts per role (admin). The Users panel uses it to show the
 * picker how many admins exist, and the server refuses the last demotion.
 */
export const roleCounts = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, PERMISSIONS.USERS_MANAGE);
    const users = await ctx.db.query("users").collect();
    const counts: Record<string, number> = {
      [ROLES.ADMIN]: 0,
      [ROLES.OPERATOR]: 0,
      [ROLES.USER]: 0,
    };
    for (const u of users) {
      if (u.deletedAt !== undefined) continue;
      // roleOf folds the legacy "member" value into driver, so the numbers
      // match the badges the panel shows.
      const role = roleOf(u.role);
      counts[role] = (counts[role] ?? 0) + 1;
    }
    return counts;
  },
});

/**
 * Move a user to the trash (admin, soft delete). Detaches live operational
 * state (frees any bay their bookings hold, cancels active/pending bookings,
 * detaches station references) so operations aren't blocked, but keeps the
 * user row plus bookings/logs/prefs history for restoration. The user can no
 * longer sign in while trashed. Restorable for
 * {@link USER_TRASH_RETENTION_DAYS} days, after which the sweep purges them.
 */
export const deleteUser = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.USERS_MANAGE);
    const me = await requireUserId(ctx);
    if (me === args.userId) {
      throw new Error("You can't delete your own account.");
    }
    const target = await ctx.db.get(args.userId);
    if (!target) throw new Error("User not found.");
    if (target.role === "admin") {
      throw new Error("Admins can't be deleted — demote them first.");
    }
    if (target.deletedAt !== undefined) {
      throw new Error("User is already in the trash.");
    }

    // Detach live state: free any bay their bookings hold and cancel bookings
    // that are still pending/confirmed/charging (completed/cancelled history
    // is kept as-is for restoration).
    const bookings = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    const now = Date.now();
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
      if (["pending", "confirmed", "charging", "no_show"].includes(b.status)) {
        await ctx.db.patch(b._id, {
          status: "cancelled",
          stationId: undefined,
          updatedAt: now,
        });
      } else if (b.stationId) {
        await ctx.db.patch(b._id, { stationId: undefined, updatedAt: now });
      }
    }

    await ctx.db.patch(args.userId, { deletedAt: now });
    return { ok: true };
  },
});

/** Restore a trashed user (admin). Returns them to full active status. */
export const restoreUser = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.USERS_MANAGE);
    const target = await ctx.db.get(args.userId);
    if (!target) throw new Error("User not found.");
    if (target.deletedAt === undefined) {
      throw new Error("User is not in the trash.");
    }
    await ctx.db.patch(args.userId, { deletedAt: undefined });
    return { ok: true };
  },
});

/**
 * Permanently delete a trashed user (admin). Removes the user, their bookings
 * and their personal records (notification logs, push subscriptions,
 * notification preferences). Works from the trash — or on any user via
 * args.fromTrash=false semantics retained for backwards compatibility.
 */
export const deleteForever = mutation({
  args: { userId: v.id("users"), fromTrash: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.USERS_MANAGE);
    const me = await requireUserId(ctx);
    if (me === args.userId) {
      throw new Error("You can't delete your own account.");
    }
    const target = await ctx.db.get(args.userId);
    if (!target) throw new Error("User not found.");
    if (args.fromTrash && target.deletedAt === undefined) {
      throw new Error("User is not in the trash.");
    }
    if (target.role === "admin") {
      throw new Error("Admins can't be deleted — demote them first.");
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
          await ctx.db.patch(b._id, { stationId: undefined });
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
    await requirePermission(ctx, PERMISSIONS.USERS_MANAGE);
    const rows = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    return rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
  },
});
