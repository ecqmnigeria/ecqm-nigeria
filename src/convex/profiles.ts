import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireUserId } from "./helpers";
import { notifyUser } from "./bookingCore";

/** The signed-in user's profile. */
export const myProfile = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const u = await ctx.db.get(userId);
    if (!u) return null;
    return {
      name: u.name ?? "",
      email: u.email ?? "",
      phone: u.phone ?? "",
      vehicleReg: u.vehicleReg ?? "",
      profileComplete: u.profileComplete ?? false,
      role: u.role ?? "user",
    };
  },
});

/**
 * Create/update profile. The first save (profileComplete was falsy) marks the
 * profile complete and sends the welcome email — the "account created" moment.
 */
export const saveProfile = mutation({
  args: {
    name: v.string(),
    phone: v.string(),
    vehicleReg: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const user = await ctx.db.get(userId);
    if (!user) throw new Error("Account not found.");

    const name = args.name.trim();
    const phone = args.phone.trim();
    const vehicleReg = args.vehicleReg.trim().toUpperCase();

    if (name.length < 2) throw new Error("Please enter your full name.");
    if (!/^[+()\-\s\d]{7,20}$/.test(phone)) {
      throw new Error("Please enter a valid phone number.");
    }
    if (vehicleReg.length < 2) {
      throw new Error("Please enter your vehicle registration number.");
    }

    const wasComplete = user.profileComplete === true;
    await ctx.db.patch(userId, {
      name,
      phone,
      vehicleReg,
      profileComplete: true,
    });

    if (!wasComplete) {
      const settingsRow = await ctx.db.query("businessSettings").first();
      await notifyUser(ctx, {
        userId,
        type: "welcome",
        title: "Welcome to ECQM EV Charging",
        message: `Welcome aboard, ${name}! Your charging account is ready.`,
        payload: {
          name,
          chargeMinutes: String(settingsRow?.slotDurationMinutes ?? 45),
        },
      });
    }
    return { ok: true };
  },
});
