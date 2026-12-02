# Pro-Code Solutions EV Charging — Long-Term External Setup Guide (plain English)

This is the step-by-step for moving Pro-Code Solutions EV Charging onto infrastructure you own —
with your own domain, your own email branding, and a database that never
"loses" deployments. Numbers verified Oct 2026; re-check prices before you
commit.

**The app today:** React + Vite frontend (static files) + Convex backend
(database, functions, auth) + n8n on Railway (email workflows). Everything
below keeps this architecture unless stated.

---

## Option 0 — Stay on the current platform (do nothing, harden it)

Freebuff/Vly: no custom-domain controls are exposed to this workspace, the
canonical URL is fixed, and backend fixes ship via the platform. It works,
but sender branding is limited and the platform controls your deployment
credentials (saving you from the Oct 2026 outage forever — but also locking
you out of the CLI when it does).

- Custom domain: not configurable from here. Platform-managed only.
- Database: Convex Cloud (the same one). Reassures nothing else needed.
- Email: current chain (n8n → Brevo → branded gateway → platform OTP).
- Cost: free.

**Pick this if** you just need it to keep working and can live with the
freebuff.app URL.

---

## Option 1 (RECOMMENDED) — Vercel frontend + Convex Cloud backend + Resend email

You keep the whole codebase as-is; you change *where the static files live*
and *who stamps the emails*.

### Cost snapshot

| Piece | Service | Plan | Monthly |
|---|---|---|---|
| Frontend | Vercel Hobby | static Vite bundle | $0 |
| Backend + DB | Convex Free/Starter | 1M function calls/mo, 0.5 GB db | $0 (pay-as-you-go beyond) |
| Email | Resend Free | 3,000 emails/mo (100/day) | $0 |
| Domain | any registrar | yours | ~$10–15/year |

Pipeline for growth (later, not now): Convex Pro $25/dev/mo gets custom
Convex domains + daily backups; Resend Pro ~$20/mo if >100 emails/day.

### Why this one

- Zero rewrite: same code, same Convex, same auth.
- Your own **From domain** — `login@mtncharge.com.ng` etc. — fixes spam risk
  and sender-name flakiness permanently (today the Gmail `ev.charge.…` and
  the platform's "empty-meals-remain" style senders fight you).
- One-click DNS, automatic HTTPS, best Convex integration of all static hosts
  (official Convex guide targets Vercel).

### Steps (layman)

1. **Buy the domain** (e.g. `mtncharge.com.ng` at Cloudflare/Namecheap; a
   Nigerian ccTLD needs proof/registration via accredited registrars — or
   just use a `.com`).
2. **Move the code to GitHub**: push this project to a repo (keep
   `node_modules` out). This makes future deploys automatic.
3. **Create a standalone Convex production deployment**:
   - `npx convex deploy --prod` from your machine (creates a production
     deployment of this same project and pushes every function).
   - In the Convex dashboard → Settings → create a **production deploy key**
     (`deployment:deploy` permission). You'll paste it into Vercel later.
   - Re-set your Convex env vars there (same list:
     `APP_URL`, `EVENT_FROM`, `EVENT_FROM_NAME`, `N8N_WEBHOOK_BASE_URL`,
     `N8N_WEBHOOK_SECRET`, `BREVO_API_KEY`/`BREVO_SENDER_EMAIL` if you use
     Brevo instead of Resend).
4. **Deploy the frontend on Vercel**:
   - Import the GitHub repo at vercel.com → New Project → framework auto-
     detects Vite.
   - Build command: `npx convex deploy --cmd 'npm run build'`
   - Environment variable (Production): `CONVEX_DEPLOY_KEY` = the key from
     step 3. Vercel runs the Convex push as part of the build so frontend +
     backend are always in sync (this is what VLY never did for us).
   - Add custom domain: Project → Settings → Domains → paste your domain →
     follow the on-screen DNS records in your registrar's dashboard → HTTPS
     is automatic.
5. **Set Resend as the branded sender (replaces the gateway mess)**:
   - resend.com → Domains → add your sending subdomain (`notify.mtncharge.com.ng`).
   - Copy the DKIM/SPF records into your registrar's DNS panel → wait for
     them to verify.
   - In the app's channel chain (`src/convex/auth/emailOtp.ts`, `notify.ts`),
     Resend uses their simple API with
     `from: "Pro-Code Solutions EV Charging <ecqm@notify.yourdomain>"` — I do this for you
     as a branding code change when we do the migration.
   - `_dmarc` TXT record: start `p=none; rua=mailto:you@yourdomain` and
     tighten later.
6. **Point n8n at the new URLs** (tokens/links inside emails get `APP_URL`
   from Convex env so setting it to your new domain fixes all CTA links).
7. **Migrate data if the old data matters** (existing users/history):
   Convex export/import (`npx convex export` from old deployment → `npx
   convex import` into the new one). Or start clean — user accounts are
   cheap to recreate (same 6-digit code flow).
8. **Update your app's auth provider**: if you use any OAuth (currently no
   external ones in Pro-Code Solutions), add the new domain to allowed callbacks.

