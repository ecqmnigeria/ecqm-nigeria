import { v } from "convex/values";
import { Id } from "./_generated/dataModel";
import { query, mutation } from "./_generated/server";
import {
  ensureSettings,
  requirePermission,
  requireUserId,
} from "./helpers";
import { PERMISSIONS } from "./rbac";
import {
  clampSessionMinutes,
  combineTs,
  estimateSessionCoins,
  fmtTime,
  gunLabel,
  isWeekday,
  pricingFrom,
  todayKey,
} from "./util";
import { isOpenForBookings, notifyUser } from "./bookingCore";
import { getWallet } from "./wallet";

/** Station list for the walk-in page and the admin QR-code panel. */
export const stations = query({
  args: {},
  handler: async (ctx) => {
    await requireUserId(ctx);
    const all = (await ctx.db.query("chargingStations").collect()).sort(
      (a, b) => a.orderIndex - b.orderIndex,
    );
    return all.map((s) => ({
      label: gunLabel(s),
      stationName: s.name,
      gun: s.gun ?? null,
      location: s.location ?? null,
      status: s.status,
      // Daily open/close marking by the admin — distinct from the physical
      // status so the UI can say "closed by the operator" vs "in use".
      adminOpen: s.adminOpen === true,
      _id: s._id,
    }));
  },
});

/** Walk-in page data: the gun's identity + who occupies it right now. */
export const stationInfo = query({
  args: { stationId: v.id("chargingStations") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const station = await ctx.db.get(args.stationId);
    if (!station) return null;

    let occ: {
      userName: string;
      status: string;
      slotEndTime: number | null;
    } | null = null;
    if (station.currentBookingId) {
      const booking = await ctx.db.get(station.currentBookingId);
      if (booking && booking.releasedAt === undefined) {
        const user = await ctx.db.get(booking.userId);
        occ = {
          userName: user?.name ?? user?.email ?? "Another driver",
          status: booking.status,
          slotEndTime: booking.slotEndTime ?? null,
        };
      }
    }

    // Whether the signed-in driver already has a booking/session in play
    // today — they must finish (or cancel) it before a walk-in session.
    const today = todayKey();
    const myBookings = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const mine = myBookings.filter(
      (b) =>
        b.bookingDate === today &&
        (["pending", "confirmed", "charging"].includes(b.status) ||
          (b.status === "completed" && b.releasedAt === undefined)),
    );

    return {
      _id: station._id,
      name: station.name,
      gun: station.gun ?? null,
      location: station.location ?? null,
      status: station.status,
      adminOpen: station.adminOpen === true,
      occupant: occ,
      myActiveBooking: mine[0]
        ? { status: mine[0].status, stationId: mine[0].stationId ?? null }
        : null,
    };
  },
});

/**
 * Walk-in check-in: a driver who just PHYSICALLY plugged their EV into a free
 * gun (no admin around, no pre-booked slot) claims that gun as their active
 * session from the walk-in page reachable via the QR code at the station.
 *
 * Why the driver must tap this: the gun's slot/queue assignment and the whole
 * lifecycle (45-min auto-complete, "move your EV" grace, overstay escalation,
 * queue promotion) are driven by booking + station records. Without a record
 * the unattended gun would look free forever: another driver could be booked
 * onto it while an unrecorded EV is on it, and nobody gets the fully-charged /
 * move-your-EV notifications.
 */
