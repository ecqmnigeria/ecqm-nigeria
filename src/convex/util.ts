/** Default charge session length per driver. */
export const CHARGE_SESSION_MINUTES = 45;
/** Grace period after "fully charged" before escalation. */
export const GRACE_PERIOD_MINUTES = 10;

/** Hard ceiling on a driver-chosen session length ("max 1 hour"). */
export const MAX_DRIVER_SESSION_MINUTES = 60;

/** Shortest charge a driver may pick — a shorter gun hold isn't worth a bay. */
export const MIN_DRIVER_SESSION_MINUTES = 20;

/** Grid the driver's session-length chips step on (20, 25, … 60 minutes). */
export const SESSION_STEP_MINUTES = 5;

/** Every length a driver may pick, in ascending order. */
export function sessionLengths(): number[] {
  const lengths: number[] = [];
  for (
    let m = MIN_DRIVER_SESSION_MINUTES;
    m <= MAX_DRIVER_SESSION_MINUTES;
    m += SESSION_STEP_MINUTES
  ) {
    lengths.push(m);
  }
  return lengths;
}

/**
 * After a session's end time, this short window still lets the driver mark the
 * EV as moved themselves. Past it, the gun is in overtime and only a move code
 * issued by the operator at the station can clear it.
 */
export const MOVE_CODE_AFTER_MINUTES = 1;

/** How long a trashed (deleted) user stays restorable before auto-purge. */
export const USER_TRASH_RETENTION_DAYS = 30;

/** Minutes a promoted driver has to confirm "I've started charging" before
 *  the bay is reclaimed and their booking is marked a no-show. */
export const NO_SHOW_GRACE_MINUTES = 15;
/** Heads-up before session end. */
export const READY_WARNING_MINUTES = 10;
/**
 * How long before a queued driver's projected turn we remind them
 * (Pro-Code Solutions · "10 minutes to your turn" queue reminder).
 */
export const TURN_SOON_MINUTES = 10;
/** Reminder window before a slot starts. */
export const REMINDER_WINDOW_MINUTES = 15;
export const DAY_MS = 86_400_000;
/** How far in the future a slot can be booked. */
export const MAX_ADVANCE_DAYS = 14;

/**
 * Station timezone. The physical charging station is in Lagos, so every
 * user-facing time (slot labels, opening/closing hours, "today") is computed
 * in Africa/Lagos (WAT, UTC+1 year-round — no DST, so WAT_MS is constant).
 * Storage stays in UTC epoch ms; conversion happens only at the edges.
 */
export const STATION_TIME_ZONE = "Africa/Lagos";
const WAT_MS = 3_600_000;

export const DEFAULT_SETTINGS = {
  openingTime: "08:00",
  closingTime: "16:00",
  slotDurationMinutes: CHARGE_SESSION_MINUTES,
  maxQueueSize: 10,
  maxBookingDurationMinutes: CHARGE_SESSION_MINUTES,
  emailNotifications: true,
  pushNotifications: true,
  currency: "NGN",
  /** Price of one charge coin, in `currency`. */
  coinPrice: 50,
  /** Coins billed per delivered kWh (pay-as-you-go). */
  coinsPerKwh: 4,
  /** Charger power used to turn session time into delivered kWh. */
  chargerPowerKw: 7.4,
  /** Coins billed for every minute the EV blocks the gun past its deadline. */
  overtimeCoinsPerMinute: 2,
} as const;

export type BusinessSettingsDefaults = typeof DEFAULT_SETTINGS;

/** Concrete pricing numbers, with defaults for pre-wallet settings rows. */
export type Pricing = {
  currency: string;
  coinPrice: number;
  coinsPerKwh: number;
  chargerPowerKw: number;
  overtimeCoinsPerMinute: number;
};

/**
 * Pricing view of a settings row. Settings rows created before the wallet
 * existed have no pricing columns, so every read goes through here and gets
 * the documented defaults instead of `undefined`.
 */
export function pricingFrom(row: {
  currency?: string;
  coinPrice?: number;
  coinsPerKwh?: number;
  chargerPowerKw?: number;
  overtimeCoinsPerMinute?: number;
}): Pricing {
  return {
    currency: row.currency ?? DEFAULT_SETTINGS.currency,
    coinPrice:
      typeof row.coinPrice === "number" && row.coinPrice > 0
        ? row.coinPrice
        : DEFAULT_SETTINGS.coinPrice,
    coinsPerKwh:
      typeof row.coinsPerKwh === "number" && row.coinsPerKwh > 0
        ? row.coinsPerKwh
        : DEFAULT_SETTINGS.coinsPerKwh,
    chargerPowerKw:
      typeof row.chargerPowerKw === "number" && row.chargerPowerKw > 0
        ? row.chargerPowerKw
        : DEFAULT_SETTINGS.chargerPowerKw,
    overtimeCoinsPerMinute:
      typeof row.overtimeCoinsPerMinute === "number" &&
      row.overtimeCoinsPerMinute >= 0
        ? row.overtimeCoinsPerMinute
        : DEFAULT_SETTINGS.overtimeCoinsPerMinute,
  };
}

