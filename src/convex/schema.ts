import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { Infer, v } from "convex/values";

// default user roles. can add / remove based on the project as needed
export const ROLES = {
  ADMIN: "admin",
  USER: "user",
  MEMBER: "member",
} as const;

export const roleValidator = v.union(
  v.literal(ROLES.ADMIN),
  v.literal(ROLES.USER),
  v.literal(ROLES.MEMBER),
);
export type Role = Infer<typeof roleValidator>;

export const stationStatusValidator = v.union(
  v.literal("available"),
  v.literal("occupied"),
  v.literal("maintenance"),
);
export type StationStatus = Infer<typeof stationStatusValidator>;

export const bookingStatusValidator = v.union(
  v.literal("pending"),
  v.literal("confirmed"),
  v.literal("charging"),
  v.literal("completed"),
  v.literal("cancelled"),
  v.literal("no_show"),
);
export type BookingStatus = Infer<typeof bookingStatusValidator>;

/**
 * Every notification type the app can actually emit. This is the single source
 * of truth: `notificationTypeValidator` is derived from it, and the Admin
 * Dashboard's email-template editor imports it so admins can only override
 * templates for types that will really fire.
 *
 * Note "almost_done" is the ECQM 05/06 ten-minute "charging time up" warning;
 * there is no separate `charging_time_up` type.
 */
export const NOTIFICATION_TYPES = [
  "fully_charged",
  "your_turn",
  "booking_confirmed",
  "reminder",
  "cancelled",
  "queue_update",
  "charging_started",
  "almost_done",
  "admin_escalation",
  "driver_escalation",
  "welcome",
  "turn_soon",
  "wallet_funded",
  "payment_update",
] as const;

export const notificationTypeValidator = v.union(
  ...NOTIFICATION_TYPES.map((t) => v.literal(t)),
);
export type NotificationType = Infer<typeof notificationTypeValidator>;

export const notificationChannelValidator = v.union(
  v.literal("email"),
  v.literal("push"),
);

export const notificationStatusValidator = v.union(
  v.literal("sent"),
  v.literal("failed"),
  v.literal("pending"),
  // Intentionally dropped at delivery time (e.g. the EV was marked as moved
  // between the sweep deciding to escalate and the async dispatch running).
  v.literal("skipped"),
);

