import { mutation, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireUserId, ensureSettings } from "./helpers";
import { ROLES } from "./schema";

/**
 * The physical charging-station layout: 6 stations × 2 guns (A/B) = 12
 * charging slots. Each gun is one row in `chargingStations` (one bookable
 * slot), so every booking/capacity/queue path treats "a station" uniformly.
 * To add or rename stations, change this table and the migration in
 * ensureBootstrap below handles the DB re-seed on next dashboard load.
 */
export const STATION_DEFS = [
  { name: "Riyom", location: "GOP/ECQM Plaza" },
  { name: "Gurara", location: "Car park, 2nd Floor" },
  { name: "Mambilla", location: "Car park, 2nd Floor" },
  { name: "Dabengwa", location: "Car park, 3rd Floor" },
  { name: "Ikogosi", location: "Car park, 3rd Floor" },
  { name: "Kajuru", location: "Car park, 3rd Floor" },
] as const;
const GUNS = ["A", "B"] as const;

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
      await ctx.db.patch(userId, { role: ROLES.USER });      return { role: ROLES.USER };    }    await ctx.db.patch(userId, { role: ROLES.ADMIN });    return { role: ROLES.ADMIN };  },});/** * Idempotent station-layout convergence: `chargingStations` becomes a
 * 6-station × 2-gun layout. Internal (CLI/schedulers can invoke it too, but
 * the auth guard lives on the public ensureBootstrap entry below).
 *
 * Migration semantics (all idempotent):
 * - zero stations → insert all 12 guns;
 * - legacy rows without a `gun` field (old "Bay N" layout): the FIRST legacy
 *   row is repurposed in place as "Riyom · Gun A" so historical bookings keep
 *   a valid stationId and their station label updates everywhere; remaining
 *   free legacy rows are repurposed too, and if we ever run out of legacy
 *   rows the rest are inserted fresh. Occupied legacy rows beyond those are
 *   left untouched until their session ends (they keep working normally);
 * - rows already matching the layout are kept, so currentBookingId and live
 *   sessions are never disrupted by redeploying.
 */export const convergeStations = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ seeded: number }> => {
    const desired: {
      name: string;
      gun: string;
      location: string;
    }[] = [];
    for (const def of STATION_DEFS) {
      for (const gun of GUNS) {
        desired.push({ name: def.name, gun, location: def.location });
      }
    }

    const existing = (await ctx.db.query("chargingStations").collect()).sort(
      (a, b) => a.orderIndex - b.orderIndex,
    );

    // Which desired guns already exist (same station + gun letter)?
    // Kept intentionally simple: presence is matched by name + gun letter.
    const present = new Set(
      existing
        .filter((s) => s.gun !== undefined)
        .map((s) => `${s.name}#${s.gun}`),
    );

    // Legacy rows (no `gun` field yet): repurpose the free ones in place,
    // first-loaded-first, so live/old bookings keep working.
    const legacy = existing.filter((s) => s.gun === undefined);
    let legacyCursor = 0;
    for (const row of legacy) {
      if (row.status === "occupied") break; // session in flight — leave it
      const target = desired.find(
        (d) => !present.has(`${d.name}#${d.gun}`),
      );
      if (!target) break;
      await ctx.db.patch(row._id, {
        name: target.name,
        gun: target.gun,
        location: target.location,
      });
      present.add(`${target.name}#${target.gun}`);
      legacyCursor++;
    }
    // Any legacy rows left (occupied or layout already complete) stay as
    // ordinary stations; delete only free leftovers once the layout is full.
    const layoutComplete = present.size === desired.length;
    for (const row of legacy.slice(legacyCursor)) {
      if (
        layoutComplete &&
        row.status !== "occupied" &&
        row.currentBookingId === undefined
      ) {
        await ctx.db.delete(row._id);
      }
    }

    // Keep existing rows' labels in sync with the defined layout (e.g. a
    // location rename) — matching rows are never re-seeded, so without this
    // pass an updated display name/location would never reach the DB.
    for (const row of existing) {
      if (row.gun === undefined) continue;
      const target = desired.find((d) => d.name === row.name && d.gun === row.gun);
      if (target && row.location !== target.location) {
        await ctx.db.patch(row._id, { location: target.location });
      }
    }

    // Insert whatever is still missing, in defined order.
    let inserted = 0;
    const after = (await ctx.db.query("chargingStations").collect()).sort(
      (a, b) => a.orderIndex - b.orderIndex,
    );
    let nextIndex =
      (after[after.length - 1]?.orderIndex ?? -1) + 1;
    for (const d of desired) {
      if (present.has(`${d.name}#${d.gun}`)) continue;
      await ctx.db.insert("chargingStations", {
        name: d.name,
        gun: d.gun,
        location: d.location,
        status: "available",
        orderIndex: nextIndex++,
      });
      inserted++;
    }

    return { seeded: inserted };
  },
});

/**
 * Idempotent first-run provisioning, safe to call on every dashboard load:
 * creates the settings row and converges the station layout.
 */
export const ensureBootstrap = mutation({
  args: {},
  handler: async (ctx): Promise<{ seeded: number }> => {
    await requireUserId(ctx);
    await ensureSettings(ctx);
    return ctx.runMutation(internal.roleBootstrap.convergeStations, {});
  },
});
