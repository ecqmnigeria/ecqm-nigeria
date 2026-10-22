import { QueryCtx, MutationCtx } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  GRACE_PERIOD_MINUTES,
  combineTs,
  dateKeyFromTs,
  generateSlots,
  overlaps,
  todayKey,
  MAX_ADVANCE_DAYS,
  isValidDateKey,
  isWeekday,
  gunLabel,
  fmtTime,
} from "./util";
import { ensureSettings, getSettingsOrDefault } from "./helpers";

export type BookingDoc = Doc<"bookings">;
export type StationDoc = Doc<"chargingStations">;

/** Count bays that can accept EVs (not in maintenance). */
export function usableStationCount(stations: StationDoc[]): number {
  return stations.filter((s) => s.status !== "maintenance").length;
}

export interface SlotInfo {
  startTs: number;
  endTs: number;
  label: string;
  booked: number;
  capacity: number;
  status: "available" | "full" | "past" | "maintenance";
}

/** Build the slot grid for a date with live availability. */
export async function buildSlots(
  ctx: QueryCtx | MutationCtx,
  dateKey: string,
): Promise<SlotInfo[]> {
  // The station only operates Monday–Friday (MTN ECQM schedule).
  if (!isWeekday(dateKey)) return [];
  const settings = await getSettingsOrDefault(ctx);
  const stations = await ctx.db.query("chargingStations").collect();
  const capacity = usableStationCount(stations);
  const inMaintenance = stations.length - capacity > 0;

  const bookings = await ctx.db
    .query("bookings")
    .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
    .collect();
  // A window is occupied while ANY live claim still holds it: not just
  // pending/confirmed/charging, but also a completed session whose EV hasn't
  // been moved out yet (releasedAt unstamped). Otherwise the 9:00 window the
  // user just booked would flip back to "available" for everyone else the
  // moment the session shows completed — before the bay is physically free.
  const active = bookings.filter(
    (b) =>
      b.slotStartTime !== undefined &&
      (["confirmed", "charging", "pending"].includes(b.status) ||
        (b.status === "completed" && b.releasedAt === undefined)),
  );

  const now = Date.now();
  const slots = generateSlots(
    settings.openingTime,
    settings.closingTime,
    settings.slotDurationMinutes,
    dateKey,
  );

  return slots.map((slot) => {
    const booked = active.filter((b) =>
      overlaps(slot.startTs, slot.endTs, b.slotStartTime!, b.slotEndTime!),
    ).length;
    let status: SlotInfo["status"] = "available";
    if (slot.endTs <= now) status = "past";
    else if (capacity === 0 && inMaintenance) status = "maintenance";
    else if (booked >= capacity) status = "full";
    return { ...slot, booked, capacity, status };
  });
}

export async function notifyUser(
  ctx: MutationCtx,
  notifyArgs: {
    userId: Id<"users">;
    bookingId?: Id<"bookings">;
    type:
      | "fully_charged"
      | "your_turn"
      | "booking_confirmed"
      | "reminder"
      | "cancelled"
      | "queue_update"
      | "charging_started"
      | "almost_done"
      | "admin_escalation"
      | "driver_escalation"
      | "turn_soon"
      | "welcome";
    title: string;
    message: string;
    payload?: Record<string, unknown>;
  },
) {
  await ctx.runMutation(internal.notifications.logNotification, {
    userId: notifyArgs.userId,
    bookingId: notifyArgs.bookingId,
    notificationType: notifyArgs.type,
    title: notifyArgs.title,
    message: notifyArgs.message,
    payload: notifyArgs.payload ?? {},
  });
}

/** Queue entries for a date, in position order. */
export async function getQueue(
  ctx: QueryCtx | MutationCtx,
  dateKey: string,
): Promise<BookingDoc[]> {
  const rows = await ctx.db
    .query("bookings")
    .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
    .collect();
  return rows
    .filter((b) => b.isQueued && b.status === "confirmed")
    .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));
}

/**
 * Every driver waiting for charging time on a date: FIFO-queued entries
 * (no slot yet) plus drivers who booked a slot window but haven't started
 * charging. This is what "Drivers in queue" counts — a driver who books a
 * future slot while someone else is charging IS waiting and must show up.
 */
