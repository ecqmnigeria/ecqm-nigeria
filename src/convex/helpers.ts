import { getAuthUserId } from "@convex-dev/auth/server";
import { QueryCtx, MutationCtx } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { can, roleOf, type Permission } from "./rbac";
import { DEFAULT_SETTINGS } from "./util";

export type AppUser = Doc<"users">;
export type BusinessSettingsDoc = Doc<"businessSettings">;

/** Id of the signed-in user, throws if signed out or if the account was
 *  trashed by an admin. The trash check is the single gate that keeps a
 *  removed account from booking, starting a session or spending coins —
 *  restoring the account (clearing deletedAt) immediately makes it work
 *  again. */
export async function requireUserId(
  ctx: QueryCtx | MutationCtx,
): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error("You must be signed in to do that.");
  const user = await ctx.db.get(userId);
  if (user?.deletedAt !== undefined) {
    throw new Error(
      "This account has been closed. Contact the Pro-Code Solutions operator if you think that's a mistake.",
    );
  }
  return userId;
}

export async function getUser(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
): Promise<AppUser> {
  const user = await ctx.db.get(userId);
  if (!user) throw new Error("Account not found.");
  return user;
}

/**
 * Gate an endpoint on one permission from rbac.ts.
 *
 * Returns the caller's id and role so the handler does not load the user
 * twice. Admins hold every permission; an operator passes the day-to-day
 * ones (stations, bookings, payments, reports) and is refused the rest.
 */
export async function requirePermission(
  ctx: QueryCtx | MutationCtx,
  permission: Permission,
): Promise<{ userId: Id<"users">; role: string }> {
  const userId = await requireUserId(ctx);
  const user = await ctx.db.get(userId);
  if (!can(user?.role, permission)) {
    throw new Error(
      `You don't have permission to do that (${permission} required). Ask an admin to grant it.`,
    );
  }
  return { userId, role: roleOf(user?.role) };
}

/** Settings row if it exists (query-safe: never writes). */
export async function getSettingsRow(
  ctx: QueryCtx | MutationCtx,
): Promise<BusinessSettingsDoc | null> {
  return await ctx.db
    .query("businessSettings")
    .withIndex("by_creation_time")
    .first();
}

/** Settings for reads — falls back to defaults without writing. */
export async function getSettingsOrDefault(
  ctx: QueryCtx | MutationCtx,
): Promise<BusinessSettingsDoc> {
  const row = await getSettingsRow(ctx);
  if (row) return row;
  return {
    _id: "settings-fallback" as unknown as Id<"businessSettings">,
    _creationTime: 0,
    ...DEFAULT_SETTINGS,
    updatedAt: 0,
  };
}

/**
 * Settings for writes — creates the row with defaults on first use and
 *  self-heals rows seeded by older builds: the pre-45-minute default (60) and
 *  rows created before pay-as-you-go pricing existed.
 */
export async function ensureSettings(
  ctx: MutationCtx,
): Promise<BusinessSettingsDoc> {
  let row = await getSettingsRow(ctx);
  if (!row) {
    const id = await ctx.db.insert("businessSettings", {
      ...DEFAULT_SETTINGS,
      updatedAt: Date.now(),
    });
    return (await ctx.db.get(id))!;
  }
  const patch: Record<string, unknown> = {};
  // Older rows have no pricing columns — fill them in once so the wallet has
  // real numbers to charge against.
  if (row.currency === undefined) patch.currency = DEFAULT_SETTINGS.currency;
  if (row.coinPrice === undefined) patch.coinPrice = DEFAULT_SETTINGS.coinPrice;
  if (row.coinsPerKwh === undefined)
    patch.coinsPerKwh = DEFAULT_SETTINGS.coinsPerKwh;
  if (row.chargerPowerKw === undefined)
    patch.chargerPowerKw = DEFAULT_SETTINGS.chargerPowerKw;
  if (row.overtimeCoinsPerMinute === undefined)
    patch.overtimeCoinsPerMinute = DEFAULT_SETTINGS.overtimeCoinsPerMinute;
  if (Object.keys(patch).length > 0) {
    await ctx.db.patch(row._id, { ...patch, updatedAt: Date.now() });
    row = (await ctx.db.get(row._id))!;
  }
  return row;
}

export { isRole } from "./rbac";
