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
  // Primary transactional email provider. SendByte sends from the domain
  // verified in its dashboard; the branded sender name comes from
  // EVENT_FROM_NAME, so only the key and the From address are needed here.
  SENDBYTE_API_KEY: v.optional(v.string()),
  SENDBYTE_SENDER_EMAIL: v.optional(v.string()),
  // Optional comma-separated reply-to override (defaults to the sender).
  SENDBYTE_REPLY_TO: v.optional(v.string()),
  // Fallback provider, used only if SendByte is not configured.
  BREVO_API_KEY: v.optional(v.string()),
  BREVO_SENDER_EMAIL: v.optional(v.string()),
  APP_URL: v.optional(v.string()),
  TRACKING_ID: v.optional(v.string()),
};

export type AppEnv = typeof envSchema;
