# Hosting on Cloudflare Workers + Workers Builds

This app is a **static Vite/React SPA whose entire backend is Convex**. Cloudflare
can therefore serve the front end from Workers static assets at the edge — no
server, no Node runtime, no cold starts — while Convex continues to own the
database, auth, scheduled jobs and realtime.

Read section 0 before you create anything: it explains what D1 and R2 will and
will not do for this app.

---

## 0. What the architecture actually is

| Layer | Today | On Cloudflare |
| --- | --- | --- |
| Front end | `dist/` served by Vite/preview | **Workers static assets** (edge-cached, unlimited requests on the free plan) |
| API / data / auth | Convex deployment `patient-fennec-747` | unchanged — still Convex |
| Scheduled work | Convex cron (`convex/crons.ts`) | unchanged — still Convex |
| Realtime | Convex websocket | unchanged |
| HTTP endpoints (`/api/ops/status`, `/api/momo/callback`) | Convex HTTP actions on `*.convex.site` | unchanged — they do **not** go through the Worker |
| File storage | Convex storage (`payments.ts` payment proofs) | unchanged |

**D1 and R2 are not used by this codebase.** Every table is a Convex table, every
upload goes to Convex storage, and nothing in `src/` opens a SQL database or an
S3 bucket. Creating D1/R2 bindings adds capacity that no code reads. Moving the
data layer onto D1/R2 would mean rewriting all ~40 Convex functions, the auth
provider, the cron sweeps and the realtime subscriptions — a different project,
not a hosting change.

So: **do step 1–7 for the real win (edge hosting).** Do step 8 only if you want
the bindings provisioned and ready for future code; the guide gives you the exact
commands but the app will not use them until you write code that does.

If what you actually want is to leave Convex, say so before starting — that is a
migration with a different plan.

---

## 1. Prerequisites

- The repo is on GitHub (`ecqmnigeria/ecqm-nigeria`) with your latest branch pushed.
- Node 20+ locally (the repo builds on Node 22/24).
- A Cloudflare account, free plan is enough to start.
- The domain you want to serve from, added to Cloudflare **as a zone** (its
  nameservers pointed at Cloudflare). Custom domains on Workers require this.
- Your Convex project access for `patient-fennec-747` (dashboard or
  `npx convex` CLI with a deploy key).

---

## 2. Build and test the Worker locally (10 minutes)

From the project root:

```bash
npm install --no-audit --no-fund
npm run build
npx wrangler@4 dev
```

Notes:

- `npm install` rather than `npm ci`: the committed `package-lock.json` is out of
  sync with `package.json`, so `npm ci` aborts. (Fixing the lock properly is a
  separate one-line-command fix: run `npm install` once and commit the updated
  lockfile.)
- `wrangler dev` serves `dist/` the way production will — same asset resolution,
  same SPA fallback. Open the printed `http://localhost:8787` and confirm the
  landing page renders and the Convex data loads.
- Deep-link check: visit `http://localhost:8787/admin` directly. You should get
  the app, not a 404. That is `not_found_handling: single-page-application`
  working.

`wrangler.jsonc` is already committed at the repo root:

```jsonc
{
  "$schema": "./node_modules/wrangler/config-schema.json",
  "name": "procode-ev-charging",
  "compatibility_date": "2026-12-02",
  "assets": {
    "directory": "./dist",
    "not_found_handling": "single-page-application"
  }
}
```

There is no `main` entry: this is an assets-only Worker, which is the cheapest
and fastest shape and needs no Worker script at all. Add `main` later only if you
add real server-side routes (see step 8).

---

## 3. First manual deploy

```bash
npx wrangler@4 login
npx wrangler@4 deploy
```

`wrangler deploy` prints a `https://procode-ev-charging.<subdomain>.workers.dev`
URL. Open it and check:

1. The app loads and Convex data appears (proves the pinned `CONVEX_URL` in
   `src/lib/convexUrl.ts` is right for this build).
2. A deep link such as `/auth` loads directly.
3. Signing in still works — auth goes straight to Convex, so the Worker is not
   involved, but this confirms nothing about the origin broke it.
