// Single source of truth for the Convex deployment the frontend talks to.
//
// The build pinned VITE_CONVEX_URL to the stale `friendly-ermine-41`
// deployment: it stopped receiving code pushes (its CLI credentials were
// invalidated) and its auth send path throws the masked
// "[Request ID: …] Server Error" users have been seeing for a week.
// All current fixes are deployed and verified on `honorable-poodle-984`
// (American spelling — `honourable-poodle-984` returns DNS 404), and the
// env/.env value is not editable from the workspace, so the site is
// re-pointed here in code. If you ever change VITE_CONVEX_URL in the Keys
// UI, keep this constant in sync — it wins at build time.
export const CONVEX_URL = "https://honorable-poodle-984.convex.cloud";
