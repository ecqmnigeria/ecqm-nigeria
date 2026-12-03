# Pro-Code Solutions EV Charging — Deployment & Testing Guide

Three parts: **(1)** hosting on a custom domain, **(2)** self-hosting with no
Freebuff infrastructure, **(3)** functional test plan (requirements +
acceptance criteria).

---

## Part 1 — Hosting on your own domain (keeping Freebuff/Convex cloud backend)

The app built here is a **static Vite bundle + a Convex cloud deployment**.
The backend stays where it is; you only relocate the frontend files to your
domain.

### Requirements checklist

| # | Requirement | Detail |
|---|-------------|--------|
| 1 | Build the static bundle | `bun run build` → `dist/`. Set `VITE_CONVEX_URL` to your Convex deployment URL (`https://<deployment>.convex.cloud`) at **build time** — Vite bakes it into the client bundle. It's public config, not a secret. |
| 2 | DNS records | Point the domain at your static host. Typically `www` = **CNAME**; apex/root = **A** record (or ALIAS/ANAME flattened CNAME if your DNS provider supports it). Publish **both** apex and `www` if you want both, with one redirecting to the other. |
| 3 | HTTPS (mandatory) | Service workers (`/sw.js`) and Web Push only work in secure contexts. Static hosts (Netlify/Cloudflare Pages/Vercel) auto-provision Let's Encrypt certs once DNS is correct. On a VPS you provision your own (certbot). Enable HTTP→HTTPS redirect. |
| 4 | SPA fallback / rewrites | Serve `index.html` for all unknown paths (`/privacy`, `/help`, `/auth`, `/dashboard`) — otherwise deep links from email CTAs 404. |
| 5 | Correct files at root | The host must serve `sw.js` and `manifest.webmanifest` **from the site root scope** (they're shipped in `dist/`). Wrong scope breaks install + push. |
| 6 | PWA icons | Chrome's install criteria: manifest with `name`/`short_name`, **192×192 and 512×512** icons, `start_url`, standalone `display`. Current manifest ships an SVG sized `any` — add real 192/512 PNG exports for maximum install-prompt compatibility. |
| 7 | Convex allowlist (only if needed) | The normal Convex client works from any origin without CORS config. Only endpoints exposed as **HTTP actions** (`src/http.ts`) need `allowedOrigins`/CORS handling if called cross-origin. |
| 8 | Backend env vars (unchanged) | `APP_URL` must be set to the **new production URL** (used in email CTA links), plus `EVENT_FROM` / `EVENT_FROM_NAME` for the branded sender. Verify the sender domain for the email gateway (see Part 2 §Email). |

### Steps (apex + www)

1. Add the domain in your static host's dashboard.
2. Publish the DNS records it displays (don't guess the targets).
3. Wait for propagation; the host provisions TLS automatically.
4. Rebuild with `VITE_CONVEX_URL` + deploy `dist/`.
5. Set `APP_URL` in the Convex dashboard (Keys tab) to the new domain, then
   re-run the resend/verification flow in the Keys/API-keys tab.
6. Visit the site on Android Chrome → install prompt should appear after
   ~30s of engagement; iOS → Share → Add to Home Screen.

**Note:** push subscriptions and installs are **origin-scoped**. Users who
subscribed on the Freebuff preview URL will need to re-enable notifications
on the new domain.

---

## Part 2 — Hosting fully off Freebuff infrastructure

### Architecture you'd run

```
[Static frontend (dist/)]  ← any static host / nginx on VPS
        ↓ VITE_CONVEX_URL
[Convex backend]           ← Convex cloud (recommended)  OR  self-hosted
        ↓ HTTP
[n8n webhooks]             ← external, unchanged
        ↓
[Transactional email]      ← provider of your choice
```

### Option A (recommended): keep Convex Cloud, self-host only the frontend

Cheapest on ops, zero functional loss (crons, actions, file storage,
dashboard all stay supported). Follow Part 1 + rewire email (below).

### Option B: self-host the Convex backend too (open source)

Convex's self-hosted backend is publicly released with official Docker
instructions (Docker Compose for backend + dashboard). Key requirements and
limitations, per the upstream guide:

- **No Postgres required** — SQLite by default; external Postgres/MySQL also
  supported. **Persistent volume** required for the default filesystem
  storage (S3-compatible storage is an option).
- **Feature set = Cloud free tier.** Crons/scheduled functions, actions,
  file storage and the self-host dashboard are supported; cloud is
  optimized for higher scale.
- **Gaps to plan around:**
  - Convex **Auth CLI doesn't support self-hosted deployments** yet — the
    email-OTP provider must be configured manually.
  - Node action version selection uses `.nvmrc` instead of `convex.json`.
- Sizing: upstream publishes no minimum; plan VM resources for your traffic
  and action concurrency.

### Rewiring what was Freebuff-specific

| Dependency | Today | Self-host replacement |
|------------|-------|----------------------|
| **Email gateway** (`VLY_INTEGRATION_KEY` → VLY/SES via platform) | built-in | Swap to **Resend** (official Convex component; HTTP API), **AWS SES** (HTTP API, DKIM DNS) or **Postmark** (HTTP API). Convex actions support `fetch`, so no SMTP needed. Put API keys in backend env vars, never the Vite bundle. |
| **Platform OTP mail fallback** (`freebuffEmailOtp*` in `src/convex/auth/emailOtp.ts`) | third fallback channel | Dies off-platform; the branded channel (n8n → branded gateway) must be the working path. Configure Resend/SES here as the durable fallback. |
| **Sender deliverability** | freebuff subdomain | Verify your own domain with the provider: publish their **SPF + DKIM** records and a **DMARC** policy (e.g. `p=quarantine`). Without DKIM, mail lands in spam — same caveat as now. |
| **Web Push (VAPID)** | env `VAPID_*` or self-provisioned DB keys | Works identically on any HTTPS origin you control. Keep SW + page on the same origin. Generate keys via the admin panel or `web-push generate-vapid-keys`. |
| **n8n workflows** | external | Unchanged — just keep `N8N_WEBHOOK_BASE_URL`/`N8N_WEBHOOK_SECRET` env vars set. |
| `APP_URL` | Freebuff preview URL | Your domain (used in every email CTA and template interpolation). |

### Minimum infra for option B

- VM or container host (Docker Compose: backend + dashboard containers)
- Persistent volume for Convex data; optional S3-compatible bucket
- Static file server (nginx/Caddy/cdn) for `dist/` with SPA fallback
- TLS termination (Caddy auto-Lets-Encrypt, or certbot+nginx)
- Email provider account + DNS records
- (Optional)Monitoring: Convex dashboard + your host's logs; `/api/ops` status endpoint exists for ops checks.

---

## Part 3 — End-user test plan

**How to use this plan:** test in the order below — it follows a real
driver's journey from creating an account to the last feature. Each test
lists **what to do** and **what you should see**. Write each expected result
down (or screenshot it) and tick the box only when everything matches.

**Before you start**

- Two test inboxes you can open (e.g. `driver1@…`, `driver2@…`).
- A phone (Android or iPhone) **and** a laptop.
- The deployed domain open on both. For "two users" tests, open the app in
  each browser/device and stay signed in on both.
- Admin account: sign out, then sign in with the designated admin email.

**Note:** push notifications and the automatic "Install app" dialog only
work fully on the live (non-embedded) domain.

---

### Section A · Getting started

| # | Test | What to do | Expected result |
|---|------|------------|-----------------|
| A1 | Create an account | Enter your email → request a sign-in code → check your inbox → type the code in the app | Code email arrives within ~15 s from "MTN EV Charging". Code opens the dashboard. A "Welcome Aboard" email is also in the inbox. |
| A2 | Wrong code | Enter the last 6 digits of your phone number by mistake | The app says the code is wrong — no crash; you can request a new code and sign in. |
| A3 | Code expired | Request a code, wait 15+ minutes, then use it | Rejected with a clear message; requesting a fresh code works. |
| A4 | Session stays | Sign in, close the browser, open it again | You're still signed in and land on the dashboard. Sign out returns you to the landing page. |
| A5 | Profile | Open Profile tab, add name, vehicle reg, phone, and enable notifications | Saved without error; your name shows in the header/welcome area. |
| A6 | Install the app | On Android/desktop Chrome, tap the **Install app** button in the banner; on iPhone, open the site in Safari and tap **Share → Add to Home Screen** | Android/desktop Chrome: the browser's real install dialog opens → after installing, the app opens on its own from your home screen/desktop, full-screen, no browser bar. The button is hidden outside those browsers — iOS instead shows a small info banner with the Share steps (no fake install button). Following them adds the app. |
| A7 | Banner disappears | After installing, open the installed home-screen app | No install banner and no info banner — the app already runs on its own. Dismissing the banner (X) keeps it hidden for 7 days. |
| A8 | Welcome email content | Open the welcome email | Show/subject correct, buttons open the app, **all values filled in** (no "-"). |

### Section B · Booking a session

| # | Test | What to do | Expected result |
|---|------|------------|-----------------|
| B1 | Slot grid | Open Charge tab | Grid of bookable times built from admin hours/duration. Weekends show no slots (station closed Monday–Friday). |
| B2 | Book a slot | Pick an open window and book | Confirmed on the screen; "Booking confirmed" email within seconds showing the right time, right session length ("45 minutes" per admin setting) and no "-". |
| B3 | Taken slot gone | **Two users:** user A books 9:00. User B (other browser) has the grid open | Within ~2 s the 9:00 window disappears from B's screen without refreshing — and stays gone for the whole session, even after A's charge shows complete, until A's EV is moved. |
| B4 | One booking per day | Book a second slot the same day | Refused with a clear message. Cancel your first booking — then booking works again. |
| B5 | Slot already past | Wait until a slot's start time passes while the grid is open | Past times no longer bookable; if you tap one anyway the server refuses. |
| B6 | Queue when full | Book when all slot windows you can still take are claimed (or tap "Join queue") | You are placed in the queue with a position (e.g. "#2"), get a queue-update email, and the position matches the admin's queue list. |

### Section C · Charging session (the lifecycle)

| # | Test | What to do | Expected result |
|---|------|------------|-----------------|
| C1 | Start a session (driver) | When it's your turn / on your slot: arrive at the bay, plug in, tap **"I've started charging"** | A session starts: timer, bay shows occupied, greeting email with correct "Ends around" time. |
| C2 | 10-minute warning | Stay charging until 10 minutes remain | A warning arrives (push + email): "10 minutes left". It fires once, no backup. |
| C3 | Fully charged | Let the session run out (admin's configured slot length) | "Fully charged" email arrives immediately, says "Your EV is fully charged", and shows "Fully charged at" with a real time (not "-"), "Move within 10 minutes" and the correct bay. |
| C4 | Move EV | Physically "confirm" by tapping **"I've moved my EV"** | The pickup item disappears; bay frees up; your slot grid unlocks. Tapping it twice does nothing bad. |
| C5 | Your turn (queued driver, **two users**) | Leave the queue while driver A charges | When A's EV is moved, driver B gets "It's your turn" (push + email) with the correct bay and session length. B can now start charging. |
| C6 | No-show | Get told "your turn" but don't tap "I've started charging" for 15 minutes | Your bay is given back, your booking shows as missed, and the next driver is promoted automatically. |
| C7 | Overstay | Get fully charged and don't move the EV | After ~10 minutes grace: driver's final warning email. After another 10: admins get the escalation email including driver/vehicle/registration details; queue advances. |

### Section D · Cancellation & edge behaviour

| # | Test | What to do | Expected result |
|---|------|------------|-----------------|
| D1 | Cancel before charging | Book, then cancel | Booking shows Cancelled; the slot returns to the grid for others; email says which booking was cancelled. |
| D2 | Admin cancels you | Have the admin cancel your booking | You're notified it was cancelled **by the operator**; slot is freed. |
| D3 | Day rollover | Leave a queue entry or unstarted booking to the next day | It's cancelled by the system (no email needed after the fact); you can rebook the next day. |

### Section E · For the station operator (admin)

| # | Test | What to do | Expected result |
|---|------|------------|-----------------|
| E1 | Live ops overview | Open **Live ops** | Stat values (active sessions, in queue, completed, escalations) match what the driver accounts are actually doing. |
| E2 | **Slots used / left today** | Look at the "Slots today · right now" card while drivers book | "Slots used" grows and "slots left" falls in real time as each booking happens; "full windows" and "waiting in queue" match reality; the progress bar fills; when everything for today is done, "no bookable windows left today". |
| E3 | Bay control | Force-start a stuck session, clear a bay, prioritise a queued driver | Each action moves the state and the notifications/drivers follow correctly. |
| E4 | Notifications control | In Settings → templates: edit a template, add a token like {{station}}, save, trigger one event | Email is delivered safely wrapping it uses the custom template with REAL values (bay name, "45 minutes", date) — no raw {{tokens}}, no double-shell, no "-". |
| E5 | Delivery report | Check "Recent deliveries" in the Notifications panel | Each event lists channel outcomes (e-mail sent + who got it; push; skipped) so you can see exactly why a message did or didn't land. |
| E6 | Settings change | Change slot duration (e.g. 20 → 45 min) | New grid rebuilds; new confirmation mails say "45 minutes"; existing charging sessions keep their own end time. |

### Section F · Smoke pass after every update (5–10 min)

1. Sign in (driver) → book the first available slot.
2. On the other device confirm the slot is gone.
3. Start charging → verify the 4 lifecycle events for that driver (turn /
   started / 10-min warning / fully charged, if applicable) all arrive.
4. Move EV → next queued driver gets "Your turn".
5. Admin checks: Live ops stats + "Slots today" card reflect the above.
6. Install banner: "Install app" opens the native dialog on Android Chrome.
7. Emails render in the inbox (both in light and dark mail apps) with all
   values filled and no "-".

## Part 3 — Preventing the sign-in "Server Error" outage from recurring

The Oct 2026 outage (`[Request ID: …] Server Error` on every sign-in) was caused
by **silent deployment drift**: the built bundle baked a stale Convex URL while
backend fixes landed elsewhere. Prevention now built into the app:

| Layer | What it does |
|---|---|
| `src/lib/convexUrl.ts` | Single source of truth for the deployment URL; both the app client and the auth form import it. The platform `.env` value is overridden by this constant. |
| `src/lib/deploymentGuard.ts` + `main.tsx` banner | At boot, compares the bake-time `VITE_CONVEX_URL` with the constant. On a mismatch it shows a red on-screen banner and a console error — the outage becomes loud instead of silent. |
| Boot liveness ping | Fire-and-forget check that the configured deployment answers (auth OIDC discovery); a dead/404 deployment is console-flagged immediately. |
| `otpSendStatus` table | Production masks every thrown error as "Server Error"; the OTP send path records its real outcome there, so the sign-in form shows the actual cause (rate limit, channel failures, etc.). |
| `GET /api/ops/status` | Public diagnostic (`<deployment>.convex.site/api/ops/status`) proving sweep heartbeat, notification outcomes and email-gateway config — one curl answers "is the system even running?" |

### Starting a new session on this project (do this first)

1. Run `bunx convex env list` and confirm the CLI is pointed at **the same
   deployment** the site uses (`src/lib/convexUrl.ts`).
2. Confirm `EVENT_FROM_NAME` / `EVENT_FROM` are set (sender branding).
3. Every backend change: `bun convex dev --once` — and verify in the output
   banner which deployment accepted the push **before** testing anything.
4. End-to-end canary: trigger one sign-in code
   (`POST <CONVEX_URL>/api/actions auth:signIn`, provider `email-otp`) and
   confirm the chosen channel in the Convex logs.

## Pay-as-you-go wallet (MTN MoMo)

Drivers buy **charge coins**, coins are spent per delivered kWh, and overtime
past the move-EV deadline is billed per minute. When the coin balance runs out
the rest is recorded as **debt**, and the next top-up clears that debt before
any coins reach the spendable balance.

Pricing lives in **Admin → Settings → Pay-as-you-go charging**:
currency, price of one coin, coins per kWh, charger power (kW, used to turn
session time into kWh) and overtime coins per minute. Changing the session
length changes both every driver's charge time and the coins one session
needs. **Admin → Settings → Driver wallets** credits a wallet by hand — use it
for cash at the desk, or before MoMo keys are added.

### Connecting MTN MoMo

Add these keys in the deployment's Keys/environment panel (never in the repo):

| Key | Required | Meaning |
| --- | --- | --- |
| `MOMO_SUBSCRIPTION_KEY` | yes | Ocp-Apim-Subscription-Key from the MoMo Collections product |
| `MOMO_API_USER` | yes | API user UUID created for the Collection product |
| `MOMO_API_KEY` | yes | API key generated for that user |
| `MOMO_API_BASE_URL` | no | Defaults to `https://sandbox.momodeveloper.mtn.com`; use the production host from MTN |
| `MOMO_TARGET_ENVIRONMENT` | no | Defaults to `sandbox` (`mtnuganda`, `mtnghana`, … in production) |
| `MOMO_CURRENCY` | no | Defaults to `NGN`; must match the amount currency |
| `MOMO_CALLBACK_URL` | no | `https://<deployment>.convex.site/api/momo/callback` |

Until those three required keys exist, the wallet card says mobile money is
not connected and the Pay-with-MoMo button is disabled — charging still
requires coins, so credit drivers from the admin panel meanwhile.

Payments never credit from a callback body alone: the callback (or the
driver's "I've paid — check" button) asks MoMo for the authoritative status,
checks the amount, and only then calls the idempotent settlement mutation. A
replayed callback therefore cannot create coins twice.

### Duplicate accounts

One driver, one account: email aliases (`jo.doe+carpool@…`), phone numbers and
vehicle registrations are all checked against existing **and closed** accounts,
and a mobile-money number can only ever be bound to one wallet. Trashed
accounts lose access to every signed-in action immediately.

### Known limitations (by design)

- The native "Install app" dialog is offered by Chrome/Edge on the live
  domain; in embedded previews or other browsers the button opens automatic
  step-by-step instructions instead — that is correct behavior, not a bug.
- Emails need a verified sender domain (SPF/DKIM) — until then providers
  may drop it in spam even when the app reports "sent".
- Reactive updates ("within ~2 s") need the dashboard open; a closed client
  catches up the moment it's reopened.