export const checkIn = mutation({
  args: {
    stationId: v.id("chargingStations"),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const today = todayKey();
    const now = Date.now();

    if (!isWeekday(today)) {
      throw new Error(
        "Walk-in charging is closed on weekends — it runs Monday to Friday.",
      );
    }

    const station = await ctx.db.get(args.stationId);
    if (!station) throw new Error("This charging gun doesn't exist.");
    if (station.status === "maintenance") {
      throw new Error(
        "This gun is under maintenance — use another charging gun.",
      );
    }
    if (!isOpenForBookings(station)) {
      throw new Error(
        "This gun is marked unavailable by the operator right now — use another open gun or join the queue.",
      );
    }
    if (station.currentBookingId !== undefined) {
      throw new Error(
        "This gun is already in use — check another free gun at the station or join the queue.",
      );
    }

    // One session per driver per day, exactly like booked slots: a live
    // booking (or an unreleased completed session still blocking the bay)
    // must be settled first.
    const myBookings = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    if (
      myBookings.some(
        (b) =>
          b.bookingDate === today &&
          (["pending", "confirmed", "charging"].includes(b.status) ||
            (b.status === "completed" && b.releasedAt === undefined)),
      )
    ) {
      throw new Error(
        "You already have an active booking or session today — finish or cancel it first, then check in again.",
      );
    }

    // Operating hours: a walk-in session has to fit a full charge before the
    // station closes, same as a booked slot.
    const settings = await ensureSettings(ctx);
    // A walk-in session is the same length a booked session would run: a
    // settings row written before the current floor must not open a shorter one.
    const sessionMinutes = clampSessionMinutes(settings.slotDurationMinutes);
    const sessionMs = sessionMinutes * 60_000;
    const open = combineTs(today, settings.openingTime);
    const close = combineTs(today, settings.closingTime);
    if (now < open || now + sessionMs > close) {
      throw new Error(
        `Walk-in charging runs ${settings.openingTime}–${settings.closingTime} and a session needs ${sessionMinutes} minutes. Come back during operating hours.`,
      );
    }

    // Pay-as-you-go: the wallet covers one full session before the bay opens.
    const pricing = pricingFrom(settings);
    const neededCoins = estimateSessionCoins(pricing, sessionMinutes);
    const wallet = await getWallet(ctx, userId);
    if ((wallet?.coins ?? 0) < neededCoins) {
      throw new Error(
        `Top up your wallet first — a walk-in session needs ${neededCoins} charge coins and you have ${wallet?.coins ?? 0}. Buy coins on your dashboard, then scan the gun again.`,
      );
    }

    const slotEndTime = now + sessionMs;
    const bookingId: Id<"bookings"> = await ctx.db.insert("bookings", {
      userId,
      stationId: station._id,
      bookingDate: today,
      slotStartTime: now,
      slotEndTime,
      status: "charging",
      chargingStartedAt: now,
      isQueued: false,
      reminded: true,
      walkIn: true,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.patch(station._id, {
      status: "occupied",
      currentBookingId: bookingId,
    });

    await notifyUser(ctx, {
      userId,
      bookingId,
      type: "charging_started",
      title: "Walk-in charging started",
      message: `Your session at ${gunLabel(station)} has started. Ends around ${fmtTime(slotEndTime)} — we'll alert you when your EV is fully charged.`,
      payload: {
        station: gunLabel(station),
        location: station.location ?? "",
        endTime: fmtTime(slotEndTime),
        chargeMinutes: String(sessionMinutes),
        coinsCharged: String(neededCoins),
      },
    });

    return { ok: true, bookingId, slotEndTime };
  },
});

/**
 * Admin daily opening: after the physical check at start of business, mark a
 * gun "Available" so users can book it; before opening (or on fault) mark it
 * "Unavailable" so it stops being bookable. Distinct from setMaintenance
 * (a physical condition) — this is the operator's bookability switch.
 */
export const setAvailability = mutation({
  args: {
    stationId: v.id("chargingStations"),
    open: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.STATIONS_MANAGE);
    const station = await ctx.db.get(args.stationId);
    if (!station) throw new Error("Charging gun not found.");
    await ctx.db.patch(station._id, { adminOpen: args.open });
    return { ok: true };
  },
});

/**
 * Mark every gun open or unbookable in one tap — start of business (check
 * passed) and end of day (close everything) are batch operations.
 */
export const setAllAvailability = mutation({
  args: { open: v.boolean() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.STATIONS_MANAGE);
    const all = await ctx.db.query("chargingStations").collect();
    let changed = 0;
    for (const s of all) {
      const open = s.adminOpen === true;
      if (open !== args.open) {
        await ctx.db.patch(s._id, { adminOpen: args.open });
        changed++;
      }
    }
    return { ok: true, changed };
  },
});

/** Admin: retire a gun that's physically unavailable (staff change, fault). */
export const setMaintenance = mutation({
  args: {
    stationId: v.id("chargingStations"),
    maintenance: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.STATIONS_MANAGE);
    const station = await ctx.db.get(args.stationId);
    if (!station) throw new Error("Charging gun not found.");
    if (args.maintenance && station.status === "occupied") {
      throw new Error(
        "A driver is on this gun — wait for the session to finish first.",
      );
    }
    await ctx.db.patch(station._id, {
      status: args.maintenance ? "maintenance" : "available",
    });
    return { ok: true };
  },
});
