# MTN ECQM — Deployment & Testing Guide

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
| 8 | Backend env vars (unchanged) | `APP_URL` must be set to the **new production URL** (used in email CTA links), plus `EVENT_FROM` / `EVENT_FROM_NAME` for the branded sender. Verify the sender domain for the email gateway (see Part 2 §Email).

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

## Part 3 — Functional test plan

Conventions: **P0** = blocking; **P1** = important; **C** = acceptance criteria
(automatable). Tests marked ⚡ are reactive-time (need two sessions/browsers
open simultaneously).

### F1 · Authentication & identity

**Req:** Sign-in via email OTP (branded email), anonymous guest mode,
session persistence, per-role routing.

| ID | Scenario | Acceptance criteria | Pri | Type |
|----|----------|--------------------|-----|------|
| F1.1 | Request OTP | Email arrives within ~15 s from branded sender; code expires in 15 min; wrong code → clear error, retry works; unused code can't be reused after expiry. | P0 | C |
| F1.2 | Branded channel fails | When n8n + gateway are both down, platform OTP mail still delivers and sign-in completes. | P0 | C |
| F1.3 | Guest mode | Anonymous sign-in reaches Charge tab; profile completion still required before booking; guest can be upgraded later. | P1 | C |
| F1.4 | Session | Reload keeps signed-in state; sign-out returns to landing; `/dashboard` unauthenticated → `/auth?returnTo=/dashboard` and sign-in returns to `/dashboard` (not landing). | P0 | C |
| F1.5 | Role | First non-anonymous user claims admin; subsequent users are members; admin sees Live ops default, member sees Charge default. | P0 | C |

### F2 · Booking & slot grid

**Req:** Weekday-only grid built from admin settings (open/close hours,
slot duration); grid reflects bookings in real time; full windows queue.

| ID | Scenario | Acceptance criteria | Pri | Type |
|----|----------|--------------------|-----|------|
| F2.1 | Grid correctness | Slots generated from opening/closing/duration; weekend dates show empty grid and reject booking; >14 days ahead rejected. | P0 | C |
| F2.2 | ⚡ Real-time availability | **Given** user A books 9:00 (ending 9:20 for 20-min setting), **when** user B (other session) has the grid open, **then** the 9:00 window disappears/turns full within ~2 s without refresh — and remains unavailable for the complete session duration, including after "completed" until the EV is moved (releasedAt) or the session expires. | P0 | C |
| F2.3 | Bay reuse ≠ window reuse | With 1 bay: A booked 9:00–9:20; A starts charging at 9:10 and runs 45 min; the 10:00 window must NOT open for booking the same bay while A is charging (no ghost bookings). | P0 | C |
| F2.4 | Full window → queue | When all bays for a window are claimed, booking lands in the queue with correct position, not a rejection. | P0 | C |
| F2.5 | Queue cap | Joining beyond `maxQueueSize` errors with clear message. | P1 | C |
| F2.6 | One booking/day | Second active booking for same day rejected with instructive message; cancel frees the slot for rebooking. | P1 | C |
| F2.7 | Stale slot guard | Slot whose start passed while page open: server refuses ("already passed") even if UI showed it. | P1 | C |
| F2.8 | Maintenance | All bays in maintenance → bookings paused with clear message; grid shows maintenance state. | P1 | C |

### F3 · Queue lifecycle

| ID | Scenario | Acceptance criteria | Pri | Type |
|----|----------|--------------------|-----|------|
| F3.1 | FIFO order | Positions are 1..N in join order; leaving (cancel/no-show) compacts positions and notifies affected members of their new position. | P0 | C |
| F3.2 | Promotion | Bay freed (EV moved, admin clear, cancel) → next queued driver promoted, bay marked occupied, `your_turn` sent. | P0 | C |
| F3.3 | Re-numbering consistency | Stored `queuePosition` equals computed order shown in admin panel after every mutation (cancel, promote, prioritize). | P0 | C |
| F3.4 | Prioritize | Admin moves #3 to front → positions re-fuse to 1..N; #3's own notifications reflect position 1. | P1 | C |

### F4 · Charging session lifecycle

| ID | Scenario | Acceptance criteria | Pri | Type |
|----|----------|--------------------|-----|------|
| F4.1 | Start | "I've started charging" required before timer; claims bay (`currentBookingId` set); session end = start + admin slot duration. | P0 | C |
| F4.2 | ⚡ 10-min warning | At configured duration − 10 min, `almost_done` push+email fires once. | P0 | C |
| F4.3 | Fully charged | Marking charged completes session, stamps grace deadline (settings grace), notifies driver with correct grace minutes. | P0 | C |
| F4.4 | ⚡ Grace expiry | No "EV moved" within grace → driver_escalation at grace end, then admin_escalation (superseded if driver moved in between — the escalated release must still send admin alert). | P0 | C |
| F4.5 | No-show reclaim | Promoted driver not confirmed within no-show window → bay reclaimed, booking no_show, next promoted. | P1 | C |
| F4.6 | Move-EV idempotency | Confirming move twice → second call no-ops ("already"); only one `your_turn` per promotion. | P1 | C |
| F4.7 | Session length from settings | All copy/emails show "N minutes" matching current admin setting (20 → "20 minutes"; change to 45 mid-day affects subsequent sessions and their emails). | P0 | C |

### F5 · Notifications & templates

