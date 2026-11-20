/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";
import type * as adminAnalytics from "../adminAnalytics.js";
import type * as adminBookings from "../adminBookings.js";
import type * as adminUsers from "../adminUsers.js";
import type * as appBookings from "../appBookings.js";
import type * as auth from "../auth.js";
import type * as auth_emailOtp from "../auth/emailOtp.js";
import type * as bookingCore from "../bookingCore.js";
import type * as bookings from "../bookings.js";
import type * as brandedTemplates from "../brandedTemplates.js";
import type * as crons from "../crons.js";
import type * as emailConfig from "../emailConfig.js";
import type * as emailTemplates from "../emailTemplates.js";
import type * as emailTest from "../emailTest.js";
import type * as emailTransport from "../emailTransport.js";
import type * as env from "../env.js";
import type * as helpers from "../helpers.js";
import type * as http from "../http.js";
import type * as n8nHealth from "../n8nHealth.js";
import type * as notificationPrefs from "../notificationPrefs.js";
import type * as notifications from "../notifications.js";
import type * as notify from "../notify.js";
import type * as opsStatus from "../opsStatus.js";
import type * as otpSendStatus from "../otpSendStatus.js";
import type * as payments from "../payments.js";
import type * as profiles from "../profiles.js";
import type * as pushConfig from "../pushConfig.js";
import type * as roleBootstrap from "../roleBootstrap.js";
import type * as settings from "../settings.js";
import type * as sweeps from "../sweeps.js";
import type * as users from "../users.js";
import type * as util from "../util.js";
import type * as vapidAdmin from "../vapidAdmin.js";
import type * as walkIns from "../walkIns.js";
import type * as wallet from "../wallet.js";

/**
 * A utility for referencing Convex functions in your app's API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
declare const fullApi: ApiFromModules<{
  adminAnalytics: typeof adminAnalytics;
  adminBookings: typeof adminBookings;
  adminUsers: typeof adminUsers;
  appBookings: typeof appBookings;
  auth: typeof auth;
  "auth/emailOtp": typeof auth_emailOtp;
  bookingCore: typeof bookingCore;
  bookings: typeof bookings;
  brandedTemplates: typeof brandedTemplates;
  crons: typeof crons;
  emailConfig: typeof emailConfig;
  emailTemplates: typeof emailTemplates;
  emailTest: typeof emailTest;
  emailTransport: typeof emailTransport;
  env: typeof env;
  helpers: typeof helpers;
  http: typeof http;
  n8nHealth: typeof n8nHealth;
  notificationPrefs: typeof notificationPrefs;
  notifications: typeof notifications;
  notify: typeof notify;
  opsStatus: typeof opsStatus;
  otpSendStatus: typeof otpSendStatus;
  payments: typeof payments;
  profiles: typeof profiles;
  pushConfig: typeof pushConfig;
  roleBootstrap: typeof roleBootstrap;
  settings: typeof settings;
  sweeps: typeof sweeps;
  users: typeof users;
  util: typeof util;
  vapidAdmin: typeof vapidAdmin;
  walkIns: typeof walkIns;
  wallet: typeof wallet;
}>;
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;
