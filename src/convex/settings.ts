import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import { requireAdminId, requireUserId, getSettingsOrDefault, ensureSettings } from "./helpers";

/** Get business settings (any signed-in user). */
export const get = query({
  args: {},
  handler: async (ctx) => {
    await requireUserId(ctx);
    return await getSettingsOrDefault(ctx);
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
  },
  handler: async (ctx, args) => {
    await requireAdminId(ctx);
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
      if (args.slotDurationMinutes < 10 || args.slotDurationMinutes > 240) {
        throw new Error("Slot duration must be between 10 and 240 minutes.");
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
