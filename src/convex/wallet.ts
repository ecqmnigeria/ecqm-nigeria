import { v } from "convex/values";
import {
  QueryCtx,
  MutationCtx,
  internalMutation,
  mutation,
  query,
} from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import {
  ensureSettings,
  getSettingsOrDefault,
  requirePermission,
  requireUserId,
} from "./helpers";
import { PERMISSIONS } from "./rbac";
import {
  clampSessionMinutes,
  estimateSessionCoins,
  pricingFrom,
  round2,
} from "./util";
import { notifyUser } from "./bookingCore";

/**
 * Pay-as-you-go charging wallet.
 *
 * Drivers buy "charge coins" with mobile money (MTN MoMo), coins are spent per
 * delivered kWh, and overtime past the move-EV deadline is billed per minute.
 * When the coin balance runs out the rest is recorded as debt, which the next
 * top-up clears automatically before any coins land in the balance.
 *
 * The wallet is also the duplicate-account guard: a mobile-money number can be
 * bound to exactly one account, and profile phone/vehicle registration are
 * checked for uniqueness (see profiles.saveProfile), so a driver can't open a
 * fresh account to walk away from an unpaid balance.
 */

export type WalletDoc = Doc<"walletAccounts">;

/** Normalise a mobile number to digits so +234 803… and 0803… compare equal. */
export function normaliseMsisdn(input: string): string {
  const digits = input.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) {
    return `234${digits.slice(1)}`;
  }
  if (digits.length < 9 || digits.length > 15) {
    throw new Error(
      "Enter a valid mobile money number, e.g. 0803 123 4567 or +234 803 123 4567.",
    );
  }
  return digits;
}

/** Display form: 2348031234567 → "0803 123 4567". */
export function displayMsisdn(msisdn: string): string {
  const local = msisdn.startsWith("234") ? `0${msisdn.slice(3)}` : msisdn;
  if (local.length === 11) return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
  return local;
}

export async function getWallet(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
): Promise<WalletDoc | null> {
  return await ctx.db
    .query("walletAccounts")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .first();
}

