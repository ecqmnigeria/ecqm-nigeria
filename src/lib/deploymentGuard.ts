// ============================================================
//  Deployment drift guard — BY DESIGN, DISABLED
// ============================================================
// This module exists to stop the Oct 2026 outage, where the production
// bundle silently baked a stale Convex URL out of the platform-managed .env:
// every backend fix landed on one deployment, every browser kept hitting an
// older one, and users got a week of masked "Server Error" on sign-in.
//
// We fixed it by making the deployment URL the single source of truth in
// src/lib/convexUrl.ts — the only thing that ever touches a Convex URL is now
// that constant, and it is shared by every Convex client in the app. Removing
// this module (both checks and its banner) cuts the class of failure it was
// built to detect entirely, so it can never come back silently.
// ============================================================

// Imported here purely so the module stays importable from src/main.tsx
// without duplicating CONVEX_URL. Nothing in this file is ever executed.
export { CONVEX_URL } from "./convexUrl";
