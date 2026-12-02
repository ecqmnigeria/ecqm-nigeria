import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { auth } from "./auth";

const http = httpRouter();

auth.addHttpRoutes(http);

/**
 * Public, read-only lifecycle diagnostics: GET /api/ops/status
 *
 * Backed by the internal query `opsStatus.build` (see opsStatus.ts). Returns
 * plain JSON with no private data — no booking ids, no emails, no user names:
 *   - sweptAt / sweepLagSeconds / sweepStale: when the lifecycle sweep last
 *     ran; anything beyond ~90 s means the schedule is stuck;
 *   - bays: total / available / occupied / maintenance;
 *   - queue: waiting count today, when the next driver's turn projects, what
 *     is blocking bay release (e.g. an overstay), and whether the waiting
 *     drivers have had their "turn soon" heads-up;
 *   - notifications: 24 h sent / failed / pending counts for exactly the four
 *     event types that were reported missing (your_turn, queue_update,
 *     turn_soon, admin_escalation);
 *   - emailGateway: whether the built-in email gateway is configured, the
 *     From address, and the last-known error, if any.
 *
 * Exposed over HTTP because every Convex function is auth-guarded: the
 * published site's deployment can be verified with a plain
 * `curl https://<deployment>.convex.site/api/ops/status` — it answers who the
 * sweep thinks is next and whether the four "never arrived" notifications
 * were actually sent there.
 */
const opsStatusAction = httpAction(async (ctx) => {
  const now = Date.now();
  let body: string;
  try {
    const snapshot = await ctx.runQuery(internal.opsStatus.build, { now });
    body = JSON.stringify({
      ...snapshot,
      generatedAt: new Date(now).toISOString(),
    });
  } catch (err) {
    body = JSON.stringify({
      error: err instanceof Error ? err.message : "status build failed",
      generatedAt: new Date(now).toISOString(),
    });
  }
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      // It's a liveness probe — never cache it.
      "cache-control": "no-store",
      // The ops console and curl may read it from any origin. It exposes no
      // personal data (a deliberately narrowed snapshot), so a CORS open
      // read is safe.
      "access-control-allow-origin": "*",
    },
  });
});

const OPTIONS = {
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "Content-Type",
} as const;

const opsStatusPreflight = httpAction(async () => new Response(null, { status: 204, headers: OPTIONS }));

http.route({ path: "/api/ops/status", method: "GET", handler: opsStatusAction });
http.route({ path: "/api/ops/status", method: "OPTIONS", handler: opsStatusPreflight });

/**
 * MTN MoMo payment callback: POST /api/momo/callback
 *
 * MoMo posts `{ referenceId, status, ... }` when a Request-to-Pay settles. The
 * body is only used to learn WHICH attempt finished — the wallet is credited
 * from MoMo's own status endpoint inside `payments.verifyTopUp`, so a forged
 * or replayed callback can never create coins. Safe to point
 * MOMO_CALLBACK_URL at this path; the driver's "I've paid — check" button
 * covers deployments that can't receive callbacks.
 */
const momoCallback = httpAction(async (ctx, req) => {
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    });

  let reference = new URL(req.url).searchParams.get("reference") ?? "";
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const candidate =
      body.referenceId ?? body.externalId ?? body.reference ?? null;
    if (typeof candidate === "string" && candidate) reference = candidate;
  } catch {
    // Non-JSON callback: the query string is the only reference we have.
  }
  if (!reference) return reply({ ok: false, error: "missing reference" }, 400);
  try {
    const result = await ctx.runAction(internal.payments.verifyTopUp, {
      reference,
    });
    return reply({ ok: true, ...result });
  } catch (err) {
    return reply(
      { ok: false, error: err instanceof Error ? err.message : "verification failed" },
      500,
    );
  }
});

const momoCallbackPing = httpAction(async () =>
  new Response(JSON.stringify({ ok: true, service: "Pro-Code Solutions MoMo callback" }), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8" },
  }),
);

http.route({ path: "/api/momo/callback", method: "POST", handler: momoCallback });
http.route({ path: "/api/momo/callback", method: "GET", handler: momoCallbackPing });

export default http;
