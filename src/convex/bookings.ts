import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import {
  ensureSettings,
  requirePermission,
  requireUserId,
} from "./helpers";
import { PERMISSIONS } from "./rbac";
import { GRACE_PERIOD_MINUTES, overlaps, todayKey, isValidDateKey, fmtTime, gunLabel } from "./util";
import {
  buildSlots,
  getQueue,
  notifyUser,
  renumberQueue,
  promoteNextInQueue,
  releaseStation,
  usableStationCount,
  validateBookingDate,
  validateSlotWindow,
  type SlotInfo,
} from "./bookingCore";

/** Live slot grid for a date (public to signed-in users). */
export const slots = query({
  args: { date: v.string() },
  handler: async (ctx, args): Promise<SlotInfo[]> => {
    if (!isValidDateKey(args.date)) return [];
    return await buildSlots(ctx, args.date);
  },
});

/** Stations with the booking occupying each occupied bay. */
export const stationStatus = query({
  args: {},
  handler: async (ctx) => {
    const stations = await ctx.db.query("chargingStations").collect();
    const sorted = stations.sort((a, b) => a.orderIndex - b.orderIndex);
    return Promise.all(
      sorted.map(async (station) => {
        const booking = station.currentBookingId
          ? await ctx.db.get(station.currentBookingId)
          : null;
        const user = booking ? await ctx.db.get(booking.userId) : null;
        return {
          _id: station._id,
          name: gunLabel(station),
          gun: station.gun ?? null,
          location: station.location ?? null,
          status: station.status,
          orderIndex: station.orderIndex,
          booking: booking
            ? {
                _id: booking._id,
                status: booking.status,
                slotStartTime: booking.slotStartTime ?? null,
                slotEndTime: booking.slotEndTime ?? null,
                chargingStartedAt: booking.chargingStartedAt ?? null,
                graceDeadline: booking.graceDeadline ?? null,
                userName: user?.name ?? user?.email ?? "Guest",
              }
            : null,
        };
      }),
    );
  },
});

/** Create a booking — direct slot if free, otherwise queue (FIFO). */
export const create = mutation({
  args: {
    date: v.string(),
    slotStart: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const settings = await ensureSettings(ctx);
    const now = Date.now();
    validateBookingDate(args.date);
    const dateKey = args.date;

    const stations = await ctx.db.query("chargingStations").collect();
    const capacity = usableStationCount(stations);
    if (capacity === 0) {
      throw new Error(
        "All charging guns are under maintenance. Bookings are paused.",
      );
    }

    // Duplicate protection: one active booking per user per day.
    const existing = await ctx.db
      .query("bookings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const activeForDay = existing.filter(
      (b) =>
        b.bookingDate === dateKey &&
        ["pending", "confirmed", "charging"].includes(b.status),
    );
    if (activeForDay.length > 0) {
      throw new Error(
        "You already have an active booking for this day. Cancel it first to rebook.",
      );
    }

    let slotStartTime: number | undefined;
    let slotEndTime: number | undefined;
    let assignedStation: Id<"chargingStations"> | undefined;
    let status: "confirmed" | "pending" = "confirmed";
    let isQueued = false;
    let queuePosition: number | undefined;

    if (args.slotStart !== undefined) {
      // Direct slot booking path.
      const window = validateSlotWindow(settings, dateKey, args.slotStart);
      slotStartTime = window.startTs;
      slotEndTime = window.endTs;
      if (window.startTs <= now) {
        throw new Error("That slot has already started.");
      }

      const dayBookings = await ctx.db
        .query("bookings")
        .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
        .collect();
      const conflicting = dayBookings.filter(
        (b) =>
          b.slotStartTime !== undefined &&
          ["pending", "confirmed", "charging"].includes(b.status) &&
          overlaps(window.startTs, window.endTs, b.slotStartTime, b.slotEndTime ?? 0),
      );
      // A bay is only free if NO live booking still claims it (see the
      // matching block in appBookings.bookSlot: window overlap alone lets a
      // single bay be handed to multiple drivers once sessions extend past
      // their stored windows — those ghost bookings never enter the queue).
      const busyBayIds = new Set<Id<"chargingStations">>();
      for (const b of dayBookings) {
        if (
          b.stationId &&
          b.releasedAt === undefined &&
          ["pending", "confirmed", "charging", "completed"].includes(b.status)
        ) {
          busyBayIds.add(b.stationId);
        }
      }
      if (conflicting.length >= capacity) {
        isQueued = true;
        status = "confirmed";
      } else {
        // Assign the first usable bay not already claimed today — only guns
        // the admin marked available take auto-assignments.
        const freeBay = stations
          .filter(
            (s) =>
              s.status !== "maintenance" &&
              s.adminOpen === true &&
              !busyBayIds.has(s._id),
          )
          .sort((a, b) => a.orderIndex - b.orderIndex)[0];
        assignedStation = freeBay?._id;
        if (!assignedStation) {
          isQueued = true;
        }
      }
    } else {
      // Join-queue path.
      isQueued = true;
    }

    if (isQueued) {
      // Renumber first so this position calculus runs against a clean 1..N
      // sequence — a departed member must never inflate the next position.
      await renumberQueue(ctx, dateKey);
      const queue = await getQueue(ctx, dateKey);
      if (queue.length >= settings.maxQueueSize) {
        throw new Error(
          `The queue for this day is full (${settings.maxQueueSize} max). Try another day.`,
        );
      }
      queuePosition = queue.length + 1;
      status = "confirmed";
    }

    const stationDoc = assignedStation
      ? stations.find((s) => s._id === assignedStation)
      : undefined;

    const bookingId = await ctx.db.insert("bookings", {
      userId,
      stationId: isQueued ? undefined : assignedStation,
      bookingDate: dateKey,
      slotStartTime: isQueued ? undefined : slotStartTime,
      slotEndTime: isQueued ? undefined : slotEndTime,
      status,
      queuePosition: isQueued ? queuePosition : undefined,
      isQueued,
      createdAt: now,
      updatedAt: now,
    });

    const startLabel = slotStartTime
      ? `${dateKey}, ${fmtTime(slotStartTime)}`
      : dateKey;
    await notifyUser(ctx, {
      userId,
      bookingId,
      type: "booking_confirmed",
      title: isQueued ? "Added to queue" : "Booking confirmed",
      message: isQueued
        ? `You're #${queuePosition} in the queue for ${dateKey}. We'll notify you when it's your turn.`
        : `Your charging slot on ${startLabel} is confirmed.`,
      payload: isQueued
        ? {
            queuePosition: String(queuePosition ?? 1),
            when: dateKey,
            chargeMinutes: String(settings.slotDurationMinutes),
          }
        : {
            when: dateKey,
            chargeMinutes: String(settings.slotDurationMinutes),
            station: stationDoc ? gunLabel(stationDoc) : "the charging gun",
            location: stationDoc?.location ?? "",
          },
    });

    return { bookingId, isQueued, queuePosition: queuePosition ?? null };
  },
});

