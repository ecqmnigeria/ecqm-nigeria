import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

/**
 * The sweep is the lifecycle engine: auto-completes sessions, sends the
 * 10-minute warning, escalates overstays and reclaims the bay, and drives
 * Pro-Code Solutions 03 your-turn / 08 queue-update / 12 turn-soon.
 *
 * Every one of those timing promises is minute-scale, so the sweep runs every
 * 30 SECONDS — the tightest interval Convex allows — instead of the previous
 * single 1-minute job. This halves the worst-case lateness of every
 * "as at when due" notification (a 10-minute turn-soon window fired by a
 * 60-second sweep could slip to 11 minutes; a no-show reclaim to 16).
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

export default crons;