### What I didn't choose and why

- **Netlify**: similar to Vercel but Convex's official deployment guide and
  the `convex deploy --cmd` pipeline are written against Vercel, and the SPA
  fallback requires an extra config file. Viable fallback if you already use
  Netlify.
- **Cloudflare Pages**: cheapest + fastest DNS, but Convex documents no
  first-party build pipeline for it; you'd wire `npx convex deploy` the same
  way as Netlify. Not worth it over Vercel for one app.

---

## Option 2 — Fully self-managed (VPS or PaaS + Postgres/Neon, drop Convex)

You own EVERYTHING (host, database, queue, cron). This is the "I want zero
vendor lock-in" option. It is the most expensive in *your time*.

**Stack:** Railway or Render (app servers) + Railway Postgres / Neon (DB) +
Redis (jobs) — or a single cheap Hetzner/DigitalOcean VPS running
everything. You re-implement what Convex gave you for free: realtime
subscriptions (need a self-hosted socket layer), auth tokens/refresh, cron
(the 30-second ops sweep), file storage, transaction functions, and all the
zero-config deployment. Realistic estimate: 2–4 weeks of engineering vs.
Option 1's ~half day, plus ongoing patching.

**Pick this only if** you must own data/compliance, or MTN requires
self-hosting/on-premise.

---

## Option 3 — Platform-managed everything but frontend on your domain

If you decided against leaving Freebuff/Vly untouched (Option 0) or don't
want two vendors (frontend + backend), some hosts like Cloudflare Pages
offer static hosting + built-in email routing + workers — but each piece
replaces a Convex feature you already have for free. Only reference this if
Option 1's two-vendor setup bothers you.

---

## The Recurring-"Server Error"答案 (why no recurrence after Option 1)

1. **One bake-time URL, one code push.** On Vercel the Convex CLI shim runs
   *inside* the same build that bakes `VITE_CONVEX_URL`, so frontend and
   backend CANNOT drift apart (the class of bug that ate your week).
2. `src/lib/deploymentGuard.ts` still guards in-app: any mismatch between
   build-baked and code constant shows a red banner + console.error.
3. Health: `GET /api/ops/status` proves sweep liveness + notification
   outcomes + email config in one curl.
4. Auth errors: still recorded in `otpSendStatus` and surfaced verbatim
   (not masked) to users.

---

## Questions to answer before you start (helps whoever runs this)

1. Domain: do we already own one? Which DNS host?
2. Should the standalone deployment MIGRATE old booking history, or start
   fresh (everyone re-signs-in)? (Decide before step 7.)
3. Keep Brevo (already a channel) or switch to Resend for bigger free
   allowance + easier DNS? (Recommend Resend.)
4. n8n on Railway: keep as-is (already independent) — only the app's link
   config changes.
