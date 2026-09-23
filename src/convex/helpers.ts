import { getAuthUserId } from "@convex-dev/auth/server";
import { QueryCtx, MutationCtx } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { ROLES } from "./schema";
import { DEFAULT_SETTINGS } from "./util";

export type AppUser = Doc<"users">;
export type BusinessSettingsDoc = Doc<"businessSettings">;

/** Id of the signed-in user, throws if signed out. */
export async function requireUserId(
  ctx: QueryCtx | MutationCtx,
): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error("You must be signed in to do that.");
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

/** Settings for writes — creates the row with defaults on first use. */
export async function ensureSettings(
  ctx: MutationCtx,
): Promise<BusinessSettingsDoc> {
  const row = await getSettingsRow(ctx);
  if (row) return row;
  const id = await ctx.db.insert("businessSettings", {
    ...DEFAULT_SETTINGS,
    updatedAt: Date.now(),
  });
  return (await ctx.db.get(id))!;
}

export function isRole(value: unknown): boolean {
  return (
    value === ROLES.ADMIN || value === ROLES.USER || value === ROLES.MEMBER
  );
}