export async function getWaitingDrivers(
  ctx: QueryCtx | MutationCtx,
  dateKey: string,
): Promise<BookingDoc[]> {
  const rows = await ctx.db
    .query("bookings")
    .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
    .collect();
  const fifo = rows.filter(
    (b) => b.isQueued && b.status === "confirmed",
  );
  const slotHolders = rows.filter(
    (b) => !b.isQueued && ["pending", "confirmed"].includes(b.status),
  );
  fifo.sort(
    (a, b) =>
      (a.queuePosition ?? 0) - (b.queuePosition ?? 0) ||
      a.createdAt - b.createdAt,
  );
  slotHolders.sort(
    (a, b) =>
      (a.slotStartTime ?? a.createdAt) - (b.slotStartTime ?? b.createdAt) ||
      a.createdAt - b.createdAt,
  );
  return [...fifo, ...slotHolders];
}

/** Free an occupied bay (station + booking bookkeeping). */
export async function releaseStation(
  ctx: MutationCtx,
  booking: BookingDoc,
  now: number,
) {
  if (booking.stationId) {
    const station = await ctx.db.get(booking.stationId);
    if (station && station.currentBookingId === booking._id) {
      await ctx.db.patch(station._id, {
        status: "available",
        currentBookingId: undefined,
      });
    }
  }
  await ctx.db.patch(booking._id, {
    releasedAt: now,
    updatedAt: now,
  });
}

/**
 * Re-number the day's queue 1..N after membership changes (a member left via
 * cancel / no-show / sweep expiry, a member was promoted out, an admin
 * reordered, etc.). Every entry's stored queuePosition is rewritten to its
 * walk-order index. This is the single source of truth for positions: the
 * admin panel displays the same computed order, so without this step a
 * departure leaves stale stored numbers behind (user saw "#2" in their
 * confirmation email while the admin panel showed "#1") and every later
 * reader — position computation, queue_update payloads, turn-soon — keeps
 * using the stale number.
 *
 * No emails here: the caller decides which members need to be told they
 * moved up (a queue_update per member can be spammy on batch changes).
 */
export async function renumberQueue(ctx: MutationCtx, dateKey: string): Promise<void> {
  const queue = await getQueue(ctx, dateKey);
  const now = Date.now();
  for (let i = 0; i < queue.length; i++) {
    const pos = i + 1;
    if (queue[i].queuePosition === pos) continue;
    await ctx.db.patch(queue[i]._id, { queuePosition: pos, updatedAt: now });
  }
}

/**
 * Promote the next queued booking (if any) into a free bay, notify them and
 * everyone behind them. Returns true if someone was promoted.
 */
export async function promoteNextInQueue(
  ctx: MutationCtx,
  dateKey: string,
  now = Date.now(),
): Promise<boolean> {
  const stations = await ctx.db.query("chargingStations").collect();
  const freeBay = stations
    .filter((s) => s.status === "available")
    .sort((a, b) => a.orderIndex - b.orderIndex)[0];
  if (!freeBay) return false;

  const queue = await getQueue(ctx, dateKey);
  const next = queue[0];
  if (!next) return false;

  const settings = await ensureSettings(ctx);
  const sessionMs = settings.slotDurationMinutes * 60_000;
  const startTs = next.slotStartTime ?? now;
  const endTs = Math.max(next.slotEndTime ?? now, now + sessionMs);

  await ctx.db.patch(next._id, {
    stationId: freeBay._id,
    status: "confirmed", // until driver confirms "I've started charging"
    isQueued: false,
    queuePosition: undefined,
    slotStartTime: startTs,
    slotEndTime: endTs,
    turnAt: now,
    notifiedTurn: true,
    updatedAt: now,
  });
  await ctx.db.patch(freeBay._id, {
    status: "occupied",
    currentBookingId: next._id,
  });

  await notifyUser(ctx, {
    userId: next.userId,
    bookingId: next._id,
    type: "your_turn",
    title: "It's your turn to charge!",
    message: `A charging gun is ready at ${gunLabel(freeBay)}. Move your EV, plug in, then confirm "I've started charging" in ECQM.`,
    payload: {
      station: gunLabel(freeBay),
      location: freeBay.location ?? "",
      chargeMinutes: settings.slotDurationMinutes,
    },
  });

  // Update remaining queue positions and notify each user of their new spot.
  const remaining = queue.slice(1);
  for (let i = 0; i < remaining.length; i++) {
    const b = remaining[i];
    await ctx.db.patch(b._id, { queuePosition: i + 1, updatedAt: now });
    await notifyUser(ctx, {
      userId: b.userId,
      bookingId: b._id,
      type: "queue_update",
      title: "Queue update",
      message: `Your queue position is now #${i + 1} for ${dateKey}.`,
      payload: { when: dateKey, queuePosition: String(i + 1) },
    });
  }
  return true;
}

