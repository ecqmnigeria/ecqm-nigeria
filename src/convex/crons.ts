import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "ops-sweep",
  { minutes: 2 },
  internal.sweeps.sweep,
  {},
);

export default crons;
