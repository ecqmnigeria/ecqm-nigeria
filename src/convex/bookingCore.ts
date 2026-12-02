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
  slotGridMinutes,
} from "./util";
import { ensureSettings, getSettingsOrDefault } from "./helpers";

export type BookingDoc = Doc<"bookings">;
export type StationDoc = Doc<"chargingStations">;

/** Count bays that can accept EVs (open for bookings and not in maintenance). */
export function usableStationCount(stations: StationDoc[]): number {
  return stations.filter((s) => isOpenForBookings(s)).length;
}

/**
 * Whether a charging gun can take NEW bookings right now. Three layers:
 *  - logic status (occupied guns still bookable — the driver queues behind),
 *  - maintenance is never bookable,
 *  - the admin's daily "available" marking must be on: before each business
 *    day the operator physically verifies the guns and marks them available;
 *    the sweep clears the marking at close of business, so overnight the
 *    fleet is unbookable by default until re-marked.
 */
export function isOpenForBookings(s: {
  status: string;
  adminOpen?: boolean;
}): boolean {
  return s.status !== "maintenance" && s.adminOpen === true;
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
  // The station only operates Monday–Friday (Pro-Code Solutions schedule).
  if (!isWeekday(dateKey)) return [];
  const settings = await getSettingsOrDefault(ctx);
  const stations = await ctx.db.query("chargingStations").collect();
  // Capacity counts only guns the admin has marked available for today.
  const capacity = usableStationCount(stations);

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
    // No open guns at all (operator hasn't marked any available, or they're
    // all in maintenance) — the window is not bookable, not "0/0 free".
    else if (capacity === 0) status = "maintenance";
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
      | "welcome"
      | "wallet_funded"
      | "payment_update";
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

/**
 * Global queue for a date, in position order — the waitlist behind
 * auto-assignment ("any free gun"). Drivers who queued for a SPECIFIC gun
 * belong to that gun's independent list and are excluded here; see
 * getGunQueue.
 */
export async function getQueue(
  ctx: QueryCtx | MutationCtx,
  dateKey: string,
): Promise<BookingDoc[]> {
  const rows = await ctx.db
    .query("bookings")
    .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
    .collect();
  return rows
    .filter((b) => b.isQueued && b.status === "confirmed" && b.stationId === undefined)
    .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));
}

/**
 * A specific gun's independent waiting list (drivers who booked this exact
 * gun while it had live claims for the day). Order is FIFO within the gun —
 * positions never mix with the global queue or with other guns.
 */
export async function getGunQueue(
  ctx: QueryCtx | MutationCtx,
  dateKey: string,
  stationId: Id<"chargingStations">,
): Promise<BookingDoc[]> {
  const rows = await ctx.db
    .query("bookings")
    .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
    .collect();
  return rows
    .filter((b) => b.isQueued && b.status === "confirmed" && b.stationId === stationId)
    .sort(
      (a, b) =>
        (a.queuePosition ?? Number.MAX_SAFE_INTEGER) -
        (b.queuePosition ?? Number.MAX_SAFE_INTEGER) ||
        a.createdAt - b.createdAt,
    );
}

