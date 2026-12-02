import { EnvDefinition } from "convex/server";
import { v } from "convex/values";

/**
 * Backend-only environment variables, declared once so Convex and TypeScript
 * know the exact keys and their value types. Frontend-scoped values (VITE_*
 * keys) must stay out of this file — they are injected into the Vite client
 * bundle by the platform's Keys/API keys UI, which means they are not
 * available to Convex's module runtime.
 */
export const envSchema: EnvDefinition = {
  VAPID_PUBLIC_KEY: v.optional(v.string()),
  VAPID_PRIVATE_KEY: v.optional(v.string()),
  N8N_WEBHOOK_BASE_URL: v.optional(v.string()),
  N8N_WEBHOOK_SECRET: v.optional(v.string()),
  EVENT_FROM: v.optional(v.string()),
  EVENT_FROM_NAME: v.optional(v.string()),
  // Primary transactional email provider. OneSignal owns the verified
  // evcharging.pro-codesolutions.com sending domain; the branded sender name
  // and address are sent with every message (email_from_name /
  // email_from_address), so they need no separate variables.
  ONESIGNAL_APP_ID: v.optional(v.string()),
  ONESIGNAL_API_KEY: v.optional(v.string()),
  // Optional overrides for the OneSignal sender/reply-to addresses.
  ONESIGNAL_FROM_ADDRESS: v.optional(v.string()),
  ONESIGNAL_REPLY_TO: v.optional(v.string()),
  // Fallback provider, used only if OneSignal is not configured.
  BREVO_API_KEY: v.optional(v.string()),
  BREVO_SENDER_EMAIL: v.optional(v.string()),
  APP_URL: v.optional(v.string()),
  TRACKING_ID: v.optional(v.string()),
};

export type AppEnv = typeof envSchema;
