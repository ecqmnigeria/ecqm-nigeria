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
 * in is not usable as-is: a provider answers `authentication_error` when the
 * value is `"sk_live_…"` rather than `sk_live_…`. Strip only the wrapping
 * quotes and surrounding space, never anything inside the value.
 */
function cleanSecret(value: string | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  const quoted = /^(['"`])([\s\S]*)\1$/.exec(raw);
  const cleaned = (quoted ? quoted[2] : raw).trim();
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * SendByte API key — server-side only, never sent to the browser.
 *
 * A key pasted with the quotes its shell/dashboard showed it in is stripped
 * rather than forwarded: SendByte answers `authentication_error` for a value
 * that still carries them.
 */
export function sendbyteApiKey(): string | null {
  return cleanSecret(process.env.SENDBYTE_API_KEY);
}

/**
 * The address SendByte sends from: SENDBYTE_SENDER_EMAIL when set, otherwise
 * an EXPLICIT EVENT_FROM. The built-in support address is deliberately not a
 * fallback — it is only usable once its domain is verified in SendByte, and a
 * live sk_live_ key refuses to send from an unverified domain.
 */
export function sendbyteSender(): string | null {
  const explicit = cleanAddress(process.env.SENDBYTE_SENDER_EMAIL, "");
  if (explicit) return explicit;
  return cleanAddress(process.env.EVENT_FROM, "") || null;
}

/**
 * Where replies go, from SENDBYTE_REPLY_TO (comma-separated = several
 * addresses). Unset means replies go to the sender itself, which is the normal
 * support-inbox behaviour, so nothing extra is sent.
 */
export function sendbyteReplyTo(): string[] | null {
  const configured = (process.env.SENDBYTE_REPLY_TO ?? "")
    .split(",")
    .map((address) => address.trim())
    .filter((address) => address.length > 0);
  return configured.length > 0 ? configured : null;
}

/** The address Brevo sends from (same fallback rule as SendByte). */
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
 * SendByte is primary (it owns the verified sending domain) and Brevo the
 * alternate. A direct provider is what actually reaches real drivers — the
 * shared VLY gateway this app started on runs in testing mode and only
 * delivers to whitelisted test addresses.
 *
 * SendByte needs only SENDBYTE_API_KEY plus a sender address; the sender can
 * come from EVENT_FROM, so one key plus the branded sender already configured
 * is enough.
 */
export function directEmailProvider(): "sendbyte" | "brevo" | null {
  if (sendbyteApiKey() && sendbyteSender()) return "sendbyte";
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
  if (direct === "sendbyte") return sendbyteSender() ?? SUPPORT_EMAIL;
  if (direct === "brevo") return brevoSender() ?? SUPPORT_EMAIL;
  return brandedSender().address;
}

/** Any configured email transport, direct first, gateway last. */
export function emailProviderLabel():
  | "sendbyte"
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
