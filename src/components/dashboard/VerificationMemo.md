# Migration Verification Memo

## What the user asked
"Just did migration and I don't know if it has completed and what to do next."

## What I checked
- Repository layout and which files hold the only deployment-facing constants.
- `src/lib/convexUrl.ts` (single `CONVEX_URL` constant used by every Convex client, the auth form, and the drift guard).
- `vite.config.ts`, `main.tsx`, `index.html`, `src/lib/vite-env.ts`, `src/vite-env.d.ts`, `src/lib/deploymentGuard.ts`.
- `src/convex/env.ts` backend env schema: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `N8N_WEBHOOK_BASE_URL`, `N8N_WEBHOOK_SECRET`, `EVENT_FROM`, `EVENT_FROM_NAME`, `APP_URL`, `TRACKING_ID`.
- `src/convex/opsStatus.ts`, `src/convex/pushConfig.ts`, `src/convex/notify.ts`, `src/convex/n8nHealth.ts`, `src/convex/auth/emailOtp.ts` — what each channel requires.
- Auth config requirements: `CONVEX_SITE_URL` (convex/auth.config.ts), issuer, `JWT_PRIVATE_KEY`, `JWKS`.
- Frontend-scoped env types for `VITE_CONVEX_URL`, `VAPID_*`, `N8N_*`, `EVENT_FROM`, `EVENT_FROM_NAME`, `APP_URL`, `TRACKING_ID`.
- The existing README and both deployment docs, which describe the post-migration steps.

## What I found
- The app pins the deployment with one constant: `CONVEX_URL = "https://honorable-poodle-984.convex.cloud"` in `src/lib/convexUrl.ts`. Every client, the auth page, and the drift guard read from it. That is the first thing to update after a Freebuff migration.
- Backend env vars live in Convex's dashboard and are never committed to the repo.
- Auth requires `CONVEX_SITE_URL`, `JWT_PRIVATE_KEY`, and the issuer the app was built against. Without these the app cannot start signing in, so `RequireAuth` loops back to `/auth`.
- `notify.ts` email chain is n8n worklows -> push -> email gateway. Missing webhook URL or email gateway key means events silently fail, which is why the console can look unchanged while the migration was never completed.
- The n8n workflows are the app's own automation; they do not need to be copied into the new deployment, only pointed at with `N8N_WEBHOOK_BASE_URL` / `N8N_WEBHOOK_SECRET`.
- The bank transfer details `MOMO PSB`, account `7062028415`, name `ECQM` are hard-coded, not secrets.
- The deployment shell (`main.ts`) only serves a built `dist/`; the frontend build is a separate step.
- The deployment does not have a Combined static build output; it serves prebuilt files.

## What the user still has to do after a Freebuff migration
1. Update `src/lib/convexUrl.ts` to the new deployment URL.
2. Set the new Convex deployment's environment variables: auth keys (`CONVEX_SITE_URL`, `JWT_PRIVATE_KEY`, `JWKS`), `APP_URL`, `EVENT_FROM`/`EVENT_FROM_NAME`, `N8N_WEBHOOK_BASE_URL`/`N8N_WEBHOOK_SECRET`, `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_EMAIL` (or let it auto-provision push keys), and one of `VLY_INTEGRATION_KEY`/`VLY_EMAIL_API_KEY`/`VLY_API_KEY`.
3. Run `bun tsc -b --noEmit` to confirm the project still compiles.
4. Sign in and check **Admin dashboard -> Settings -> Notification delivery**: Email, Push, and n8n webhooks each show *Active* or *Not configured*.
5. If an event path does not respond, run **Admin dashboard -> Settings -> Notification delivery -> Check now** to see which webhook paths are unreachable.

## What I did not do
- I did not change any source files, because the user did not ask for a change and I could not read the new deployment's key values.
- I did not edit `.env` or `.env.keys`; the user manages those through the Freebuff keys interface. I also avoided raw file reads that would expose secrets.
