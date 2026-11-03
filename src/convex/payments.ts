import { v } from "convex/values";
import {
  action,
  internalAction,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ensureSettings, requireAdminId, requireUserId } from "./helpers";
import { applyAdminCredit } from "./wallet";
import { notifyUser } from "./bookingCore";
import { pricingFrom, todayKey } from "./util";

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

/* ---------------- Bank transfer + proof of payment ---------------- */

/**
 * Where drivers send a manual transfer while the MoMo collection API is being
 * onboarded. Single source of truth so the wallet screen and the emails can
 * never disagree about the account.
 */
export const TRANSFER_ACCOUNT = {
  accountName: "ECQM",
  accountNumber: "7062028415",
  bank: "MOMO PSB",
} as const;

/** Signed upload URL for a payment receipt (image or PDF). */
export const proofUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireUserId(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * The driver says "I transferred money to the ECQM MoMo account" and attaches
 * the receipt. Nothing is credited here — the request lands in the admin's
 * payments queue for review.
 */
export const submitTransferProof = mutation({
  args: {
    coins: v.number(),
    reference: v.optional(v.string()),
    storageId: v.id("_storage"),
    fileName: v.optional(v.string()),
    contentType: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const coins = Math.round(args.coins);
    if (!Number.isFinite(coins) || coins < 1 || coins > 100_000) {
      throw new Error("Choose between 1 and 100,000 charge coins.");
    }
    // The reference is optional: the uploaded receipt is the evidence, and
    // some bank/MoMo receipts don't print a usable reference at all.
    const reference = (args.reference ?? "").trim();
    const settings = await ensureSettings(ctx);
    const pricing = pricingFrom(settings);
    const now = Date.now();
    const proofId = await ctx.db.insert("paymentProofs", {
      userId,
      coins,
      amount: coins * pricing.coinPrice,
      currency: pricing.currency,
      ...(reference ? { reference } : {}),
      ...(args.note?.trim() ? { note: args.note.trim() } : {}),
      storageId: args.storageId,
      ...(args.fileName ? { fileName: args.fileName } : {}),
      ...(args.contentType ? { contentType: args.contentType } : {}),
      status: "pending",
      createdAt: now,
    });

    const user = await ctx.db.get(userId);
    const admins = (await ctx.db.query("users").collect()).filter(
      (u) => u.role === "admin" && u.deletedAt === undefined,
    );
    for (const admin of admins) {
      await notifyUser(ctx, {
        userId: admin._id,
        type: "payment_update",
        title: "Transfer payment to review",
        message: `${user?.name ?? user?.email ?? "A driver"} transferred ${pricing.currency} ${(coins * pricing.coinPrice).toLocaleString("en-NG")} and requested ${coins} charge coins${reference ? ` (ref ${reference})` : ""}. Open the Payments tab to approve or reject it.`,
        payload: {
          userName: user?.name ?? user?.email ?? "the driver",
          coinsAdded: String(coins),
          amount: String(coins * pricing.coinPrice),
          ...(reference ? { reference } : {}),
          status: "pending",
        },
      });
    }
    return { ok: true, proofId };
  },
});

/** The driver's own transfer requests, newest first. */
export const myTransferProofs = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const rows = await ctx.db
      .query("paymentProofs")
      .withIndex("by_user_created", (q) => q.eq("userId", userId))
      .order("desc")
      .take(10);
    return rows.map((p) => ({
      _id: p._id,
      coins: p.coins,
      amount: p.amount,
      currency: p.currency,
      reference: p.reference ?? null,
      status: p.status,
      reviewNote: p.reviewNote ?? null,
      createdAt: p.createdAt,
      reviewedAt: p.reviewedAt ?? null,
    }));
  },
});

/**
 * Admin payments queue: every transfer a driver submitted, with the receipt
 * link, filtered by day (default: today) and/or status.
 */
