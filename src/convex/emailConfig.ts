/**
 * Email configuration — who the app sends mail as, and through which provider.
 *
 * Deliberately a plain module (NO "use node"): the delivery transport runs in
 * the Node runtime, but the admin panels' status queries run in Convex's
 * default runtime and must be able to import exactly the same rules. A single
 * source of truth here is what stops the panel from saying "Not configured"
 * while a provider is in fact configured, or vice versa.
 */

/** The brand every driver-facing surface belongs to. */
export const BRAND_NAME = "Pro-Code Solutions EV Charging";

/** The verified sending/support address on the new domain. */
export const SUPPORT_EMAIL = "support@evcharging.pro-codesolutions.com";

/**
 * A configured value that still carries the old MTN/ECQM brand is ignored:
 * a stale deployment variable must never put the old name or address back in
 * a From header after the rename.
 */
function cleanAddress(value: string | undefined, fallback: string): string {
  const address = value?.trim();
  return address && !/mtn|ecqm/i.test(address) ? address : fallback;
}

/**
 * Branded sender shown to recipients next to the envelope address.
 *
 * The name is the brand unless EVENT_FROM_NAME explicitly overrides it. A
 * legacy name left in the environment (MTN/ECQM) is ignored, so the sender can
 * never regress to the old brand after this rename.
 */
export function brandedSender(): { name: string; address: string } {
  const configuredName = (process.env.EVENT_FROM_NAME ?? "").trim();
  return {
    name:
      configuredName && !/mtn|ecqm/i.test(configuredName)
        ? configuredName
        : BRAND_NAME,
    address: cleanAddress(process.env.EVENT_FROM, SUPPORT_EMAIL),
  };
}

/**
 * A secret pasted with the quotes or whitespace its shell/dashboard showed it
 * in is not usable as-is: OneSignal answers "Failed to parse app_id from
 * request" when the value is `"abc-…"` rather than `abc-…`. Strip only the
 * wrapping quotes and surrounding space, never anything inside the value.
 */
function cleanSecret(value: string | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  const quoted = /^(['"`])([\s\S]*)\1$/.exec(raw);
  const cleaned = (quoted ? quoted[2] : raw).trim();
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * OneSignal app ids are UUIDs; anything else is rejected by the API with
 * "Failed to parse app_id from request" (verified against the live endpoint).
 * The accepted form is exactly 8-4-4-4-12 hex digits — any UUID version, and
 * OneSignal tolerates surrounding braces — but NOT stray whitespace, quotes or
 * any other text in the value.
 */
const UUID_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * OneSignal app id (the app that owns the verified sending domain).
 *
 * A dashboard URL, an `app_id=…` snippet or a quoted copy all contain the app
 * id verbatim, so the UUID is recovered from the value instead of failing the
 * send over formatting. A value with no UUID in it at all is reported by
 * `oneSignalAppIdProblem()` rather than being forwarded to OneSignal.
 */
export function oneSignalAppId(): string | null {
  const raw = cleanSecret(process.env.ONESIGNAL_APP_ID);
  if (!raw) return null;
  const match = UUID_RE.exec(raw);
  return match ? match[0].toLowerCase() : null;
}

/** OneSignal REST API key — server-side only, never sent to the browser. */
export function oneSignalApiKey(): string | null {
  return cleanSecret(process.env.ONESIGNAL_API_KEY);
}

/**
 * Why the configured app id cannot be sent to OneSignal, or null when it can.
 *
 * OneSignal's own error for a bad id ("Failed to parse app_id from request")
 * doesn't say which variable is wrong, so the transport reports this instead.
 * The value itself is never echoed or logged — only its length.
 */
export function oneSignalAppIdProblem(): string | null {
  const raw = process.env.ONESIGNAL_APP_ID;
  if (!raw?.trim()) return null; // unset is reported as "not configured"
  if (oneSignalAppId()) return null;
  const value = cleanSecret(raw) ?? "";
  const preview = value.slice(0, 4) || "(empty)";
  const shape =
    `no app id UUID (e.g. 12345678-90ab-cdef-1234-567890abcdef) appears in the ` +
    `value set — it is ${value.length} characters starting "${preview}"`;
  if (/^os_v2_/.test(value)) {
    return `ONESIGNAL_APP_ID holds a OneSignal API key, not an app id — ${shape}`;
  }
  if (/^https?:/i.test(value)) {
    return `ONESIGNAL_APP_ID is a dashboard URL with no app id in it — ${shape}`;
  }
  return `ONESIGNAL_APP_ID is malformed — ${shape}`;
}

/**
 * The address OneSignal sends from. Defaults to the support address on the
 * verified domain; OneSignal rejects a send from an address its domain
 * verification does not cover, so the default is what the dashboard was
 * configured with.
 */
export function oneSignalSender(): string {
  return cleanAddress(process.env.ONESIGNAL_FROM_ADDRESS, SUPPORT_EMAIL);
}

/** Where replies go: the support inbox, unless explicitly overridden. */
export function oneSignalReplyTo(): string {
  return cleanAddress(process.env.ONESIGNAL_REPLY_TO, SUPPORT_EMAIL);
}

/** The address Brevo sends from (fallback provider only). */
export function brevoSender(): string | null {
  return (
    cleanAddress(process.env.BREVO_SENDER_EMAIL, "") ||
    cleanAddress(process.env.EVENT_FROM, "") ||
    null
  );
}

/**
 * The transactional provider this deployment controls, if any.
 *
 * OneSignal is primary (it owns the verified evcharging.pro-codesolutions.com
 * sending domain) and Brevo the alternate. A direct provider is what actually
 * reaches real drivers — the shared VLY gateway this app started on runs in
 * testing mode and only delivers to whitelisted test addresses.
 */
export function directEmailProvider(): "onesignal" | "brevo" | null {
  if (oneSignalAppId() && oneSignalApiKey()) return "onesignal";
  if (process.env.BREVO_API_KEY && brevoSender()) return "brevo";
  return null;
}

/**
 * The From address drivers actually see, for whichever transport is configured.
 * Status panels report this instead of rebuilding the rule themselves (which is
 * how a raw EVENT_FROM once leaked an old-brand address into the ops snapshot).
 */
export function emailFromAddress(): string {
  const direct = directEmailProvider();
  if (direct === "onesignal") return oneSignalSender();
  if (direct === "brevo") return brevoSender() ?? SUPPORT_EMAIL;
  return brandedSender().address;
}

/** Any configured email transport, direct first, gateway last. */
export function emailProviderLabel():
  | "onesignal"
  | "brevo"
  | "vly-gateway"
  | null {
  const direct = directEmailProvider();
  if (direct) return direct;
  const vlyKey =
    process.env.VLY_INTEGRATION_KEY ??
    process.env.VLY_EMAIL_API_KEY ??
    process.env.VLY_API_KEY;
  return vlyKey ? "vly-gateway" : null;
}
