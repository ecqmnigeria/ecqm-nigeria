// ============================================================
//  One-time session reset when the Convex deployment changes
// ============================================================
// @convex-dev/auth keeps its session tokens in localStorage under fixed keys
// that do NOT include the deployment URL. After the front end moves to a new
// deployment, every browser keeps a JWT signed by the old one. The new
// deployment cannot verify it, so the first query it makes (`users:currentUser`)
// fails with a masked "Server Error" and the app shows the runtime error screen.
//
// We cannot repair those tokens, so we drop them once per deployment. The user
// signs in again on the new deployment, which is what has to happen anyway.
// ============================================================

const TOKEN_KEYS = [
  "__convexAuthJWT",
  "__convexAuthRefreshToken",
  "__convexAuthOAuthVerifier",
  "__convexAuthServerStateFetchTime",
];

const DEPLOYMENT_MARKER = "__convexAuthDeployment";

/** Drop auth tokens left over from another deployment. Safe to call on boot. */
export function resetStaleSession(convexUrl: string): void {
  try {
    const storage = window.localStorage;
    if (storage.getItem(DEPLOYMENT_MARKER) === convexUrl) return;
    for (const key of TOKEN_KEYS) storage.removeItem(key);
    storage.setItem(DEPLOYMENT_MARKER, convexUrl);
  } catch {
    // Storage can be blocked (private mode, strict settings). Nothing to do:
    // the auth client then has no stored session of its own.
  }
}
