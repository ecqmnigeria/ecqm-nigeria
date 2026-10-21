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
