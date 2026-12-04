import { useEffect, useState } from "react";

// Station timezone (Lagos, WAT = UTC+1, no DST). All user-facing dates and
// times — day picker "Today", slot labels, countdown targets — must match the
// UTC-based slot epochs the Convex backend computes, so formatters render in
// station time rather than the viewer's device clock.
const WAT_MS = 3_600_000;

export function dateKeyOffset(offsetDays: number): string {
  return new Date(Date.now() + WAT_MS + offsetDays * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

export function fmtDateKey(dateKey: string): string {
  return new Date(`${dateKey}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

const timeFmt = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "UTC",
});

/** "H:MM AM/PM" for an epoch ms, in station time (WAT). */
export function fmtTime(ts: number | null): string {
  if (ts === null) return "—";
  return timeFmt.format(new Date(ts + WAT_MS));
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

export function fmtCountdown(target: number, now: number): string {
  const diff = target - now;
  if (diff <= 0) return "now";
  // Round up, not down: a session that just started shows its full length
  // (45 min, not 44) and the last partial minute reads "1 min" instead of
  // "0 min" — a countdown only reaches zero when the session is actually over.
  const mins = Math.ceil(diff / 60_000);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

/** Ticking clock so relative UI stays fresh without Convex re-subscribes. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
