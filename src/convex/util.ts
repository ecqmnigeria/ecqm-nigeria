/** Default charge session length per driver. */
export const CHARGE_SESSION_MINUTES = 45;
/** Grace period after "fully charged" before escalation. */
export const GRACE_PERIOD_MINUTES = 10;
/** Heads-up before session end. */
export const READY_WARNING_MINUTES = 10;
/** Reminder window before a slot starts. */
export const REMINDER_WINDOW_MINUTES = 15;
export const DAY_MS = 86_400_000;
/** How far in the future a slot can be booked. */
export const MAX_ADVANCE_DAYS = 14;

export const DEFAULT_SETTINGS = {
  openingTime: "08:00",
  closingTime: "16:00",
  slotDurationMinutes: CHARGE_SESSION_MINUTES,
  maxQueueSize: 10,
  maxBookingDurationMinutes: CHARGE_SESSION_MINUTES,
  emailNotifications: true,
  pushNotifications: true,
} as const;

export type BusinessSettingsDefaults = typeof DEFAULT_SETTINGS;

/** "YYYY-MM-DD" for a timestamp (UTC). */
export function dateKeyFromTs(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

export function todayKey(now = Date.now()): string {
  return dateKeyFromTs(now);
}

export function isValidDateKey(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

/**
 * The station operates Monday–Friday only (MTN ECQM). Saturday/Sunday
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

/** Combine a "YYYY-MM-DD" date and "HH:MM" time into an epoch-ms timestamp (UTC). */
export function combineTs(dateKey: string, hm: string): number {
  return new Date(`${dateKey}T${hm}:00Z`).getTime();
}

/** "HH:MM" (24h) for a timestamp (UTC) — feeds combineTs round-trips. */
export function hmFromTs(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** "H:MM AM/PM" for a timestamp (UTC), e.g. "8:05 PM". */
export function fmtTime(ts: number): string {
  const d = new Date(ts);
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

/** Human date for a "YYYY-MM-DD" key, e.g. "Mon, Jan 15". */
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
  const duration = Math.max(5, slotDurationMinutes) * 60_000;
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
