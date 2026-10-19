import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

// The email-OTP send path records its result here because production Convex
// masks every thrown-error detail (plain Error AND ConvexError) for
// unauthenticated calls — the browser only ever receives "[Request ID: …]
// Server Error", which hides the actual cause (rate limit, gateway mode,
// etc.). The sign-in form queries `latest` after every send attempt and
// shows the recorded reason instead of the masked blob.

const KEEP_PER_EMAIL = 5;
// Older than this (10 min — one full OTP maxAge) the record is meaningless.
const MAX_AGE_MS = 10 * 60_000;

export const record = mutation({
  args: {
    email: v.string(),
    status: v.string(), // "sent" | "rate_limited" | "failed"
    channel: v.optional(v.string()),
    message: v.optional(v.string()),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, { email, status, channel, message, secret }) => {
    // Only the server's own send path (which shares this env var) may write.
    const expected = process.env.N8N_WEBHOOK_SECRET;
    if (expected && secret !== expected) {
      throw new Error("otpSendStatus.record rejected: bad secret");
    }

    const older = await ctx.db
      .query("otpSendStatus")
      .withIndex("by_email_time", (q) => q.eq("email", email))
      .order("desc")
      .take(KEEP_PER_EMAIL);
    for (const row of older) {
      await ctx.db.delete(row._id);
    }

    await ctx.db.insert("otpSendStatus", {
      email,
      status,
      channel,
      message,
      createdAt: Date.now(),
    });
  },
});

export const latest = query({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const rows = await ctx.db
      .query("otpSendStatus")
      .withIndex("by_email_time", (q) => q.eq("email", email))
      .order("desc")
      .take(1);
    const row = rows[0];
    if (!row || Date.now() - row.createdAt > MAX_AGE_MS) return null;
    return {
      status: row.status,
      channel: row.channel,
      message: row.message,
      createdAt: row.createdAt,
    };
  },
});
