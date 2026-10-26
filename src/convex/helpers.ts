import { getAuthUserId } from "@convex-dev/auth/server";
import { QueryCtx, MutationCtx } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { ROLES } from "./schema";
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
      "This account has been closed. Contact the ECQM operator if you think that's a mistake.",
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

export async function requireAdminId(
  ctx: QueryCtx | MutationCtx,
): Promise<Id<"users">> {
  const userId = await requireUserId(ctx);
  const user = await ctx.db.get(userId);
  if (user?.role !== ROLES.ADMIN) {
    throw new Error("Admin access required.");
  }
  return userId;
}

export async function isAdmin(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
): Promise<boolean> {
  const user = await ctx.db.get(userId);
  return user?.role === ROLES.ADMIN;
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

/**
 * Migration: settings rows created before the 45-minute lifecycle change
 * still hold slotDurationMinutes/maxBookingDurationMinutes = 60. The admin UI
 * caps both at 45, so those stale rows are unreachable there — treat them as
 * uninitialized and snap them to the current defaults in place.
 */
function staleLegacyDuration(row: BusinessSettingsDoc): boolean {
  return (
    row.slotDurationMinutes === 60 && row.maxBookingDurationMinutes === 60
  );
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
  if (staleLegacyDuration(row)) {
    patch.slotDurationMinutes = DEFAULT_SETTINGS.slotDurationMinutes;
    patch.maxBookingDurationMinutes = DEFAULT_SETTINGS.maxBookingDurationMinutes;
  }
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

export function isRole(value: unknown): boolean {
  return (
    value === ROLES.ADMIN || value === ROLES.USER || value === ROLES.MEMBER
  );
}
