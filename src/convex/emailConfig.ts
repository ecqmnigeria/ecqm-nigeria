/**
 * Email configuration — who ECQM sends mail as, and through which provider.
 *
 * Deliberately a plain module (NO "use node"): the delivery transport runs in
 * the Node runtime, but the admin panels' status queries run in Convex's
 * default runtime and must be able to import exactly the same rules. A single
 * source of truth here is what stops the panel from saying "Not configured"
 * while a provider is in fact configured, or vice versa.
 */

/** Branded sender shown to recipients next to the envelope address. */
export function brandedSender(): { name: string; address: string } {
  // EVENT_FROM_NAME defaults to the app name; EVENT_FROM is the verified
  // sending domain (the raw envelope address). Legacy "MTN" naming left in the
  // environment is scrubbed so the sender always reads ECQM.
  const configuredName = (process.env.EVENT_FROM_NAME ?? "").trim();
  return {
    name:
      configuredName && !/mtn/i.test(configuredName)
        ? configuredName
        : "ECQM EV Charging",
    address:
      process.env.EVENT_FROM ?? "noreply@ecqmevqueuemanager.freebuff.app",
  };
}

/**
 * The address SendByte sends from: SENDBYTE_SENDER_EMAIL when set, otherwise
 * EVENT_FROM. Only an EXPLICIT EVENT_FROM is used — never the built-in
 * default, which is not a SendByte-verified domain.
 */
export function sendbyteSender(): string | null {
  const explicit = process.env.SENDBYTE_SENDER_EMAIL?.trim();
  if (explicit) return explicit;
  const eventFrom = process.env.EVENT_FROM?.trim();
  return eventFrom && eventFrom.length > 0 ? eventFrom : null;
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
  const explicit = process.env.BREVO_SENDER_EMAIL?.trim();
  if (explicit) return explicit;
  const eventFrom = process.env.EVENT_FROM?.trim();
  return eventFrom && eventFrom.length > 0 ? eventFrom : null;
}

/**
 * The transactional provider this deployment controls, if any.
 *
 * SendByte is primary, Brevo the alternate. A direct provider is what actually
 * reaches real drivers — the shared VLY gateway this app started on runs in
 * testing mode and only delivers to whitelisted test addresses.
 *
 * SendByte needs only SENDBYTE_API_KEY plus a sender address; the sender can
 * come from EVENT_FROM, so one key plus the branded sender already configured
 * is enough.
 */
export function directEmailProvider(): "sendbyte" | "brevo" | null {
  if (process.env.SENDBYTE_API_KEY && sendbyteSender()) return "sendbyte";
  if (process.env.BREVO_API_KEY && brevoSender()) return "brevo";
  return null;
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
