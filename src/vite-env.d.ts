/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CONVEX_URL: string;
  readonly VAPID_PUBLIC_KEY: string | undefined;
  readonly VAPID_PRIVATE_KEY: string | undefined;
  readonly N8N_WEBHOOK_BASE_URL: string | undefined;
  readonly N8N_WEBHOOK_SECRET: string | undefined;
  readonly EVENT_FROM: string | undefined;
  readonly EVENT_FROM_NAME: string | undefined;
  readonly APP_URL: string | undefined;
  readonly TRACKING_ID: string | undefined;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