const schema = defineSchema(
  {
    // default auth tables using convex auth.
    ...authTables, // do not remove or modify

    // the users table is the default users table that is brought in by the authTables
    users: defineTable({
      name: v.optional(v.string()), // name of the user. do not remove
      image: v.optional(v.string()), // image of the user. do not remove
      email: v.optional(v.string()), // email of the user. do not remove
      emailVerificationTime: v.optional(v.number()), // email verification time. do not remove
      isAnonymous: v.optional(v.boolean()), // is the user anonymous. do not remove

      role: v.optional(roleValidator), // role of the user. do not remove

      // Driver profile (required at signup, editable in profile settings).
      phone: v.optional(v.string()),
      vehicleReg: v.optional(v.string()),
      profileComplete: v.optional(v.boolean()),

      // Soft-delete (trash). Set when an admin moves the user to the trash;
      // purge (hard delete) happens after USER_TRASH_RETENTION_DAYS, or
      // immediately via delete-forever. Null/undefined = active user.
      deletedAt: v.optional(v.number()),

      /** Opaque token for the one-click unsubscribe link in every email.
       *  Generated on first send, never guessable, revocable by clearing it. */
      unsubscribeToken: v.optional(v.string()),
    })
      .index("email", ["email"]) // index for the email. do not remove or modify
      .index("by_unsubscribe_token", ["unsubscribeToken"]),

    // Last known result of each email-OTP send. Production Convex masks ALL
    // thrown-error details (even ConvexError) for unauthenticated callers —
    // the browser only ever saw a generic "Server Error". The auth send path
    // therefore records its outcome here (it has an action ctx) and the
    // sign-in form reads this table to tell the user exactly what happened.
    otpSendStatus: defineTable({
      email: v.string(),
      status: v.string(), // "sent" | "rate_limited" | "failed"
      channel: v.optional(v.string()),
      message: v.optional(v.string()),
      createdAt: v.number(),
    }).index("by_email_time", ["email", "createdAt"]),

    // One row per CHARGING GUN (each gun = one charging slot), e.g. the main
    // site has 6 stations × 2 guns (A/B) → 12 bookable charging points.
    // `name` is the physical station ("Riyom"), `gun` is "A" | "B",
    // `location` is where drivers find it ("GOP/MTN Plaza").
    chargingStations: defineTable({
      name: v.string(), // station name, e.g. "Riyom"
      gun: v.optional(v.string()), // "A" | "B" — one row per charging gun
      location: v.optional(v.string()), // where to plug in, e.g. "GOP/MTN Plaza"
      status: stationStatusValidator,
      currentBookingId: v.optional(v.id("bookings")),
      orderIndex: v.number(),

      // Daily open/close switch driven by the admin ("Mark available" after
      // the physical morning check). Reset by the sweep at close of business,
      // so every gun is unbookable overnight until re-marked the next day.
      adminOpen: v.optional(v.boolean()),
    }).index("by_status", ["status"]),

    bookings: defineTable({
      userId: v.id("users"),
      stationId: v.optional(v.id("chargingStations")),
      bookingDate: v.string(), // "YYYY-MM-DD" (UTC)
      slotStartTime: v.optional(v.number()), // epoch ms; null while queued
      slotEndTime: v.optional(v.number()),
      status: bookingStatusValidator,
      queuePosition: v.optional(v.number()), // null when holding a direct slot
      isQueued: v.boolean(),
      reminded: v.optional(v.boolean()), // 15-min reminder sent
      notifiedFullyCharged: v.optional(v.boolean()),
      notifiedTurn: v.optional(v.boolean()),
      chargingStartedAt: v.optional(v.number()),
      completedAt: v.optional(v.number()),
      graceDeadline: v.optional(v.number()), // move-vehicle deadline after charge
      releasedAt: v.optional(v.number()), // station handed back after completion
      createdAt: v.number(),
      updatedAt: v.number(),

      // Started from the walk-in check-in page (QR at the station) rather
      // than a pre-booked slot. Behaves identically for the sweep lifecycle.
      walkIn: v.optional(v.boolean()),

      // Driver-confirmed charging lifecycle.
      turnAt: v.optional(v.number()), // when this driver was told it's their turn
      readyNotifiedAt: v.optional(v.number()), // 10-min warning sent
      moveReminderSentAt: v.optional(v.number()), // final move-EV reminder (+10 min post-completion)
      escalationSentAt: v.optional(v.number()), // admin escalation after grace
      turnSoonNotifiedAt: v.optional(v.number()), // "10 min to your turn" queue reminder sent

      // Pay-as-you-go ledger for this session. `energyKwh` is the delivered
      // energy derived from charger power × actual charging time, and
      // `coinsCharged` what it cost. Overtime is charged per minute once the
      // move-EV grace has lapsed, whether it came from coins or went to debt.
      energyKwh: v.optional(v.number()),
      coinsCharged: v.optional(v.number()),
      overtimeMinutes: v.optional(v.number()),
      overtimeCoins: v.optional(v.number()),
      overtimeChargedThrough: v.optional(v.number()), // epoch ms already billed
      debtNotifiedAt: v.optional(v.number()), // "wallet empty, now on debt" sent
      settledAt: v.optional(v.number()),

      // Custom session length chosen by the driver at plug-in time (capped at
      // MAX_DRIVER_SESSION_MINUTES). Absent = the admin's default session.
      requestedMinutes: v.optional(v.number()),

      // Move-code gate. Once a session has ended and the EV is still in the
      // gun past the one-minute window, the driver can only clear it with a
      // code the operator generates at the station. Overtime keeps billing
      // until that code is entered (or an admin clears the bay).
      moveCode: v.optional(v.string()),
      moveCodeRequestedAt: v.optional(v.number()),
      moveCodeGeneratedAt: v.optional(v.number()),
    })
      .index("by_date", ["bookingDate"])
      .index("by_user", ["userId"])
      .index("by_status", ["status"])
      .index("by_queue", ["bookingDate", "isQueued", "queuePosition"])
      .index("by_created", ["createdAt"]),

    businessSettings: defineTable({
      openingTime: v.string(), // "HH:MM" UTC
      closingTime: v.string(), // "HH:MM" UTC
      slotDurationMinutes: v.number(),
      maxQueueSize: v.number(),
      maxBookingDurationMinutes: v.number(),
      emailNotifications: v.boolean(),
      pushNotifications: v.boolean(),
      // Pay-as-you-go pricing. Coins are the in-app unit drivers buy with
      // mobile money; a session costs coinsPerKwh per delivered kWh.
      currency: v.optional(v.string()), // "NGN"
      coinPrice: v.optional(v.number()), // price of 1 coin, in `currency`
      coinsPerKwh: v.optional(v.number()),
      chargerPowerKw: v.optional(v.number()), // used to estimate kWh from time
      overtimeCoinsPerMinute: v.optional(v.number()),
      updatedAt: v.number(),
    }),

    /** One wallet per driver. `debtCoins` is unpaid overtime/energy the driver
     *  still owes — cleared automatically on the next top-up. */
    walletAccounts: defineTable({
      userId: v.id("users"),
      coins: v.number(),
      debtCoins: v.number(),
      // Mobile-money number bound on the first successful top-up. One number
      // can only ever fund one account, which is the practical duplicate-
      // account guard for the pay-as-you-go wallet.
      momoMsisdn: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_msisdn", ["momoMsisdn"]),

    /** Immutable wallet ledger: every coin movement with its running balance. */
    walletTransactions: defineTable({
      userId: v.id("users"),
      kind: v.union(
        v.literal("topup"),
        v.literal("session"),
        v.literal("overtime"),
        v.literal("debt"),
        v.literal("adjustment"),
      ),
      coins: v.number(), // signed change to the coin balance
      debtCoins: v.number(), // signed change to the debt balance
      balanceAfter: v.number(),
      debtAfter: v.number(),
      description: v.string(),
      reference: v.optional(v.string()),
      bookingId: v.optional(v.id("bookings")),
      kwh: v.optional(v.number()),
      minutes: v.optional(v.number()),
      createdAt: v.number(),
    })
      .index("by_user_created", ["userId", "createdAt"])
      .index("by_reference", ["reference"]),

    /**
     * A bank-transfer payment the driver claims to have made, with the
     * receipt/proof screenshot attached. Nothing is credited until an admin
     * reviews it; the receipt file lives in Convex storage.
     */
    paymentProofs: defineTable({
      userId: v.id("users"),
      coins: v.number(), // charge coins requested
      amount: v.number(), // amount transferred, in `currency`
      currency: v.string(),
      reference: v.optional(v.string()), // bank/app transaction reference (optional)
      note: v.optional(v.string()),
      storageId: v.optional(v.id("_storage")), // uploaded receipt
      fileName: v.optional(v.string()),
      contentType: v.optional(v.string()),
      status: v.union(
        v.literal("pending"),
        v.literal("approved"),
        v.literal("rejected"),
      ),
      reviewedAt: v.optional(v.number()),
      reviewedBy: v.optional(v.id("users")),
      reviewNote: v.optional(v.string()),
      creditedCoins: v.optional(v.number()),
      createdAt: v.number(),
    })
      .index("by_user_created", ["userId", "createdAt"])
      .index("by_status_created", ["status", "createdAt"])
      .index("by_created", ["createdAt"]),

    /** A mobile-money collection attempt (MTN MoMo Request-to-Pay). */
    paymentIntents: defineTable({
      userId: v.id("users"),
      reference: v.string(), // UUID sent to MoMo, and the idempotency key
      amount: v.number(), // in `currency` (whole units)
      coins: v.number(), // charge coins bought
      msisdn: v.string(), // normalised payer number
      status: v.union(
        v.literal("pending"),
        v.literal("paid"),
        v.literal("failed"),
      ),
      provider: v.string(), // "mtn-momo"
      providerTxn: v.optional(v.string()),
      failureReason: v.optional(v.string()),
      createdAt: v.number(),
      settledAt: v.optional(v.number()),
    })
      .index("by_reference", ["reference"])
      .index("by_user_created", ["userId", "createdAt"])
      // Retention: settled attempts are pruned by age.
      .index("by_created", ["createdAt"]),

    notificationLogs: defineTable({
      userId: v.id("users"),
      bookingId: v.optional(v.id("bookings")),
      notificationType: notificationTypeValidator,
      channel: notificationChannelValidator,
      status: notificationStatusValidator,
      payload: v.any(), // { title, message, channels?, error? }
      sentAt: v.optional(v.number()),
      readAt: v.optional(v.number()),
      createdAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_user_created", ["userId", "createdAt"])
      // Retention: old notification history is pruned by age.
      .index("by_created", ["createdAt"]),

    // Per-user notification preferences (independent of the global
    // businessSettings toggles, which act as the default for users who
    // haven't set their own).
    userNotificationPrefs: defineTable({
      userId: v.id("users"),
      emailEnabled: v.boolean(),
      pushEnabled: v.boolean(),
      updatedAt: v.number(),
    }).index("by_user", ["userId"]),

    // Per-notification-type email templates. Admin-editable and persistent
    // (like the n8n workflows), with the built-in ECQM template as the
    // runtime fallback when the row is empty.
    emailTemplates: defineTable({
      notificationType: v.string(),
      subject: v.string(),
      body: v.string(),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_type", ["notificationType"]),

    pushKeys: defineTable({
      publicKey: v.string(),
      privateKey: v.string(),
      createdAt: v.number(),
    }),

    pushSubscriptions: defineTable({
      userId: v.id("users"),
      endpoint: v.string(),
      p256dh: v.string(),
      auth: v.string(),
      userAgent: v.optional(v.string()),
      createdAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_endpoint", ["endpoint"]),

    // Single-row table stamping when the lifecycle sweep last ran. Drives the
    // public /api/ops/status liveness check so a stalled schedule (every
    // "the four lifecycle emails never arrive" report) is visible in seconds.
    opsHeartbeat: defineTable({
      lastRunAt: v.number(),
      actions: v.optional(v.number()),
    }),
  },
  {
    schemaValidation: false,
  },
);

export default schema;
