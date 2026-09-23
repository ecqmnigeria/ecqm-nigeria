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
    stationCount: v.optional(v.number()),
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

    // Adjust the number of charging bays if requested.
    if (args.stationCount !== undefined) {
      if (args.stationCount < 1 || args.stationCount > 20) {
        throw new Error("Station count must be between 1 and 20.");
      }
      const stations = await ctx.db.query("chargingStations").collect();
      const sorted = stations.sort((a, b) => a.orderIndex - b.orderIndex);
      if (args.stationCount > sorted.length) {
        for (let i = sorted.length; i < args.stationCount; i++) {
          await ctx.db.insert("chargingStations", {
            name: `Bay ${i + 1}`,
            status: "available",
            orderIndex: i,
          });
        }
      } else if (args.stationCount < sorted.length) {
        const removable = sorted
          .slice()
          .reverse()
          .filter((st) => st.status !== "occupied");
        const toRemove = sorted.length - args.stationCount;
        if (removable.length < toRemove) {
          throw new Error(
            "Cannot remove bays while EVs are plugged in. Mark them charged first.",
          );
        }
        for (let i = 0; i < toRemove; i++) {
          await ctx.db.delete(removable[i]._id);
        }
      }
    }

    return await getSettingsOrDefault(ctx);
  },
});