export const adminPaymentProofs = query({
  args: {
    date: v.optional(v.string()),
    status: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("approved"),
        v.literal("rejected"),
        v.literal("all"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    await requireAdminId(ctx);
    const dateKey = args.date ?? todayKey();
    const status = args.status ?? "all";
    // Read just the requested day from the index instead of every proof the
    // station has ever received.
    const dayStart = Date.parse(`${dateKey}T00:00:00+01:00`);
    const rows = await ctx.db
      .query("paymentProofs")
      .withIndex("by_created", (q) =>
        q.gte("createdAt", dayStart).lt("createdAt", dayStart + 86_400_000),
      )
      .order("desc")
      .take(200);
    const filtered =
      status === "all" ? rows : rows.filter((p) => p.status === status);
    const items = await Promise.all(
      filtered.map(async (p) => {
        const user = await ctx.db.get(p.userId);
        return {
          _id: p._id,
          userName: user?.name ?? user?.email ?? "Driver",
          userEmail: user?.email ?? null,
          userPhone: user?.phone ?? null,
          vehicleReg: user?.vehicleReg ?? null,
          coins: p.coins,
          amount: p.amount,
          currency: p.currency,
          reference: p.reference ?? null,
          note: p.note ?? null,
          status: p.status,
          reviewNote: p.reviewNote ?? null,
          createdAt: p.createdAt,
          reviewedAt: p.reviewedAt ?? null,
          proofUrl: p.storageId ? await ctx.storage.getUrl(p.storageId) : null,
          fileName: p.fileName ?? null,
        };
      }),
    );
    const approvedToday = rows.filter((p) => p.status === "approved");
    return {
      date: dateKey,
      items,
      pendingCount: rows.filter((p) => p.status === "pending").length,
      approvedCount: approvedToday.length,
      approvedAmount: approvedToday.reduce((n, p) => n + p.amount, 0),
      currency: items[0]?.currency ?? "NGN",
    };
  },
});

/**
 * Admin decision on a transfer. Approving credits the wallet through the same
 * debt-first path as every other credit (and sends the driver the automatic
 * "wallet funded" notification); rejecting records why and tells the driver.
 */
export const adminReviewTransferProof = mutation({
  args: {
    proofId: v.id("paymentProofs"),
    approve: v.boolean(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const adminId = await requireAdminId(ctx);
    const proof = await ctx.db.get(args.proofId);
    if (!proof) throw new Error("That payment request could not be found.");
    if (proof.status !== "pending") {
      throw new Error("That payment has already been reviewed.");
    }
    const now = Date.now();
    const note = args.note?.trim();
    if (!args.approve) {
      await ctx.db.patch(proof._id, {
        status: "rejected",
        reviewedAt: now,
        reviewedBy: adminId,
        ...(note ? { reviewNote: note } : {}),
      });
      await notifyUser(ctx, {
        userId: proof.userId,
        type: "payment_update",
        title: "Transfer payment not confirmed",
        message: `We couldn't confirm your transfer of ${proof.currency} ${proof.amount.toLocaleString("en-NG")}${proof.reference ? ` (ref ${proof.reference})` : ""}.${note ? ` Operator note: ${note}.` : ""} Check the details and submit it again, or speak to the station operator.`,
        payload: {
          coinsAdded: "0",
          amount: String(proof.amount),
          ...(proof.reference ? { reference: proof.reference } : {}),
          status: "rejected",
          note: note ?? "",
        },
      });
      return { ok: true, status: "rejected" as const };
    }

    const credited = await applyAdminCredit(ctx, {
      userId: proof.userId,
      coins: proof.coins,
      note:
        note ||
        `Transfer payment approved${proof.reference ? ` (ref ${proof.reference})` : ""}`,
      ...(proof.reference ? { reference: proof.reference } : {}),
      title: "Transfer payment confirmed",
    });
    await ctx.db.patch(proof._id, {
      status: "approved",
      reviewedAt: now,
      reviewedBy: adminId,
      creditedCoins: proof.coins,
      ...(note ? { reviewNote: note } : {}),
    });
    return {
      ok: true,
      status: "approved" as const,
      coins: credited.coins,
      debtCoins: credited.debtCoins,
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
        "The automatic MoMo request isn't available right now. Use \"Pay by transfer\" in the Wallet tab, then upload your receipt — the operator credits your wallet after checking it.",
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