export async function ensureWallet(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<WalletDoc> {
  const existing = await getWallet(ctx, userId);
  if (existing) return existing;
  const now = Date.now();
  const id = await ctx.db.insert("walletAccounts", {
    userId,
    coins: 0,
    debtCoins: 0,
    createdAt: now,
    updatedAt: now,
  });
  return (await ctx.db.get(id))!;
}

/**
 * Charge an account. Coins are taken from the balance while there is any
 * left; everything beyond that is recorded as debt (never silently dropped).
 * Returns the split so callers can tell the driver exactly what happened.
 */
export async function chargeWallet(
  ctx: MutationCtx,
  args: {
    userId: Id<"users">;
    coins: number;
    kind: "session" | "overtime";
    description: string;
    bookingId?: Id<"bookings">;
    kwh?: number;
    minutes?: number;
  },
): Promise<{ charged: number; paid: number; debtAdded: number; coins: number; debtCoins: number }> {
  const charged = Math.max(0, Math.round(args.coins));
  const wallet = await ensureWallet(ctx, args.userId);
  if (charged === 0) {
    return {
      charged: 0,
      paid: 0,
      debtAdded: 0,
      coins: wallet.coins,
      debtCoins: wallet.debtCoins,
    };
  }
  const paid = Math.min(wallet.coins, charged);
  const debtAdded = charged - paid;
  const now = Date.now();
  await ctx.db.patch(wallet._id, {
    coins: wallet.coins - paid,
    debtCoins: wallet.debtCoins + debtAdded,
    updatedAt: now,
  });
  await ctx.db.insert("walletTransactions", {
    userId: args.userId,
    kind: args.kind,
    coins: -paid,
    debtCoins: debtAdded,
    balanceAfter: wallet.coins - paid,
    debtAfter: wallet.debtCoins + debtAdded,
    description: args.description,
    bookingId: args.bookingId,
    kwh: args.kwh,
    minutes: args.minutes,
    createdAt: now,
  });
  return {
    charged,
    paid,
    debtAdded,
    coins: wallet.coins - paid,
    debtCoins: wallet.debtCoins + debtAdded,
  };
}

/**
 * Bill the energy a session actually delivered: charger power × charging
 * time, at the admin's coins-per-kWh rate. Used by the lifecycle sweep when a
 * session reaches full charge, by the admin's "mark fully charged" action and
 * when a session is cancelled mid-charge — so no charging time is ever free.
 */
export async function chargeSessionEnergy(
  ctx: MutationCtx,
  args: {
    userId: Id<"users">;
    bookingId: Id<"bookings">;
    gunLabel: string;
    startedAt: number;
    endedAt: number;
  },
): Promise<{
  kwh: number;
  coins: number;
  paid: number;
  debtAdded: number;
  coinsLeft: number;
  debt: number;
}> {
  const pricing = pricingFrom(await ensureSettings(ctx));
  const elapsedMs = Math.max(0, args.endedAt - args.startedAt);
  const kwh = round2((pricing.chargerPowerKw * elapsedMs) / 3_600_000);
  const coins = Math.round(kwh * pricing.coinsPerKwh);
  const result = await chargeWallet(ctx, {
    userId: args.userId,
    coins,
    kind: "session",
    description: `Charging session at ${args.gunLabel} — ${kwh} kWh`,
    bookingId: args.bookingId,
    kwh,
  });
  return {
    kwh,
    coins,
    paid: result.paid,
    debtAdded: result.debtAdded,
    coinsLeft: result.coins,
    debt: result.debtCoins,
  };
}

/* ---------------- Driver-facing ---------------- */

/** Wallet balance, pricing and the latest movements for the signed-in driver. */
export const myWallet = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const wallet = await getWallet(ctx, userId);
    const settings = await getSettingsOrDefault(ctx);
    const pricing = pricingFrom(settings);
    // The session the wallet quotes is the length a start would actually use,
    // so a settings row predating the current floor can't under-report the cost.
    const sessionMinutes = clampSessionMinutes(settings.slotDurationMinutes);
    const transactions = await ctx.db
      .query("walletTransactions")
      .withIndex("by_user_created", (q) => q.eq("userId", userId))
      .order("desc")
      .take(12);
    return {
      coins: wallet?.coins ?? 0,
      debtCoins: wallet?.debtCoins ?? 0,
      momoMsisdn: wallet?.momoMsisdn ?? null,
      momoMasked: wallet?.momoMsisdn ? displayMsisdn(wallet.momoMsisdn) : null,
      currency: pricing.currency,
      coinPrice: pricing.coinPrice,
      coinsPerKwh: pricing.coinsPerKwh,
      chargerPowerKw: pricing.chargerPowerKw,
      overtimeCoinsPerMinute: pricing.overtimeCoinsPerMinute,
      sessionMinutes,
      sessionCoins: estimateSessionCoins(pricing, sessionMinutes),
      // Whether the automatic MoMo collection API is wired on this deployment.
      // The wallet screen never tells the driver about deployment plumbing —
      // bank transfer is always offered as the fallback.
      paymentProviderReady: Boolean(
        process.env.MOMO_SUBSCRIPTION_KEY &&
          process.env.MOMO_API_USER &&
          process.env.MOMO_API_KEY,
      ),
      // Bank-transfer details for manual funding (proof upload flow).
      transfer: {
        accountName: "ECQM",
        accountNumber: "7062028415",
        bank: "MOMO PSB",
      },
      transactions: transactions.map((t) => ({
        _id: t._id,
        kind: t.kind,
        coins: t.coins,
        debtCoins: t.debtCoins,
        balanceAfter: t.balanceAfter,
        debtAfter: t.debtAfter,
        description: t.description,
        createdAt: t.createdAt,
      })),
    };
  },
});

/**
 * Start a top-up: creates a pending payment intent and returns what to charge.
 * The driver's profile phone is the MoMo number we collect from.
 */
export const startTopUp = mutation({
  args: { coins: v.number() },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const user = await ctx.db.get(userId);
    if (!user) throw new Error("Account not found.");
    if (!user.phone) {
      throw new Error(
        "Add your phone number to your profile first — that's the mobile money number we charge.",
      );
    }
    const coins = Math.round(args.coins);
    if (!Number.isFinite(coins) || coins < 1 || coins > 100_000) {
      throw new Error("Choose between 1 and 100,000 charge coins.");
    }
    const msisdn = normaliseMsisdn(user.phone);
    const pricing = pricingFrom(await getSettingsOrDefault(ctx));

    const wallet = await ensureWallet(ctx, userId);
    if (wallet.momoMsisdn && wallet.momoMsisdn !== msisdn) {
      throw new Error(
        `Top-ups for this account must come from the mobile money number already linked (${displayMsisdn(wallet.momoMsisdn)}). Contact the operator to change it.`,
      );
    }
    const other = await ctx.db
      .query("walletAccounts")
      .withIndex("by_msisdn", (q) => q.eq("momoMsisdn", msisdn))
      .first();
    if (other && other.userId !== userId) {
      throw new Error(
        "That mobile money number is already linked to another Pro-Code Solutions account. One number can only fund one account.",
      );
    }

    const reference = crypto.randomUUID();
    const amount = coins * pricing.coinPrice;
    await ctx.db.insert("paymentIntents", {
      userId,
      reference,
      amount,
      coins,
      msisdn,
      status: "pending",
      provider: "mtn-momo",
      createdAt: Date.now(),
    });
    return {
      reference,
      coins,
      amount,
      currency: pricing.currency,
      msisdn: displayMsisdn(msisdn),
    };
  },
});

