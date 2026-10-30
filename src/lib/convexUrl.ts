// ============================================================
//  SINGLE SOURCE OF TRUTH FOR THE CONVEX DEPLOYMENT
// ============================================================
// The front end must NEVER depend on a .env / VITE_CONVEX_URL value that the
// platform bakes into the bundle for us. A stale bake is exactly what caused the
// Oct 2026 outage: every backend fix landed on the right deployment, but every
// browser still pointed at the old one and users saw a masked "Server Error".
//
// Everything in this app (all Convex clients, the drift guard, the ping) reads
// CONVEX_URL here. Each environment is one pinned string, never an env read.
//
//   · Production builds (build / preview) -> PROD_CONVEX_URL
//     The deployment the published site is served from.
//   · Local `bun dev` (vite dev server)   -> LOCAL_DEV_CONVEX_URL
//     The deployment `npx convex dev` pushes functions and env vars to.
//
// Keeping these apart is what makes localhost honest: before this split, the dev
// server talked to the production deployment, so every local backend change
// (functions and env vars alike) was uploaded to a deployment no browser ever
// read. Sign-in kept failing with the old deployment's error text no matter how
// many times the functions were re-pushed. Change a deployment by editing the
// one string below, then rebuild.
// ============================================================

/** Served by the deployed site (production / preview builds). */
const PROD_CONVEX_URL = "https://honorable-poodle-984.convex.cloud";

/** Receives `npx convex dev` pushes. Must match CONVEX_DEPLOYMENT in .env.local. */
const LOCAL_DEV_CONVEX_URL = "https://patient-fennec-747.convex.cloud";

export const CONVEX_URL = import.meta.env.DEV
  ? LOCAL_DEV_CONVEX_URL
  : PROD_CONVEX_URL;

// Internal: keep the build-time arrival error in one place so it can never
// silently fire with half the message missing ever again.