4. `curl -I https://procode-ev-charging.<subdomain>.workers.dev/assets/<hashed>.js`
   returns `200` with `content-type: application/javascript` and a long
   `cache-control` (hashed assets are immutable).

A `workers.dev` deploy is enough to prove the shape; do step 4 for the real
domain.

---

## 4. Custom domain

Dashboard → **Workers & Pages** → `procode-ev-charging` → **Settings** →
**Domains & Routes** → **Add** → **Custom domain** → e.g.
`evcharging.pro-codesolutions.com` → **Add domain**.

Cloudflare creates the DNS record automatically because the zone is on
Cloudflare. Wait for the certificate to show **Active** (usually under a minute).

Then tell Convex about the new origin — auth links and redirects are built from
`SITE_URL`, and a stale value points users back at the old host:

```bash
npx convex env set SITE_URL https://evcharging.pro-codesolutions.com --prod
npx convex env set APP_URL  https://evcharging.pro-codesolutions.com --prod
```

Use `--prod` only if the browser talks to the production Convex deployment
(`patient-fennec-747`, which is what `src/lib/convexUrl.ts` pins). If you run a
separate dev deployment, set the same variables there without `--prod`.

Keep the old host serving until the new one is verified, then remove it from
**Domains & Routes**.

---

## 5. Connect Workers Builds (deploy on every push)

Dashboard → **Workers & Pages** → **Create application** → **Workers** tab →
**Import a repository** (or, on the existing Worker: **Settings** → **Build** →
**Connect**).

Fill the form exactly:

| Field | Value |
| --- | --- |
| Git account / repository | `ecqmnigeria/ecqm-nigeria` |
| Production branch | `main` (or the branch you deploy from) |
| Build command | `npm install --no-audit --no-fund && npm run build` |
| Deploy command | `npx wrangler@4 deploy` |
| Root directory | leave empty (repo root) |
| Build variables | `NODE_VERSION` = `22` (optional; only if the build picks an old Node) |

`npm install && npm run build` is intentional: `npm ci` fails on the current
lockfile, and `npm run build` already runs `tsc -b` first, so a type error fails
the build instead of shipping broken JS.

Do **not** add secrets to Workers Build variables. Every credential this app uses
(SendByte key, VAPID keys, n8n secret, MoMo keys) is a **Convex environment
variable**, read by Convex functions — the browser bundle contains none of them,
and the Worker runs no code that would read them. Adding them to the build only
leaks them into CI logs.

`VITE_CONVEX_URL` is also unnecessary at build time: `vite.config.ts` falls back
to the pinned deployment, and `src/lib/convexUrl.ts` is the single source of
truth the app actually reads. If you ever change deployments, change that one
string and rebuild.

Save. Workers Builds runs immediately and reports each build under the Worker's
**Deployments** tab with logs.

**Preview deployments (optional):** enable **Non-production branch deployments**
in the same Build settings to get a preview URL per branch. Point preview builds
at a **dev** Convex deployment by setting `VITE_CONVEX_URL` for the preview
environment and removing the pinned fallback in `vite.config.ts` — otherwise
previews write to production data.

---

## 6. What each request does (and why it scales)

- `/`, `/assets/*`, `/fonts/*`, `/sw.js`, `/manifest.webmanifest` → served by
  Workers static assets from the edge cache. Assets are hashed, so they are
  immutable; `index.html` is revalidated.
- Any unknown path → `index.html` (SPA fallback), and react-router takes over.
- All data, auth and realtime traffic → `*.convex.cloud` / `*.convex.site`,
  directly from the browser. The Worker never proxies it, so there is nothing to
  bottleneck: Workers handles the static shell, Convex handles the stateful part
  and both scale independently.

That is the "semi-static, highly scalable" shape: the deployment cannot fall over
because of traffic to the shell, and no request waits on a server you run.

---

## 7. Verify a deploy (checks worth running once)

```bash
# 1. Shell + SPA fallback
curl -sI https://evcharging.pro-codesolutions.com/ | head -5
curl -sI https://evcharging.pro-codesolutions.com/admin | head -5      # 200, text/html

# 2. Hashed asset caching
curl -sI https://evcharging.pro-codesolutions.com/assets/$(ls dist/assets | grep -m1 '\.js$')

# 3. Backend is independent of the Worker
curl -s https://patient-fennec-747.convex.site/api/ops/status | head -c 400
```

