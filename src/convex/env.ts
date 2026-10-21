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
  APP_URL: v.optional(v.string()),
  TRACKING_ID: v.optional(v.string()),
};

export type AppEnv = typeof envSchema;