/** Cancel a booking (owner or admin). Frees the bay / re-queues. */
export const cancel = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const booking = await ctx.db.get(args.bookingId);
    if (!booking) throw new Error("Booking not found.");
    const user = await ctx.db.get(userId);
    if (booking.userId !== userId && user?.role !== "admin") {
      throw new Error("You can only cancel your own bookings.");
    }
    if (["cancelled", "completed", "no_show"].includes(booking.status)) {
      throw new Error("This booking is already closed.");
    }

    const now = Date.now();
    const wasCharging = booking.status === "charging";
    const wasQueued = booking.isQueued;

    await ctx.db.patch(booking._id, {
      status: "cancelled",
      isQueued: false,
      queuePosition: undefined,
      updatedAt: now,
    });
    // Compact the queue so positions behind the leaver walk up immediately —
    // stored numbers must match the computed order the admin panel shows.
    await renumberQueue(ctx, booking.bookingDate);

    if (wasCharging || (!wasQueued && booking.stationId)) {
      await releaseStation(ctx, booking, now);
    }

    await notifyUser(ctx, {
      userId: booking.userId,
      bookingId: booking._id,
      type: "cancelled",
      title: "Booking cancelled",
      message: `Your booking for ${booking.bookingDate} has been cancelled.`,
      payload: { when: booking.bookingDate },
    });

    // Free bay → promote next in queue.
    if (wasCharging) {
      await promoteNextInQueue(ctx, booking.bookingDate, now);
    }

    return { ok: true };
  },
});

/** Mark the EV in a bay as fully charged (admin). */
export const markCharged = mutation({
  args: { stationId: v.id("chargingStations") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.BOOKINGS_MANAGE);
    const station = await ctx.db.get(args.stationId);
    if (!station) throw new Error("Station not found.");
    if (station.status !== "occupied" || !station.currentBookingId) {
      throw new Error("No EV is charging in this gun.");
    }
    const booking = await ctx.db.get(station.currentBookingId);
    if (!booking) throw new Error("Active booking not found.");

    const now = Date.now();
    await ctx.db.patch(booking._id, {
      status: "completed",
      completedAt: now,
      notifiedFullyCharged: true,
      graceDeadline: now + GRACE_PERIOD_MINUTES * 60_000,
      // Only "fully charged" — the EV is still in the gun. The bay stays
      // occupied and overtime keeps accruing until the move is confirmed
      // with the operator's code (or an admin clears the bay).
      updatedAt: now,
    });

    await notifyUser(ctx, {
      userId: booking.userId,
      bookingId: booking._id,
      type: "fully_charged",
      title: "Your EV is fully charged!",
      message: `Your EV is fully charged! Please move your vehicle from ${gunLabel(station)} within ${GRACE_PERIOD_MINUTES} minutes.`,
      payload: {
      station: gunLabel(station),
      location: station.location ?? "",
      graceMinutes: String(GRACE_PERIOD_MINUTES),
      },
    });

    return { ok: true, graceDeadline: now + GRACE_PERIOD_MINUTES * 60_000 };
  },
});

/** Manually advance the queue into the next free bay (admin). */
export const advanceQueue = mutation({
  args: { date: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.BOOKINGS_MANAGE);
    const dateKey = args.date ?? todayKey();
    const promoted = await promoteNextInQueue(ctx, dateKey, Date.now());
    if (!promoted) {
      throw new Error("No free bay or no one waiting in the queue.");
    }
    return { ok: true };
  },
});