export function validateBookingDate(dateKey: string): string {
  if (!isValidDateKey(dateKey)) {
    throw new Error("Date must be in YYYY-MM-DD format.");
  }
  const today = todayKey();
  if (dateKey < today) {
    throw new Error("You can't book a slot in the past.");
  }
  if (!isWeekday(dateKey)) {
    throw new Error(
      "The station is closed on weekends — bookings are Monday to Friday.",
    );
  }
  const maxDate = dateKeyFromTs(Date.now() + MAX_ADVANCE_DAYS * 86_400_000);
  if (dateKey > maxDate) {
    throw new Error(
      `You can only book up to ${MAX_ADVANCE_DAYS} days in advance.`,
    );
  }
  return dateKey;
}

export function validateSlotWindow(
  settings: {
    openingTime: string;
    closingTime: string;
    slotDurationMinutes: number;
  },
  dateKey: string,
  startTs: number,
): { startTs: number; endTs: number } {
  const duration = settings.slotDurationMinutes * 60_000;
  const open = combineTs(dateKey, settings.openingTime);
  const close = combineTs(dateKey, settings.closingTime);
  if (startTs < open || startTs + duration > close) {
    throw new Error(
      `Slot must fall within business hours (${settings.openingTime}–${settings.closingTime}).`,
    );
  }
  if (startTs % duration !== 0) {
    throw new Error("Slot start must align with the configured slot grid.");
  }
  return { startTs, endTs: startTs + duration };
}

/**
 * Shared driver-facing booking path: creates a user's booking for a date,
 * either as a direct slot (a specific gun is claimed) or as a FIFO queue
 * entry when every window/bay is taken. Used by appBookings.bookSlot,
 * .joinQueue and .bookAtStation.
 *
 * `desiredStationId` lets the driver choose the exact charging gun: the bay
 * is used as-is when it is usable and not already claimed for that day, and
 * the mutation throws otherwise (the picker only offers bookable guns, so
 * this only fires on a race) — a booking never lands on a different gun
 * than the one the driver picked.
 */
export async function createBooking(
  ctx: MutationCtx,
  args: {
    userId: Id<"users">;
    dateKey: string;
    slotStart?: number;
    desiredStationId?: Id<"chargingStations">;
  },
): Promise<{
  bookingId: Id<"bookings">;
  isQueued: boolean;
  queuePosition: number | null;
}> {
  const { userId, dateKey, slotStart, desiredStationId } = args;
  validateBookingDate(dateKey);

  const settings = await ensureSettings(ctx);
  const now = Date.now();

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

  if (slotStart !== undefined) {
    // Direct slot booking path.
    const window = validateSlotWindow(settings, dateKey, slotStart);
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
    // A bay is only free if NO live booking still claims it (see the matching
    // block in bookings.ts create: window overlap alone lets a single bay be
    // handed to multiple drivers once sessions extend past their stored
    // windows — those ghost bookings never enter the queue).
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
      // Every place in the window is taken — the driver holds a general spot;
      // queue promotion assigns the bay later (chosen gun is not reserved).
      isQueued = true;
      status = "confirmed";
    } else if (desiredStationId) {
      // The driver picked a specific gun: book exactly that gun, never a
      // different one.
      const desired = stations.find((s) => s._id === desiredStationId);
      if (!desired) {
        throw new Error("That charging gun doesn't exist.");
      }
      if (desired.status === "maintenance") {
        throw new Error(
          "That charging gun is under maintenance — pick another gun.",
        );
      }
      if (busyBayIds.has(desired._id) || desired.status === "occupied") {
        throw new Error(
          `${gunLabel(desired)} was just taken — pick another free gun.`,
        );
      }
      assignedStation = desired._id;
    } else {
      // Auto-assign the first usable bay not already claimed today.
      const freeBay = stations
        .filter((s) => s.status !== "maintenance" && !busyBayIds.has(s._id))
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
}