/** Coins an estimate for one full session, rounded up so a session is never free. */
export function estimateSessionCoins(
  pricing: Pricing,
  sessionMinutes: number,
): number {
  const kwh = pricing.chargerPowerKw * (Math.max(1, sessionMinutes) / 60);
  return Math.max(1, Math.ceil(kwh * pricing.coinsPerKwh));
}

/**
 * The driver-facing session length for a settings row: pulled onto the
 * 5-minute grid sessions run on, and clamped to
 * [MIN_DRIVER_SESSION_MINUTES, MAX_DRIVER_SESSION_MINUTES]. Rows written before
 * the current floor (or with an off-grid length) are repaired here, so no start
 * path can open a session below it.
 */
export function clampSessionMinutes(minutes: number): number {
  return Math.min(
    MAX_DRIVER_SESSION_MINUTES,
    Math.max(MIN_DRIVER_SESSION_MINUTES, Math.round(minutes / 5) * 5),
  );
}

/**
 * Length of one bookable slot window: the station's configured duration as-is
 * (an operator may legitimately run longer slots), but never below the driver
 * session floor. Slot generation and booking validation must both read this —
 * when they disagree, the picker offers starts the booking mutation rejects.
 */
export function slotGridMinutes(slotDurationMinutes: number): number {
  return Math.max(MIN_DRIVER_SESSION_MINUTES, slotDurationMinutes);
}

/** Two-decimal round for kWh figures. */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** "YYYY-MM-DD" for a timestamp, in station time (WAT). */
export function dateKeyFromTs(ts: number): string {
  return new Date(ts + WAT_MS).toISOString().slice(0, 10);
}

export function todayKey(now = Date.now()): string {
  return dateKeyFromTs(now);
}

export function isValidDateKey(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

/**
 * The station operates Monday–Friday only (Pro-Code Solutions schedule). Saturday/Sunday
 * date keys produce an empty slot grid and are rejected on booking.
 */
export function isWeekday(dateKey: string): boolean {
  const d = new Date(`${dateKey}T12:00:00Z`).getUTCDay();
  return d >= 1 && d <= 5;
}

/** "HH:MM" → minutes since midnight. */
export function hmToMinutes(hm: string): number {
  const [h, m] = hm.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

/**
 * Combine a "YYYY-MM-DD" date and "HH:MM" time into an epoch-ms timestamp.
 * "HH:MM" is interpreted in station time (WAT); the result is a UTC epoch.
 */
export function combineTs(dateKey: string, hm: string): number {
  return new Date(`${dateKey}T${hm}:00Z`).getTime() - WAT_MS;
}

/** "HH:MM" (24h) for a timestamp in station time — feeds combineTs round-trips. */
export function hmFromTs(ts: number): string {
  const d = new Date(ts + WAT_MS);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** "H:MM AM/PM" for a timestamp in station time (WAT), e.g. "8:05 PM". */
export function fmtTime(ts: number): string {
  const d = new Date(ts + WAT_MS);
  let h = d.getUTCHours();
  const m = String(d.getUTCMinutes()).padStart(2, "0");
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
}

/** "H:MM AM/PM" for a "HH:MM" 24-hour settings string (UTC). */
export function fmtHm12(hm: string): string {
  const [hStr, mStr] = hm.split(":");
  let h = Number(hStr);
  if (Number.isNaN(h)) return hm;
  const m = String(Number(mStr) || 0).padStart(2, "0");
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
}

/** Human date for a "YYYY-MM-DD" key, e.g. "Mon, Jan 15" (station time). */
export function fmtDateKey(dateKey: string): string {
  return new Date(`${dateKey}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export interface SlotWindow {
  startTs: number;
  endTs: number;
  label: string;
}

/** Generate bookable slot windows for a date from business settings. */
export function generateSlots(
  openingTime: string,
  closingTime: string,
  slotDurationMinutes: number,
  dateKey: string,
): SlotWindow[] {
  const slots: SlotWindow[] = [];
  const duration = slotGridMinutes(slotDurationMinutes) * 60_000;
  const open = combineTs(dateKey, openingTime);
  const close = combineTs(dateKey, closingTime);
  if (!Number.isFinite(open) || !Number.isFinite(close) || close <= open) {
    return slots;
  }
  for (let t = open; t + duration <= close; t += duration) {
    slots.push({ startTs: t, endTs: t + duration, label: fmtHm12(hmFromTs(t)) });
  }
  return slots;
}

export function overlaps(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/**
 * Full display name for a charging gun, e.g. "Riyom · Gun A". Stations hold
 * two guns (A/B); with 12 rows the plain station name is ambiguous, so every
 * user-facing mention of a gun uses this label.
 */
export function gunLabel(s: { name: string; gun?: string }): string {
  return s.gun ? `${s.name} · Gun ${s.gun}` : s.name;
}
