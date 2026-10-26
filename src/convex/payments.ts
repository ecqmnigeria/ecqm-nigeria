import { v } from "convex/values";
import { action, internalAction, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { getAuthUserId } from "@convex-dev/auth/server";

/**
 * MTN MoMo (Collections API) top-ups.
 *
 * Flow:
 *   1. wallet.startTopUp creates a pending intent with a UUID reference.
 *   2. requestTopUp asks MoMo to collect the money from the payer's number.
 *   3. The driver approves the prompt on their phone. Money lands either via
 *      the MoMo callback (POST /api/momo/callback) or the driver tapping
 *      "I've paid — check" — both paths run verifyReference, which asks MoMo
 *      for the authoritative status and only then credits the wallet.
 *   4. wallet.settleTopUp is idempotent, so a callback that arrives twice (or
 *      after a manual check) can never double-credit.
 *
 * Required keys (Keys tab / environment): MOMO_SUBSCRIPTION_KEY,
 * MOMO_API_USER, MOMO_API_KEY. Optional: MOMO_API_BASE_URL (defaults to the
 * sandbox host), MOMO_TARGET_ENVIRONMENT (default "sandbox"), MOMO_CURRENCY
 * (default "NGN"), MOMO_CALLBACK_URL.
 */

type Intent = {
  reference: string;
  userId: string;
  amount: number;
  coins: number;
  msisdn: string;
  status: string;
};

type MomoConfig = {
  base: string;
  subscriptionKey: string;
  apiUser: string;
  apiKey: string;
  targetEnv: string;
  currency: string;
};

function momoConfig(): MomoConfig | null {
  const subscriptionKey = process.env.MOMO_SUBSCRIPTION_KEY;
  const apiUser = process.env.MOMO_API_USER;
  const apiKey = process.env.MOMO_API_KEY;
  if (!subscriptionKey || !apiUser || !apiKey) return null;
  return {
    base: (process.env.MOMO_API_BASE_URL ?? "https://sandbox.momodeveloper.mtn.com")
      .replace(/\/+$/, ""),
    subscriptionKey,
    apiUser,
    apiKey,
    targetEnv: process.env.MOMO_TARGET_ENVIRONMENT ?? "sandbox",
    currency: process.env.MOMO_CURRENCY ?? "NGN",
  };
}

const BASE64 =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** ASCII-safe base64 for the Basic auth header (avoids a Buffer dependency). */
function base64(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 3) {
    const c1 = input.charCodeAt(i);
    const hasC2 = i + 1 < input.length;
    const hasC3 = i + 2 < input.length;
    const c2 = hasC2 ? input.charCodeAt(i + 1) : 0;
    const c3 = hasC3 ? input.charCodeAt(i + 2) : 0;
    out += BASE64.charAt(c1 >> 2);
    out += BASE64.charAt(((c1 & 3) << 4) | (c2 >> 4));
    out += hasC2 ? BASE64.charAt(((c2 & 15) << 2) | (c3 >> 6)) : "=";
    out += hasC3 ? BASE64.charAt(c3 & 63) : "=";
  }
  return out;
}