/** Every gun waitlist for a date, keyed by station id. */
async function allGunQueues(
  ctx: QueryCtx | MutationCtx,
  dateKey: string,
): Promise<Map<Id<"chargingStations">, BookingDoc[]>> {
  const rows = (
    await ctx.db
      .query("bookings")
      .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
      .collect()
  ).filter((b) => b.isQueued && b.status === "confirmed" && b.stationId !== undefined);
  const map = new Map<Id<"chargingStations">, BookingDoc[]>();
  for (const b of rows) {
    const sid = b.stationId!;
    if (!map.has(sid)) map.set(sid, []);
    map.get(sid)!.push(b);
  }
  for (const list of map.values()) {
    list.sort(
      (a, b) =>
        (a.queuePosition ?? Number.MAX_SAFE_INTEGER) -
        (b.queuePosition ?? Number.MAX_SAFE_INTEGER) ||
        a.createdAt - b.createdAt,
    );
  }
  return map;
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

/**
 * Free an occupied bay (station + booking bookkeeping), then hand it to the
 * head of that bay's own waitlist if one exists. Returns true when a
 * gun-queued driver was promoted into the freed bay.
 */
export async function releaseStation(
  ctx: MutationCtx,
  booking: BookingDoc,
  now: number,
): Promise<boolean> {
  let promoted = false;
  if (booking.stationId) {
    const station = await ctx.db.get(booking.stationId);
    if (station && station.currentBookingId === booking._id) {
      await ctx.db.patch(station._id, {
        status: "available",
        currentBookingId: undefined,
      });
      promoted = await promoteNextAtStation(
        ctx,
        station._id,
        booking.bookingDate,
        now,
      );
    }
  }
  await ctx.db.patch(booking._id, {
    releasedAt: now,
    updatedAt: now,
  });
  return promoted;
}

/**
 * Re-number every waitlist for a date after membership changes (a member
 * left via cancel / no-show / sweep expiry, a member was promoted out, an
 * admin reordered, etc.). The global list and each gun's list are compacted
 * independently: entries rewrite queuePosition to their walk-order index
 * WITHIN their own queue, so a gun's line and the global line never share a
 * number sequence.
 *
 * No emails here: the caller decides which members need to be told they
 * moved up (a queue_update per member can be spammy on batch changes).
 */
export async function renumberQueue(ctx: MutationCtx, dateKey: string): Promise<void> {
  const rows = (
    await ctx.db
      .query("bookings")
      .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
      .collect()
  ).filter((b) => b.isQueued && b.status === "confirmed");
  const now = Date.now();
  // Group by session (stationId undefined = global pool, each gun id = that
  // gun's list) and compact each group 1..N in isolation.
  const groups = new Map<string, BookingDoc[]>();
  for (const b of rows) {
    const key = b.stationId ?? "global";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(b);
  }
  for (const list of groups.values()) {
    list.sort(
      (a, b) =>
        (a.queuePosition ?? Number.MAX_SAFE_INTEGER) -
        (b.queuePosition ?? Number.MAX_SAFE_INTEGER) ||
        a.createdAt - b.createdAt,
    );
    for (let i = 0; i < list.length; i++) {
      const pos = i + 1;
      if (list[i].queuePosition === pos) continue;
      await ctx.db.patch(list[i]._id, { queuePosition: pos, updatedAt: now });
    }
  }
}

/**
 * Promote the head of a specific gun's waitlist into that gun. That bay
 * serves ITS OWN queue first — a driver who booked this exact gun gets it
 * the moment it frees (session end / cancel / admin clear); only when the
 * gun's list is empty does the freed bay fall through to the global queue
 * (handled by the callers' existing promoteNextInQueue calls).
 * Returns true if a driver was promoted.
 */
export async function promoteNextAtStation(
  ctx: MutationCtx,
  stationId: Id<"chargingStations">,
  dateKey: string,
  now = Date.now(),
): Promise<boolean> {
  const bay = await ctx.db.get(stationId);
  // A gun the operator has closed (or put in maintenance) takes no new
  // drivers, even when the bay is physically free.
  if (!bay || !isOpenForBookings(bay)) return false;

  const queue = await getGunQueue(ctx, dateKey, stationId);
  const next = queue[0];
  if (!next) return false;

  const settings = await ensureSettings(ctx);
  const sessionMs = slotGridMinutes(settings.slotDurationMinutes) * 60_000;
  const startTs = next.slotStartTime ?? now;
  const endTs = Math.max(next.slotEndTime ?? now, now + sessionMs);

  await ctx.db.patch(next._id, {
    stationId,
    status: "confirmed", // until driver confirms "I've started charging"
    isQueued: false,
    queuePosition: undefined,
    slotStartTime: startTs,
    slotEndTime: endTs,
    turnAt: now,
    notifiedTurn: true,
    updatedAt: now,
  });
  if (bay.status === "available") {
    await ctx.db.patch(bay._id, {
      status: "occupied",
      currentBookingId: next._id,
    });
  }

  await notifyUser(ctx, {
    userId: next.userId,
    bookingId: next._id,
    type: "your_turn",
    title: "It's your turn to charge!",
    message: `The charging gun you booked — ${gunLabel(bay)} — is now free. Move your EV, plug in, then confirm "I've started charging" in the app.`,
    payload: {
      station: gunLabel(bay),
      location: bay.location ?? "",
      chargeMinutes: slotGridMinutes(settings.slotDurationMinutes),
    },
  });

  // Remaining drivers on this gun's list walk up one place — tell each.
  const remaining = queue.slice(1);
  for (let i = 0; i < remaining.length; i++) {
    const b = remaining[i];
    await ctx.db.patch(b._id, { queuePosition: i + 1, updatedAt: now });
    await notifyUser(ctx, {
      userId: b.userId,
      bookingId: b._id,
      type: "queue_update",
      title: "Queue update",
      message: `Your queue position for ${gunLabel(bay)} is now #${i + 1} for ${dateKey}.`,
      payload: {
        when: dateKey,
        queuePosition: String(i + 1),
        station: gunLabel(bay),
        location: bay.location ?? "",
      },
    });
  }
  return true;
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
    .filter((s) => s.status === "available" && isOpenForBookings(s))
    .sort((a, b) => a.orderIndex - b.orderIndex)[0];
  if (!freeBay) return false;

  const queue = await getQueue(ctx, dateKey);
  const next = queue[0];
  if (!next) return false;

  const settings = await ensureSettings(ctx);
  const sessionMs = slotGridMinutes(settings.slotDurationMinutes) * 60_000;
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
    message: `A charging gun is ready at ${gunLabel(freeBay)}. Move your EV, plug in, then confirm "I've started charging" in the app.`,
    payload: {
      station: gunLabel(freeBay),
      location: freeBay.location ?? "",
      chargeMinutes: slotGridMinutes(settings.slotDurationMinutes),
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

/**
 * Human strings for notification payloads that must NEVER render blank or as
 * an em-dash in the branded emails: every caller passes a station it already
 * holds, or falls back to sensible copy.
 */
export function gunText(station: { name: string; gun?: string } | null): string {
  return station ? gunLabel(station) : "an open charging gun";
}
export function locationText(
  station: { location?: string } | null | undefined,
): string {
  return station?.location ?? "the station premises";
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
  // The same length generateSlots lays the day out with, so every window the
  // picker offers is a window this validation accepts.
  const duration = slotGridMinutes(settings.slotDurationMinutes) * 60_000;
  const open = combineTs(dateKey, settings.openingTime);
  const close = combineTs(dateKey, settings.closingTime);
  if (startTs < open || startTs + duration > close) {
    throw new Error(
      `Slot must fall within business hours (${settings.openingTime}–${settings.closingTime}).`,
    );
  }
  // Slots are laid out from opening time (see generateSlots), so alignment is
  // measured from there — not from the Unix epoch, which only coincides when
  // the configured length happens to divide the day's UTC offset evenly.
  if ((startTs - open) % duration !== 0) {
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
      "No charging guns are open for booking right now (all marked unavailable or under maintenance).",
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
  // A gun-queued booking carries its chosen gun so it lines up on that gun's
  // own waitlist (global-queue entries keep no station).
  let queuedStation: Id<"chargingStations"> | undefined;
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
    }      const dayBookings = await ctx.db
      .query("bookings")
      .withIndex("by_date", (q) => q.eq("bookingDate", dateKey))
      .collect();

    if (desiredStationId) {
      // The driver picked a specific gun: the booking always lands on that
      // gun — free guns book directly; a gun with ANY live claim today (even
      // for a different time slot) puts the driver at the back of that gun's
      // own independent waitlist, promoted FIFO when the gun frees. This path
      // is gun-local and bypasses the fleet-wide window capacity check.
      const desired = stations.find((s) => s._id === desiredStationId);
      if (!desired) {
        throw new Error("That charging gun doesn't exist.");
      }
      if (desired.status === "maintenance") {
        throw new Error(
          "That charging gun is under maintenance — pick another gun.",
        );
      }
      if (!isOpenForBookings(desired)) {
        throw new Error(
          "That charging gun is marked unavailable by the operator right now — pick another gun or wait for it to open.",
        );
      }
      const dayClaims = dayBookings.filter(
        (b) =>
          b.stationId === desired._id &&
          b.releasedAt === undefined &&
          ["pending", "confirmed", "charging", "completed"].includes(b.status),
      );
      if (dayClaims.length === 0) {
        assignedStation = desired._id;
      } else {
        // Cap applies PER GUN: each gun's waitlist is capped independently
        // by the same maxQueueSize setting.
        const gunQueue = await getGunQueue(ctx, dateKey, desired._id);
        if (gunQueue.length >= settings.maxQueueSize) {
          throw new Error(
            `The waitlist for ${gunLabel(desired)} is full for this day (${settings.maxQueueSize} max). Pick another gun or another day.`,
          );
        }
        isQueued = true;
        status = "confirmed";
        queuePosition = gunQueue.length + 1;
        queuedStation = desired._id;
      }
    } else {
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
        // queue promotion assigns the bay later.
        isQueued = true;
        status = "confirmed";
      } else {
        // Auto-assign the first usable bay not already claimed today. Only
        // guns the admin marked available take auto-assignments.
        const freeBay = stations
          .filter(
            (s) =>
              isOpenForBookings(s) &&
              !busyBayIds.has(s._id),
          )
          .sort((a, b) => a.orderIndex - b.orderIndex)[0];
        assignedStation = freeBay?._id;
        if (!assignedStation) {
          isQueued = true;
        }
      }
    }
  } else {
    // Join-queue path.
    isQueued = true;
  }

  if (isQueued && !queuedStation) {
    // Global queue cap + position. Gun-queued bookings set their own
    // position inside their gun's list above (capped per gun there).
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
    stationId: isQueued ? queuedStation : assignedStation,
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
  const queuedGunDoc = queuedStation
    ? stations.find((s) => s._id === queuedStation)
    : undefined;
  await notifyUser(ctx, {
    userId,
    bookingId,
    type: "booking_confirmed",
    title: queuedGunDoc ? "Hold a place at your gun" : isQueued ? "Added to queue" : "Booking confirmed",
    message: queuedGunDoc
      ? `${gunLabel(queuedGunDoc)} has sessions booked already — you're #${queuePosition} in its queue for ${dateKey}. We'll notify you the moment the gun frees up.`
      : isQueued
        ? `You're #${queuePosition} in the queue for ${dateKey}. We'll notify you when it's your turn.`
        : `Your charging slot on ${startLabel} is confirmed.`,
    payload: queuedGunDoc
      ? {
          when: dateKey,
          chargeMinutes: String(slotGridMinutes(settings.slotDurationMinutes)),
          station: gunLabel(queuedGunDoc),
          location: queuedGunDoc.location ?? "the station premises",
          queuePosition: String(queuePosition ?? 1),
        }
      : isQueued
        ? {
            queuePosition: String(queuePosition ?? 1),
            when: dateKey,
            chargeMinutes: String(slotGridMinutes(settings.slotDurationMinutes)),
          }
        : {
            when: dateKey,
            chargeMinutes: String(slotGridMinutes(settings.slotDurationMinutes)),
            station: stationDoc ? gunLabel(stationDoc) : "the charging gun",
            location: locationText(stationDoc),
          },
  });

  return { bookingId, isQueued, queuePosition: queuePosition ?? null };
}