| ID | Scenario | Acceptance criteria | Pri | Type |
|----|----------|--------------------|-----|------|
| F5.1 | Channel order | Every event: n8n first; on n8n failure/unconfigured/inactive → branded built-in (or custom) email. Exactly **one email per event.** | P0 | C |
| F5.2 | Template selection | Custom template used **only for its own type** when "Use custom template" is ON; other types keep built-in; toggle OFF → built-in again byte-for-byte behavior. | P0 | C |
| F5.3 | Interpolation | Booked template tokens always render live values: `{{when}}` → "Mon 13 Oct, 9:00 AM" style; `{{station}}` → real bay name (booking-derived fallback); durations → "20 minutes"/"45 minutes" per current setting; missing-only tokens render "—" not raw braces. | P0 | C |
| F5.4 | Full-HTML templates | Inserted branded doc sent as-is (no double shell-wrap); partial HTML still wrapped once. | P0 | C |
| F5.5 | Contrast/rendering | Hero band text black-on-yellow; layout OK in Gmail/Outoak/iOS Mail at 375px; CTA deep-links to `/dashboard?tab=…` on `APP_URL`. | P1 | Manual visual |
| F5.6 | Push delivery | `subscribePush` → push arrives on subsequent events; expired subscription (404/410) removed and next push skipped without error loop. | P1 | C |
| F5.7 | Delivery audit | Admin "Recent deliveries" shows per-channel status incl. `to:` + messageId for email; failures show provider error verbatim. | P1 | C |
| F5.8 | n8n health | Health check pings 12 paths; 404 = inactive flagged distinctly; circuit breaker skips a dead host for 60 s and email fallback still fires. | P1 | C |
| F5.9 | Auth OTP mail not gated by notification prefs | OTP mail always arrives regardless of per-user notification settings. | P0 | C |

### F6 · PWA install (Android · iOS · desktop)

| ID | Scenario | Acceptance criteria | Pri | Type |
|----|----------|--------------------|-----|------|
| F6.1 | Manifest valid | `/manifest.webmanifest` served at root; `name`, `short_name`, `start_url`, standalone display, `id`/`scope` correct; maskable icon present. | P0 | C (lighthouse PWA) |
| F6.2 | Service worker | `/sw.js` registered on first load (DevTools → Application); push handler functional; no broken cache. | P0 | C |
| F6.3 | ⚡ Android install | Chrome on https domain: install chip appears after engagement (≥30 s + interaction); banner "Install app" opens **native** dialog; accepting adds standalone app. | P0 | Manual device |
| F6.4 | iOS | Safari: banner shows Share → A2HS guidance; after install, standalone launch + status bar styling. | P0 | Manual device |
| F6.5 | Desktop | Chrome/Edge → address-bar install works; Safari/Firefox show the address-bar guidance chip (not an empty banner). | P1 | Manual |
| F6.6 | State machine | Hidden when already running standalone; X-dismiss remembered 7 days; platform copy renders correct variant (phone vs monitor icon). | P1 | Manual |
| F6.7 | HTTPS origin rule | All of the above must run on the **production origin** — in an iframe preview the native prompt is intentionally unavailable (manual chip shown instead). | P0 | Known limitation |

### F7 · Admin station control

| ID | Scenario | Acceptance criteria | Pri | Type |
|----|----------|--------------------|-----|------|
| F7.1 | Live ops accuracy | Bay cards reflect status/occupant/timers identically to driver dashboards; stat cards correct after each lifecycle event. | P0 | ⚡ two-session |
| F7.2 | Force actions | Force-start, prioritize, cancel, clear bay each produce the correct follow-on notifications and queue movement. | P0 | C |
| F7.3 | Settings edits | Hours change re-generates slot grid; duration change both updates grid, future emails' "N minutes", and validation (`10–240` bounds). | P0 | C |
| F7.4 | Users ops | Delete → trash (30-day restore countdown shown) → purge after retention; restore re-enables. | P1 | C |
| F7.5 | Analytics | Counts/histogram match manual spot-checks for the window; avg charging time uses started→completed. | P2 | Manual |

### F8 · Smoke / regression pack (run on every deploy)

1. Sign in (OTP) as driver → complete profile → book earliest available slot.
2. Second browser: confirm that slot is gone.
3. Start charging; fast-forward/verify 10-min warning fires.
4. Move EV → next queued driver promoted → verify emails in test inbox.
5. Admin cancels a booking → user notified; slot reappears.
6. Close n8n webhook (or unset env var) → trigger one event → built-in email
   still lands; delivery panel records reason.
7. Lighthouse PWA audit on production origin ≥ installable.

### Environments & tooling

- **Preview env:** Convex dev deployment; expect F6 native-prompt limitation.
- **Test inbox(s):** Gmail + Outlook (rendering), one phone mailbox.
- **Devices:** Android Chrome (high & low engagement), iPhone Safari,
  desktop Chrome/Edge/Safari/Firefox.
- **Automation:** manual pack above maps 1:1 to Playwright specs
  (two-context tests for ⚡ scenarios); Lighthouse CI for F6.1–F6.2.
- **Timing note:** claims like "within 2 s" rely on Convex reactive
  subscriptions on an open client — closed clients catch up on next open.

### Known non-code risks (documented, not testable in code)

- Sender domain not verified → emails marked sent still land in spam.
- Native PWA prompt needs a real domain + real device; embeds show manual path.
- Freebuff-preview push subscriptions don't carry to a new origin.