async function momoToken(cfg: MomoConfig): Promise<string> {
  const res = await fetch(`${cfg.base}/collection/token/`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${base64(`${cfg.apiUser}:${cfg.apiKey}`)}`,
      "Ocp-Apim-Subscription-Key": cfg.subscriptionKey,
    },
  });
  if (!res.ok) {
    throw new Error(
      `MoMo authentication failed (${res.status}). Check MOMO_API_USER / MOMO_API_KEY / MOMO_SUBSCRIPTION_KEY.`,
    );
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new Error("MoMo did not return an access token — check the API keys.");
  }
  return data.access_token;
}

export const loadIntent = internalQuery({
  args: { reference: v.string() },
  handler: async (ctx, args): Promise<Intent | null> => {
    const intent = await ctx.db
      .query("paymentIntents")
      .withIndex("by_reference", (q) => q.eq("reference", args.reference))
      .first();
    if (!intent) return null;
    return {
      reference: intent.reference,
      userId: intent.userId,
      amount: intent.amount,
      coins: intent.coins,
      msisdn: intent.msisdn,
      status: intent.status,
    };
  },
});

/**
 * Ask MoMo to collect the payment. Throws a plain-language error the UI shows
 * when mobile money isn't configured yet or the request is rejected.
 */
export const requestTopUp = action({
  args: { reference: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Sign in to top up your wallet.");
    const intent = await ctx.runQuery(internal.payments.loadIntent, {
      reference: args.reference,
    });
    if (!intent || intent.userId !== userId) {
      throw new Error("That top-up attempt could not be found.");
    }
    if (intent.status === "paid") return { ok: true, alreadyPaid: true };

    const cfg = momoConfig();
    if (!cfg) {
      throw new Error(
        "Mobile money isn't connected yet. Ask the station operator to credit your wallet — card/mobile-money keys have not been added to this deployment.",
      );
    }

    const token = await momoToken(cfg);
    const res = await fetch(`${cfg.base}/collection/v1_0/requesttopay`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "X-Reference-Id": intent.reference,
        "X-Target-Environment": cfg.targetEnv,
        "Ocp-Apim-Subscription-Key": cfg.subscriptionKey,
        "Content-Type": "application/json",
        ...(process.env.MOMO_CALLBACK_URL
          ? { "X-Callback-Url": process.env.MOMO_CALLBACK_URL }
          : {}),
      },
      body: JSON.stringify({
        amount: String(Math.round(intent.amount)),
        currency: cfg.currency,
        externalId: intent.reference,
        payer: { partyIdType: "MSISDN", partyId: intent.msisdn },
        payerMessage: `ECQM ${intent.coins} charge coins`,
        payeeNote: `ECQM wallet top-up ${intent.reference}`,
      }),
    });

    if (res.status === 202) return { ok: true, pending: true };

    const detail = await res.text().catch(() => "");
    if (res.status >= 400 && res.status < 500) {
      // Permanent rejection (bad number, duplicate reference, wrong currency).
      await ctx.runMutation(internal.wallet.failTopUp, {
        reference: intent.reference,
        reason: `MoMo rejected the request (${res.status}) ${detail.slice(0, 200)}`,
      });
    }
    throw new Error(
      `MoMo could not start the payment (${res.status}). ${detail.slice(0, 200)}`,
    );
  },
});

/** Ask MoMo for the authoritative status and credit the wallet on SUCCESSFUL. */
type Settlement =
  | {
      settle: (intent: Intent, providerTxn?: string) => Promise<{ coins: number }>;
      fail: (reference: string, reason: string) => Promise<void>;
    }
  | null;

type VerifyResult = {
  status: "paid" | "pending" | "failed" | "unconfigured";
  credited?: number;
};

async function verifyReference(
  intent: Intent,
  settlement: Settlement,
): Promise<VerifyResult> {
  if (intent.status === "paid") return { status: "paid" };
  const cfg = momoConfig();
  if (!cfg || !settlement) return { status: "unconfigured" };

  const token = await momoToken(cfg);
  const res = await fetch(
    `${cfg.base}/collection/v1_0/requesttopay/${intent.reference}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "X-Target-Environment": cfg.targetEnv,
        "Ocp-Apim-Subscription-Key": cfg.subscriptionKey,
      },
    },
  );
  if (!res.ok) {
    // MoMo keeps requests for a while; 404 here usually means "not seen yet".
    return { status: "pending" };
  }
  const data = (await res.json()) as {
    status?: string;
    amount?: string | number;
    financialTransactionId?: string;
    reason?: string;
  };
  const status = (data.status ?? "").toUpperCase();
  if (status === "SUCCESSFUL") {
    const amount = Number(data.amount);
    if (Number.isFinite(amount) && Math.round(amount) !== Math.round(intent.amount)) {
      // Never credit a mismatched collection — surface it instead.
      return { status: "pending" };
    }
    const result = await settlement.settle(intent, data.financialTransactionId);
    return { status: "paid", credited: result.coins };
  }
  if (status === "FAILED" || status === "REJECTED" || status === "TIMEOUT") {
    await settlement.fail(intent.reference, data.reason ?? `MoMo reported ${status}`);
    return { status: "failed" };
  }
  return { status: "pending" };
}

/**
 * Driver-triggered check ("I've paid — check now"). Authorised against the
 * intent's owner so one driver can never settle another driver's payment.
 */
export const checkTopUp = action({
  args: { reference: v.string() },
  handler: async (ctx, args): Promise<VerifyResult> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Sign in to check your payment.");
    const intent: Intent | null = await ctx.runQuery(
      internal.payments.loadIntent,
      { reference: args.reference },
    );
    if (!intent || intent.userId !== userId) {
      throw new Error("That top-up attempt could not be found.");
    }
    return await verifyReference(intent, {
      settle: async (i: Intent, providerTxn?: string) =>
        await ctx.runMutation(internal.wallet.settleTopUp, {
          reference: i.reference,
          ...(providerTxn ? { providerTxn } : {}),
        }),
      fail: async (reference: string, reason: string) => {
        await ctx.runMutation(internal.wallet.failTopUp, { reference, reason });
      },
    });
  },
});

/**
 * MoMo callback handler target (POST /api/momo/callback). The callback body
 * only names the reference — the credit decision still comes from MoMo's own
 * status endpoint, so a forged callback can't mint coins.
 */
export const verifyTopUp = internalAction({
  args: { reference: v.string() },
  handler: async (ctx, args): Promise<VerifyResult | { status: "unknown" }> => {
    const intent: Intent | null = await ctx.runQuery(
      internal.payments.loadIntent,
      { reference: args.reference },
    );
    if (!intent) return { status: "unknown" };
    return await verifyReference(intent, {
      settle: async (i: Intent, providerTxn?: string) =>
        await ctx.runMutation(internal.wallet.settleTopUp, {
          reference: i.reference,
          ...(providerTxn ? { providerTxn } : {}),
        }),
      fail: async (reference: string, reason: string) => {
        await ctx.runMutation(internal.wallet.failTopUp, { reference, reason });
      },
    });
  },
});
