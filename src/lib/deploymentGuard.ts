// Recurrence guard for the "[Request ID: …] Server Error" auth outage (Oct 2026).
//
// HOW THAT OUTAGE HAPPENED: the production bundle silently baked a STALE Convex
// deployment URL out of the platform-managed .env, so every backend fix pushed
// from this workspace landed on a different deployment while users kept hitting
// the old, broken one. Nothing logged, nothing warned — for a week.
//
// This module makes that failure LOUD instead of silent:
//   1. DRIFT CHECK (build time + boot): if the bake-time VITE_CONVEX_URL differs
//      from the code constant in src/lib/convexUrl.ts, the mismatch is reported
//      on-screen AND in the console. The two must always agree — the code
//      constant wins, so if you change the deployment in the Keys tab, update
//      src/lib/convexUrl.ts in the same change.
//   2. LIVENESS PING (boot): fire-and-forget check that the deployment actually
//      answers (auth OIDC discovery, no auth needed). A dead/404 deployment is
//      console-flagged immediately instead of surfacing later as a masked
//      "Server Error" at sign-in.
//
// Ops: `GET https://<deployment>.convex.site/api/ops/status` answers the deeper
// questions (is the sweep running, is email configured) without any auth.

import { CONVEX_URL } from "./convexUrl";

const bakedUrl =
  ((import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_CONVEX_URL) ?? "";

export function deploymentDrift(): string | null {
  if (!bakedUrl) return null; // not pinned in .env → the code constant is the only source; nothing can drift
  try {
    if (new URL(bakedUrl).origin === new URL(CONVEX_URL).origin) return null;
  } catch {
    return `VITE_CONVEX_URL is invalid ("${bakedUrl}") but the app talks to ${CONVEX_URL}. Fix the Keys-tab value or src/lib/convexUrl.ts.`;
  }
  return `Build pinned ${bakedUrl} but the app talks to ${CONVEX_URL}. Sign-in will hit whatever the build baked — update the Keys-tab VITE_CONVEX_URL and src/lib/convexUrl.ts so both agree, then rebuild.`;
}

export const DRIFT_MESSAGE = deploymentDrift();
if (DRIFT_MESSAGE) {
  console.error("[ECQM deployment drift]", DRIFT_MESSAGE);
}

export async function pingDeployment(): Promise<void> {
  try {
    const res = await fetch(`${CONVEX_URL}/.well-known/openid-configuration`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    console.error(
      "[ECQM deployment unreachable]",
      CONVEX_URL,
      err instanceof Error ? err.message : err,
    );
  }
}
