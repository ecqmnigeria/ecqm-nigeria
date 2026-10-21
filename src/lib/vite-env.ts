// Frontend env values passed through to the Vite build. These live in the
// platform's Keys/API keys UI (frontend set) and are injected by Vite at
// build time via define. They are not secrets to the backend; the backend
// reads its own EnvDefinition in src/convex/env.ts.
const VITE_ENV = {
  VITE_CONVEX_URL: import.meta.env.VITE_CONVEX_URL,
  VAPID_PUBLIC_KEY: import.meta.env.VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY: import.meta.env.VAPID_PRIVATE_KEY,
  N8N_WEBHOOK_BASE_URL: import.meta.env.N8N_WEBHOOK_BASE_URL,
  N8N_WEBHOOK_SECRET: import.meta.env.N8N_WEBHOOK_SECRET,
  EVENT_FROM: import.meta.env.EVENT_FROM,
  EVENT_FROM_NAME: import.meta.env.EVENT_FROM_NAME,
  APP_URL: import.meta.env.APP_URL,
  TRACKING_ID: import.meta.env.TRACKING_ID,
};

export default VITE_ENV;
