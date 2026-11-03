import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

/**
 * The sweep is the lifecycle engine: auto-completes sessions, sends the
 * 10-minute warning, escalates overstays and reclaims the bay, and drives
 * ECQM 03 your-turn / 08 queue-update / 12 turn-soon.
 *
 * Every one of those timing promises is minute-scale, so the sweep runs every
 * 5 minutes. It reads live bookings through the status index (a handful of
 * rows, not the table), and the jobs that only change slowly — trash purge,
 * retention — have been split out below so the frequent sweep stays cheap.
 *
 * Deliberately ONE interval: two overlapping intervals (30 s + 60 s) would
 * coincide every minute, and two concurrent sweep transactions could both
 * observe the same not-yet-stamped state and double-send. The sweep itself
 * is idempotent via per-booking flags (readyNotifiedAt, escalationSentAt,
 * turnSoonNotifiedAt, …), so a single frequent schedule is both the safest
 * and the simplest way to keep every event "as at when due".
 *
 * Liveness is externally observable: GET /api/ops/status (http.ts) reports
 * the seconds since this sweep last completed (opsHeartbeat), so "is the
 * system even running?" is answerable with one curl — on any deployment,
 * including the published site.
 */
crons.interval(
  "ops-sweep",
  { minutes: 5 },
  internal.sweeps.sweep,
  {},
);

/**
 * Trash purge, moved out of the 5-minute sweep. A trashed account only becomes
 * purgeable after 30 days, so checking once an hour is plenty and costs a
 * twelfth of the database reads it used to.
 */
crons.hourly(
  "purge-trashed-users",
  internal.maintenance.purgeTrashedUsers,
  {},
);

/**
 * Daily retention: notification history, settled payment attempts and reviewed
 * receipts (with their files). Keeps the deployment inside its storage and
 * database allowances without touching the accounting record. Runs at 04:10
 * WAT, well clear of the charging day.
 */
crons.daily(
  "prune-old-records",
  { hourUTC: 3, minuteUTC: 10 },
  internal.maintenance.pruneOldRecords,
  {},
);

export default crons;