/** Status of one of the caller's own top-up attempts (used for polling). */
export const topUpStatus = query({
  args: { reference: v.string() },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const intent = await ctx.db
      .query("paymentIntents")
      .withIndex("by_reference", (q) => q.eq("reference", args.reference))
      .first();
    if (!intent || intent.userId !== userId) return null;
    return {
      reference: intent.reference,
      status: intent.status,
      coins: intent.coins,
      amount: intent.amount,
      failureReason: intent.failureReason ?? null,
    };
  },
});

/* ---------------- Payment settlement (internal) ---------------- */

/**
 * Credit a verified payment exactly once. Safe to call from both the MoMo
 * callback and the driver's poll — the intent's `status` is the guard.
 */
export const settleTopUp = internalMutation({
  args: {
    reference: v.string(),
    providerTxn: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const intent = await ctx.db
      .query("paymentIntents")
      .withIndex("by_reference", (q) => q.eq("reference", args.reference))
      .first();
    if (!intent) throw new Error("Payment reference not found.");
    if (intent.status === "paid") {
      return { ok: true, alreadyPaid: true, coins: 0, debtCleared: 0 };
    }
    if (intent.status === "failed") {
      throw new Error("That payment attempt failed — start a new top-up.");
    }

    const wallet = await ensureWallet(ctx, intent.userId);
    if (wallet.momoMsisdn && wallet.momoMsisdn !== intent.msisdn) {
      throw new Error(
        "This payment came from a different mobile money number than the one linked to the account.",
      );
    }
    if (!wallet.momoMsisdn) {
      const other = await ctx.db
        .query("walletAccounts")
        .withIndex("by_msisdn", (q) => q.eq("momoMsisdn", intent.msisdn))
        .first();
      if (other && other.userId !== intent.userId) {
        throw new Error(
          "That mobile money number is already linked to another Pro-Code Solutions account.",
        );
      }
      await ctx.db.patch(wallet._id, {
        momoMsisdn: intent.msisdn,
        updatedAt: Date.now(),
      });
    }

    const fresh = (await ctx.db.get(wallet._id))!;
    const now = Date.now();
    // Debt first: money the driver already owes is cleared before any new
    // coins land in the spendable balance.
    const debtCleared = Math.min(fresh.debtCoins, intent.coins);
    const coinsAfter = fresh.coins + intent.coins - debtCleared;
    const debtAfter = fresh.debtCoins - debtCleared;
    await ctx.db.patch(fresh._id, {
      coins: coinsAfter,
      debtCoins: debtAfter,
      updatedAt: now,
    });
    await ctx.db.insert("walletTransactions", {
      userId: intent.userId,
      kind: "topup",
      coins: intent.coins,
      debtCoins: 0,
      balanceAfter: fresh.coins + intent.coins,
      debtAfter: fresh.debtCoins,
      description: `Top-up of ${intent.coins} charge coins (${intent.amount.toLocaleString("en-NG")} paid by mobile money)`,
      reference: intent.reference,
      createdAt: now,
    });
    if (debtCleared > 0) {
      await ctx.db.insert("walletTransactions", {
        userId: intent.userId,
        kind: "debt",
        coins: -debtCleared,
        debtCoins: -debtCleared,
        balanceAfter: coinsAfter,
        debtAfter,
        description: `Outstanding balance of ${debtCleared} coins cleared from this top-up`,
        reference: intent.reference,
        createdAt: now,
      });
    }
    await ctx.db.patch(intent._id, {
      status: "paid",
      settledAt: now,
      ...(args.providerTxn ? { providerTxn: args.providerTxn } : {}),
    });
    // Every credit is announced: the driver gets in-app/push/email confirmation
    // the moment money lands, with the amount and the new spendable balance.
    await notifyUser(ctx, {
      userId: intent.userId,
      type: "wallet_funded",
      title: "Wallet funded",
      message: `Your wallet was topped up with ${intent.coins} charge coins — your new balance is ${coinsAfter} coins.${debtCleared > 0 ? ` ${debtCleared} coins of outstanding balance were cleared first.` : ""}`,
      payload: {
        coinsAdded: intent.coins,
        balanceCoins: coinsAfter,
        debtCleared,
      },
    });
    return { ok: true, alreadyPaid: false, coins: intent.coins, debtCleared };
  },
});

/** Mark an attempt failed so a stuck "pending" can't be credited later. */
export const failTopUp = internalMutation({
  args: { reference: v.string(), reason: v.string() },
  handler: async (ctx, args) => {
    const intent = await ctx.db
      .query("paymentIntents")
      .withIndex("by_reference", (q) => q.eq("reference", args.reference))
      .first();
    if (!intent || intent.status === "paid") return;
    await ctx.db.patch(intent._id, {
      status: "failed",
      failureReason: args.reason,
      settledAt: Date.now(),
    });
  },
});

