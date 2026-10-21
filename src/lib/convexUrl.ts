// ============================================================
//  SINGLE SOURCE OF TRUTH FOR THE CONVEX DEPLOYMENT
// ============================================================
// The front end must NEVER depend on a .env / VITE_CONVEX_URL value that the
// platform bakes into the bundle for us. A stale bake is exactly what caused the
// Oct 2026 outage: every backend fix landed on the right deployment, but every
// browser still pointed at the old one and users saw a masked "Server Error".
//
// Everything in this app (all Convex clients, the drift guard, the ping) reads
// CONVEX_URL here. If you ever need to point the app at a different Convex
// deployment, change ONLY this one string and rebuild. The deployment is not
// required to be registered in the platform's Keys tab for this to work.
// ============================================================
export const CONVEX_URL = "https://honorable-poodle-984.convex.cloud";

// Internal: keep the build-time arrival error in one place so it can never
// silently fire with half the message missing ever again.
