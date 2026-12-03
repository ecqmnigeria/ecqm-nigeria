import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireUserId } from "./helpers";
import { notifyUser } from "./bookingCore";
import { displayMsisdn, normaliseMsisdn } from "./wallet";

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
    // One mobile-money number == one wallet == one driver. Rejecting a phone
    // that is already in use (even by a closed account) is what stops a driver
    // from opening a second account to dodge unpaid charging debt.
    const phoneKey = normaliseMsisdn(phone);
    if (vehicleReg.length < 2) {
      throw new Error("Please enter your vehicle registration number.");
    }
    const regKey = vehicleReg.replace(/[^A-Z0-9]/g, "");

    const others = (await ctx.db.query("users").collect()).filter(
      (u) => u._id !== userId,
    );
    const samePhone = others.find((u) => {
      if (!u.phone) return false;
      try {
        return normaliseMsisdn(u.phone) === phoneKey;
      } catch {
        return false;
      }
    });
    if (samePhone) {
      throw new Error(
        samePhone.deletedAt !== undefined
          ? `The number ${displayMsisdn(phoneKey)} belongs to a closed Pro-Code Solutions account. Contact the operator before registering again.`
          : `The number ${displayMsisdn(phoneKey)} is already registered to another Pro-Code Solutions account. One phone number can only be used on one account.`,
      );
    }
    // Same mailbox, different spelling: dots and +tags don't make a new
    // person, so "jo.doe+carpool@gmail.com" can't fund a second account.
    const emailKey = (address: string) => {
      const [local = "", domain = ""] = address.toLowerCase().trim().split("@");
      return `${local.split("+")[0].replace(/\./g, "")}@${domain}`;
    };
    const myEmailKey = user.email ? emailKey(user.email) : "";
    const sameEmail = myEmailKey
      ? others.find(
          (u) => u.email !== undefined && emailKey(u.email) === myEmailKey,
        )
      : undefined;
    if (sameEmail) {
      throw new Error(
        "A Pro-Code Solutions account already exists for this email address. One driver, one account — sign in with that address instead.",
      );
    }
    const sameVehicle = others.find(
      (u) => (u.vehicleReg ?? "").replace(/[^A-Z0-9]/g, "") === regKey,
    );
    if (sameVehicle) {
      throw new Error(
        sameVehicle.deletedAt !== undefined
          ? `Vehicle ${vehicleReg} is linked to a closed Pro-Code Solutions account. Contact the operator before registering it again.`
          : `Vehicle ${vehicleReg} is already registered to another Pro-Code Solutions account.`,
      );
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
        title: "Welcome to Pro-Code Solutions EV Charging",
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