/* ---------------- Admin ---------------- */

/**
 * Credit a driver's wallet by hand — cash payments at the desk, goodwill
 * credit, or fixing a payment that settled outside MoMo.
 */
export const adminCreditWallet = mutation({
  args: {
    email: v.string(),
    coins: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.PAYMENTS_MANAGE);
    const email = args.email.trim().toLowerCase();
    const users = await ctx.db.query("users").collect();
    const user = users.find(
      (u) => (u.email ?? "").trim().toLowerCase() === email,
    );
    if (!user) throw new Error(`No driver found with the email ${args.email}.`);
    const coins = Math.round(args.coins);
    if (!Number.isFinite(coins) || coins === 0) {
      throw new Error("Enter a non-zero number of coins (use a negative number to take coins away).");
    }

    const result = await applyAdminCredit(ctx, {
      userId: user._id,
      coins,
      ...(args.note?.trim() ? { note: args.note.trim() } : {}),
      title: "Wallet credited",
    });
    return { ok: true, coins: result.coins, debtCoins: result.debtCoins };
  },
});

/**
 * Shared credit/debit path for operator money movements: positive coins clear
 * outstanding debt first (exactly like a mobile-money top-up), negative coins
 * reduce the balance and spill into debt rather than going below zero. Used by
 * the admin wallet card and by transfer-proof approvals, so both keep the same
 * ledger shape and the same automatic "wallet funded" notification.
 */
export async function applyAdminCredit(
  ctx: MutationCtx,
  args: {
    userId: Id<"users">;
    coins: number;
    note?: string;
    reference?: string;
    title: string;
  },
): Promise<{ coins: number; debtCoins: number; debtCleared: number }> {
  const wallet = await ensureWallet(ctx, args.userId);
  const now = Date.now();
  const coins = args.coins;
  let coinsAfter = wallet.coins + coins;
  let debtAfter = wallet.debtCoins;
  let debtCleared = 0;
  if (coins > 0) {
    debtCleared = Math.min(debtAfter, coins);
    coinsAfter = wallet.coins + coins - debtCleared;
    debtAfter = Math.max(0, wallet.debtCoins - debtCleared);
    if (debtCleared > 0) {
      await ctx.db.insert("walletTransactions", {
        userId: args.userId,
        kind: "debt",
        coins: -debtCleared,
        debtCoins: -debtCleared,
        balanceAfter: coinsAfter,
        debtAfter,
        description: `Outstanding balance cleared by the operator (${debtCleared} coins)`,
        createdAt: now,
      });
    }
  } else if (coinsAfter < 0) {
    // Don't allow an adjustment to push a balance negative; debt absorbs it.
    debtAfter += -coinsAfter;
    coinsAfter = 0;
  }
  await ctx.db.patch(wallet._id, {
    coins: coinsAfter,
    debtCoins: debtAfter,
    updatedAt: now,
  });
  await ctx.db.insert("walletTransactions", {
    userId: args.userId,
    kind: "adjustment",
    coins,
    debtCoins: debtAfter - wallet.debtCoins,
    balanceAfter: coinsAfter,
    debtAfter,
    description:
      args.note?.trim() ||
      (coins > 0
        ? `Wallet credited by the operator (${coins} coins)`
        : `Wallet adjusted by the operator (${coins} coins)`),
    ...(args.reference ? { reference: args.reference } : {}),
    createdAt: now,
  });
  if (coins > 0) {
    await notifyUser(ctx, {
      userId: args.userId,
      type: "wallet_funded",
      title: args.title,
      message: `Your wallet was credited with ${coins} charge coins — your new balance is ${coinsAfter} coins.${debtCleared > 0 ? ` ${debtCleared} coins of outstanding balance were cleared first.` : ""}`,
      payload: {
        coinsAdded: coins,
        balanceCoins: coinsAfter,
        debtCleared,
        byAdmin: true,
      },
    });
  }
  return { coins: coinsAfter, debtCoins: debtAfter, debtCleared };
}

/** Admin overview of the wallet ledger for one driver. */
export const adminWalletFor = query({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.PAYMENTS_MANAGE);
    const email = args.email.trim().toLowerCase();
    const users = await ctx.db.query("users").collect();
    const user = users.find(
      (u) => (u.email ?? "").trim().toLowerCase() === email,
    );
    if (!user) return null;
    const wallet = await getWallet(ctx, user._id);
    return {
      name: user.name ?? user.email ?? "Driver",
      coins: wallet?.coins ?? 0,
      debtCoins: wallet?.debtCoins ?? 0,
      momoMasked: wallet?.momoMsisdn ? displayMsisdn(wallet.momoMsisdn) : null,
    };
  },
});