`ops/status` is where you confirm the email provider after the SendByte switch:
`emailGateway.provider` should read `sendbyte` and `fromAddress` your verified
sender once `SENDBYTE_API_KEY` + `SENDBYTE_SENDER_EMAIL` are set on the
deployment.

Then in a browser: sign in with an email code, book a slot, and confirm the
service worker still registers (DevTools → Application → Service Workers) — it is
served from `/sw.js` as a normal static asset.

---

## 8. D1 and R2 (read section 0 first)

Only needed if you are adding features whose data should not live in Convex.
Both require converting the Worker from assets-only to a Worker **with a script**,
because bindings are only reachable from Worker code.

**Create the resources** (do this once, per environment):

```bash
npx wrangler@4 d1 create procode-ev-charging-db
npx wrangler@4 r2 bucket create procode-ev-charging-files
```

Copy the `database_id` the first command prints. Then extend `wrangler.jsonc`:

```jsonc
{
  "main": "worker/index.ts",
  "compatibility_date": "2026-12-02",
  "assets": {
    "directory": "./dist",
    "not_found_handling": "single-page-application",
    "binding": "ASSETS"
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "procode-ev-charging-db",
      "database_id": "<paste the id>"
    }
  ],
  "r2_buckets": [
    { "binding": "FILES", "bucket_name": "procode-ev-charging-files" }
  ]
}
```

And add a minimal `worker/index.ts` that delegates everything to the assets
binding (the SPA still behaves exactly as before):

```ts
export default {
  async fetch(request: Request, env: { ASSETS: Fetcher }) {
    return env.ASSETS.fetch(request);
  },
};
```

Add `@cloudflare/workers-types` (or use the `Fetcher` type from
`wrangler`'s generated types) for the typecheck to pass, and keep the file out of
the Vite build (it is only bundled by Wrangler).

**Schema for D1** goes in a migration file, applied explicitly:

```bash
npx wrangler@4 d1 migrations create procode-ev-charging-db init
npx wrangler@4 d1 migrations apply procode-ev-charging-db --local
npx wrangler@4 d1 migrations apply procode-ev-charging-db --remote
```

Rules that matter if you go down this road:

- Query D1 on the server only, always with bound parameters
  (`env.DB.prepare("select * from t where id = ?").bind(id)`), never string
  concatenation.
- Uploads to R2 are `env.FILES.put(key, request.body)`; serve them through a
  Worker route, not a public bucket.
- Anything that was realtime in Convex (queue positions, bay status) has no D1
  equivalent — you would need Durable Objects or polling. This is the main reason
  not to move the data layer.
- Re-deploy after adding bindings; an existing deployment keeps its old bindings
  until then.

---

## 9. Rollback and operations

- **Rollback code:** Worker → **Deployments** → pick the previous version →
  **Rollback**. Instant, keeps the same URL.
- **Rollback data:** Convex snapshots/backups, unchanged by this hosting setup.
- **Logs:** Worker → **Logs** (live tail) and **Observability** for request
  volume/errors. Static-asset 404s show up here; app errors do not — those are in
  Convex → Logs.
- **Stale bundle reports after a deploy:** the SPA shell is cached briefly by the
  browser. Hashed chunks make this safe to ignore; a hard reload fixes a tab that
  was open across a deploy.
- **Cost:** Workers free plan covers static assets with unlimited requests;
  paid is $5/month for higher limits. Convex billing is unchanged. D1/R2 free
  tiers are generous but unused until step 8.

---

## 10. Checklist

- [ ] `npm run build` passes locally
- [ ] `npx wrangler@4 dev` serves the app and a deep link
- [ ] `npx wrangler@4 deploy` succeeds; `workers.dev` URL works
- [ ] Custom domain active, certificate issued
- [ ] `SITE_URL` + `APP_URL` updated on the Convex deployment
- [ ] Workers Builds connected; a push produces a green build
- [ ] `ops/status` shows `emailGateway.provider: sendbyte`
- [ ] Sign-in, booking and push all still work from the new origin
