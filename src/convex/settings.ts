import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import {
  ensureSettings,
  getSettingsOrDefault,
  requirePermission,
  requireUserId,
} from "./helpers";
import { PERMISSIONS } from "./rbac";
import { MIN_DRIVER_SESSION_MINUTES, pricingFrom } from "./util";

/**
 * Get business settings (any signed-in user). Pricing fields are always
 * concrete numbers: rows created before pay-as-you-go existed fall back to
 * the documented defaults instead of `undefined`.
 */
export const get = query({
  args: {},
  handler: async (ctx) => {
    await requireUserId(ctx);
    const s = await getSettingsOrDefault(ctx);
    return { ...s, ...pricingFrom(s) };
  },
});

/** Public-safe settings used by the booking screen. */
export const getPublic = query({
  args: {},
  handler: async (ctx) => {
    const s = await getSettingsOrDefault(ctx);
    return {
      openingTime: s.openingTime,
      closingTime: s.closingTime,
      slotDurationMinutes: s.slotDurationMinutes,
      maxQueueSize: s.maxQueueSize,
      maxBookingDurationMinutes: s.maxBookingDurationMinutes,
      ...pricingFrom(s),
    };
  },
});

export const update = mutation({
  args: {
    openingTime: v.optional(v.string()),
    closingTime: v.optional(v.string()),
    slotDurationMinutes: v.optional(v.number()),
    maxQueueSize: v.optional(v.number()),
    maxBookingDurationMinutes: v.optional(v.number()),
    emailNotifications: v.optional(v.boolean()),
    pushNotifications: v.optional(v.boolean()),
    currency: v.optional(v.string()),
    coinPrice: v.optional(v.number()),
    coinsPerKwh: v.optional(v.number()),
    chargerPowerKw: v.optional(v.number()),
    overtimeCoinsPerMinute: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, PERMISSIONS.SETTINGS_MANAGE);
    const s = await ensureSettings(ctx);

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (args.openingTime !== undefined) {
      if (!/^\d{2}:\d{2}$/.test(args.openingTime)) {
        throw new Error("Opening time must be in HH:MM format.");
      }
      patch.openingTime = args.openingTime;
    }
    if (args.closingTime !== undefined) {
      if (!/^\d{2}:\d{2}$/.test(args.closingTime)) {
        throw new Error("Closing time must be in HH:MM format.");
      }
      patch.closingTime = args.closingTime;
    }
    if (args.slotDurationMinutes !== undefined) {
      // The slot length is also the default session length, and no driver may
      // charge for less than MIN_DRIVER_SESSION_MINUTES — a shorter grid would
      // create windows nobody could ever use.
      if (
        args.slotDurationMinutes < MIN_DRIVER_SESSION_MINUTES ||
        args.slotDurationMinutes > 240
      ) {
        throw new Error(
          `Slot duration must be between ${MIN_DRIVER_SESSION_MINUTES} and 240 minutes.`,
        );
      }
      patch.slotDurationMinutes = args.slotDurationMinutes;
    }
    if (args.maxQueueSize !== undefined) {
      if (args.maxQueueSize < 1 || args.maxQueueSize > 100) {
        throw new Error("Max queue size must be between 1 and 100.");
      }
      patch.maxQueueSize = args.maxQueueSize;
    }
    if (args.maxBookingDurationMinutes !== undefined) {
      if (
        args.maxBookingDurationMinutes < 10 ||
        args.maxBookingDurationMinutes > 480
      ) {
        throw new Error("Max booking duration must be between 10 and 480 minutes.");
      }
      patch.maxBookingDurationMinutes = args.maxBookingDurationMinutes;
    }
    if (args.emailNotifications !== undefined) {
      patch.emailNotifications = args.emailNotifications;
    }
    if (args.pushNotifications !== undefined) {
      patch.pushNotifications = args.pushNotifications;
    }
    if (args.currency !== undefined) {
      const currency = args.currency.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(currency)) {
        throw new Error("Currency must be a 3-letter code, e.g. NGN.");
      }
      patch.currency = currency;
    }
    if (args.coinPrice !== undefined) {
      if (args.coinPrice < 1 || args.coinPrice > 100_000) {
        throw new Error("Coin price must be between 1 and 100,000.");
      }
      patch.coinPrice = Math.round(args.coinPrice);
    }
    if (args.coinsPerKwh !== undefined) {
      if (args.coinsPerKwh <= 0 || args.coinsPerKwh > 1_000) {
        throw new Error("Coins per kWh must be between 0 and 1,000.");
      }
      patch.coinsPerKwh = args.coinsPerKwh;
    }
    if (args.chargerPowerKw !== undefined) {
      if (args.chargerPowerKw <= 0 || args.chargerPowerKw > 350) {
        throw new Error("Charger power must be between 0 and 350 kW.");
      }
      patch.chargerPowerKw = args.chargerPowerKw;
    }
    if (args.overtimeCoinsPerMinute !== undefined) {
      if (
        args.overtimeCoinsPerMinute < 0 ||
        args.overtimeCoinsPerMinute > 1_000
      ) {
        throw new Error("Overtime rate must be between 0 and 1,000 coins per minute.");
      }
      patch.overtimeCoinsPerMinute = Math.round(args.overtimeCoinsPerMinute);
    }

    const opening = (patch.openingTime as string | undefined) ?? s.openingTime;
    const closing = (patch.closingTime as string | undefined) ?? s.closingTime;
    if (opening >= closing) {
      throw new Error("Closing time must be after opening time.");
    }

    await ctx.db.patch(s._id, patch);

    // The station/gun layout lives in STATION_DEFS (roleBootstrap.ts) and is
    // converged idempotently by ensureBootstrap — the number of bays is no
    // longer a free-form admin setting.

    return await getSettingsOrDefault(ctx);
  },
});
