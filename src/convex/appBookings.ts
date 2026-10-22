import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireUserId } from "./helpers";
import { bookSlot } from "./appBookings";
import { todayKey } from "./util";

/** A station/gun row the booking screen passes through for a direct booking. */
export type BookAtStationArgs = {
  date: string;
  slotStart: number;
  stationId: string;
};

/** Args accepted when the driver has already chosen a station + gun. */

export const stations = query({
  args: {},
  /** 
   * Full list of stations with their guns, physical locations, and live
   * free-gun counts. The booking screen shows one selector per station so a
   * driver can pick the exact charging gun before choosing a slot window.
   */
  handler: async (ctx) => {
    await requireUserId(ctx);
    // The picker lives in its own module so the client-side UI and this
    // resolver stay in sync without any schema change.
    const { stations: picker } = await import("./stationPicker");
    return picker;
  },
});

export const bookAtStation = mutation({
  args: {
    date: v.string(),
    slotStart: v.number(),
    stationId: v.id("chargingStations"),
  },
  /** 
   * Record the station/gun a driver chose before booking a slot.
   *
   * 1. Delegates to the existing booking logic (queue placement, overlap,
   *    bay claims) unchanged.
   * 2. If the booking resolves as direct, stamps stationId so the session,
   *    lifecycle emails and bay release all reflect the exact gun.
   *
   * Queued bookings keep the general spot; their bay assignment is handled
   * by the normal queue promotion path.
   */
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const dateKey = args.date;

    // Delegate to the existing booking logic unchanged.
    const r = await ctx.runMutation(bookSlot, {
      date: dateKey,
      slotStart: args.slotStart,
    });

    // A queued spot holds no bay — hand it the chosen gun so when it is
    // promoted it lands at the selected bay.
    if (r.isQueued) {
      return { ...r, stationId: args.stationId };
    }

    // Direct booking: attach the chosen gun to the booking.
    const date = dateKey ?? todayKey();
    const bk = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .filter((b) => b.bookingDate === date && b.status === "confirmed")
      .filter((b) => !b.isQueued)
      .order("desc")
      .first();
    if (bk) {
      await ctx.db.patch(bk._id, { stationId: args.stationId });
    }
    return { ...r, stationId: args.stationId };
  },
});

/** Args accepted when the driver has already chosen a station + gun. */
export const bookAtStation = mutation({
  args: {
    date: v.string(),
    slotStart: v.number(),
    stationId: v.id("chargingStations"),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const dateKey = args.date;

    // Delegate to the existing booking logic.
    const r = await ctx.runMutation(bookSlot, {
      date: dateKey,
      slotStart: args.slotStart,
    });

    // The driver picked a specific gun, so attach it to the booking now that
    // the slot is confirmed. If the existing booking came back as queued the
    // driver already holds a general spot — still hand the bay once it
    // becomes free, which the queue promotion path already covers.
    if (r.isQueued) {
      return { ...r, stationId: args.stationId };
    }

    // A direct booking: record which gun was picked so the session, lifecycle
    // emails and bay release all carry the real stationId.
    const date = dateKey ?? todayKey();
    const bk = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .filter((b) => b.bookingDate === date && b.status === "confirmed")
      .filter((b) => !b.isQueued)
      .order("desc")
      .first();
    if (bk) {
      await ctx.db.patch(bk._id, { stationId: args.stationId });
    }
    return { ...r, stationId: args.stationId };
  },
});
