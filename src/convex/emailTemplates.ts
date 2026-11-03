/**
 * Built-in ECQM ECQM email templates.
 *
 * Deliberately a standalone module with no Node-only imports: `notify.ts` runs
 * in the Node runtime (it needs `web-push` and `axios`) and is marked
 * `"use node"`, so any query/mutation that imports from it inherits those Node
 * dependencies and fails to bundle. `notifications.ts` needs `emailTemplate`
 * for the admin template editor, so it imports from here instead.
 */

const ECQM_YELLOW = "#ffcc00";
const ECQM_INK = "#111111";

/** Tokens that carry a duration value; interpolation appends the unit. */
const DURATION_TOKENS = new Set([
  "chargeMinutes",
  "charge_minutes",
  "graceMinutes",
  "grace_minutes",
  "turnMinutes",
  "turn_minutes",
]);

/**
 * Appropriate, human fallback per token — an email must NEVER render a
 * value as a dash or blank. Every key a template can reference gets
 * meaningful copy when the event payload doesn't carry it; anything else
 * falls back to a still-readable "n/a"-style phrase. The producers of
 * payloads (booking, queue, sweep, admin paths) fill these fields with real
 * values in the normal case, so fallbacks only fire defensively.
 */
const TOKEN_FALLBACKS: Record<string, string> = {
  // Booking/gun context
  station: "an open charging gun",
  gun: "an open charging gun",
  location: "the station premises",
  userName: "the driver",
  userEmail: "not on file",
  email: "your inbox",
  vehicleReg: "not provided",
  phone: "not provided",
  // Timing
  when: "your charging day",
  endTime: "the end of your session",
  completedAt: "your session's end time",
  estimatedTurn: "shortly",
  // Queue
  queuePosition: "1",
  // Wallet
  coinsAdded: "your charge coins",
  balanceCoins: "your new wallet balance",
  debtCleared: "0",
  amount: "the transfer amount",
  reference: "not provided",
  status: "under review",
  // Durations (unit is appended by the interpolation below)
  chargeMinutes: "45",
  graceMinutes: "10",
  turnMinutes: "10",
};

/**
 * Fill {{token}} placeholders in a saved (or inserted) template from the
 * event's payload. Duration tokens always render with their unit —
 * "45 minutes" — regardless of whether the caller passed a number or a
 * string, so templates never double the unit and never show a bare figure.
 * Tokens with no matching value render their CONTEXTUAL fallback (see
 * TOKEN_FALLBACKS) — never a dash, never blank. Only applies when the
 * template actually contains placeholders — plain-text custom bodies pass
 * through unchanged.
 */
export function interpolateTemplate(
  text: string,
  extra: Record<string, unknown>,
): string {
  if (!text.includes("{{")) return text;
  return text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key: string) => {
    const raw = extra[key];
    if (raw === undefined || raw === null || raw === "") {
      return TOKEN_FALLBACKS[key] ?? "Not available";
    }
    const numeric =
      typeof raw === "number"
        ? raw
        : typeof raw === "string" && /^\d+(\.\d+)?$/.test(raw.trim())
          ? Number(raw.trim())
          : NaN;
    if (DURATION_TOKENS.has(key)) {
      return Number.isFinite(numeric) ? `${numeric} minutes` : String(raw);
    }
    if (typeof raw === "string") return raw;
    if (typeof raw === "number" || typeof raw === "boolean") return String(raw);
    return TOKEN_FALLBACKS[key] ?? "Not available";
  });
}

/**
 * Branded email shell for all ECQM notifications.
 *
 * The footer carries a real unsubscribe link plus who is sending, because the
 * absence of both is what gets notification mail flagged as unsolicited by
 * Gmail (550 5.7.1) from a young sender domain.
 */
export function emailShell(
  title: string,
  bodyHtml: string,
  opts: { unsubscribeUrl?: string | null; supportEmail?: string | null } = {},
): string {
  const support = opts.supportEmail ?? null;
  const contact = support
    ? ` Questions? Reply to this email or write to
       <a href="mailto:${support}" style="color:#6b7280;text-decoration:underline;">${support}</a>.`
    : "";
  const unsubscribe = opts.unsubscribeUrl
    ? ` · <a href="${opts.unsubscribeUrl}" style="color:#6b7280;text-decoration:underline;">Unsubscribe from these emails</a>`
    : "";
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<style>
  :root { color-scheme: light dark; }
  /*
   * Dark-mode adaptation: light design stays in the inline styles (good
   * enough everywhere), clients that honor prefers-color-scheme re-map the
   * neutrals below. The yellow ECQM badge and the black header band keep
   * their own colors (inline styles win for spans, deliberately).
   */
  @media (prefers-color-scheme: dark) {
    body.ecqm-page { background: #161309 !important; }
    .ecqm-card { background: #232017 !important; border-color: #3a3626 !important; }
    .ecqm-shell h1 { color: #fffdf5 !important; }
    .ecqm-shell p, .ecqm-shell li, .ecqm-shell td { color: #d8d5c9 !important; }
    .ecqm-foot { color: #a6a49b !important; }
  }
</style>
</head>
  <body class="ecqm-page" style="margin:0;padding:0;background:#f4f5f2;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
      <tr><td align="center">
        <table class="ecqm-card" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
          <tr>
            <td style="background:${ECQM_INK};padding:20px 28px;">
              <span style="display:inline-block;width:34px;height:34px;line-height:34px;text-align:center;border-radius:8px;background:${ECQM_YELLOW};color:#000000;font-size:15px;font-weight:800;">ECQM</span>
              <span style="color:#ffffff;font-size:16px;font-weight:700;margin-left:8px;vertical-align:middle;">ECQM EV Charging</span>
            </td>
          </tr>
          <tr>
            <td class="ecqm-shell" style="padding:28px;">
              <h1 style="margin:0 0 12px;font-size:19px;color:#101711;">${title}</h1>
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td class="ecqm-foot" style="padding:16px 28px;background:#f4f5f2;color:#6b7280;font-size:12px;">
              You're receiving this because you have an ECQM EV Charging account and this
              message is about your own booking, session or wallet. ECQM EV Charging,
              Nigeria${unsubscribe}<br>
              <span style="color:#9ca3af;">${contact}</span>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

/** Event-specific email subject + body. Returns null to skip email for a type. */
export function emailTemplate(type: string, title: string, message: string, extra: Record<string, unknown>) {
  const p = (k: string) => {
    const v = extra[k];
    if (v === undefined || v === null || v === "") return "";
    if (typeof v === "string") return v;
    if (typeof v === "number" || typeof v === "boolean") return String(v);
    return "";
  };
  /** A duration token as "N minutes" — unit attached exactly once. */
  const mins = (k: string, fb: number) => {
    const raw = p(k);
    const n = /^\d+$/.test(raw.trim()) ? Number(raw) : NaN;
    return Number.isFinite(n) ? `${n} minutes` : raw || `${fb} minutes`;
  };
  switch (type) {
    case "welcome":
      return {
        subject: `Welcome to ECQM EV Charging, ${p("name") || "driver"}!`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Your account is ready. Charging now runs on <b>6 stations · 12 charging guns</b>:</p>
          <ul style="margin:0 0 12px;padding-left:20px;color:#374151;font-size:14px;line-height:1.8;">
            <li><b>Riyom</b> — GOP/ECQM Plaza (Guns A &amp; B)</li>
            <li><b>Gurara</b> &amp; <b>Mambilla</b> — Car park, 2nd Floor</li>
            <li><b>Dabengwa</b>, <b>Ikogosi</b> &amp; <b>Kajuru</b> — Car park, 3rd Floor</li>
          </ul>
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">How charging works:</p>
          <ol style="margin:0 0 12px;padding-left:20px;color:#374151;font-size:14px;line-height:1.8;">
            <li><b>Book a slot</b> — every driver gets a <span style="white-space:nowrap;">${mins("chargeMinutes", 45)}</span> session.</li>
            <li><b>Arrive &amp; confirm</b> — tap “I've started charging” once plugged in.</li>
            <li><b>No booking? No problem</b> — scan the QR code at any free gun to check in and start a session on the spot.</li>
            <li><b>Get warned at 10 min left</b> — in-app + email.</li>
            <li><b>Move within 10 minutes</b> of the full-charge alert.</li>
          </ol>
          <p style="margin:0;color:#6b7280;font-size:13px;">Overstay past your grace window and the operator is alerted automatically.</p>`,
      };
    case "booking_confirmed":
      return {
        subject: `Booking confirmed · ${p("when")}`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Your charging session is booked:</p>
          <table style="width:100%;border-collapse:collapse;font-size:14px;color:#374151;">
            <tr><td style="padding:6px 0;color:#6b7280;">When</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("when")}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Session length</td><td style="padding:6px 0;text-align:right;font-weight:600;">${mins("chargeMinutes", 45)}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Charging gun</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("station") || "Assigned when it's your turn"}</td></tr>
            ${p("location") ? `<tr><td style="padding:6px 0;color:#6b7280;">Location</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("location")}</td></tr>` : ""}
            <tr><td style="padding:6px 0;color:#6b7280;">Queue position</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("queuePosition") || "—"}</td></tr>
          </table>
          <p style="margin:14px 0 0;color:#6b7280;font-size:13px;">Once you're plugged in, open ECQM EV Charging (ECQM) and confirm “I've started charging” to begin your session timer.</p>`,
      };
    case "your_turn":
      return {
        subject: `It's your turn — plug in now`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">A charging gun is ready for you at ${p("station") || "the station"}${p("location") ? ` (${p("location")})` : ""}.</p>
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;"><b>Move your EV now</b>, plug in, then confirm “I've started charging” in ECQM to start your ${mins("chargeMinutes", 45)} session.</p>
          <p style="margin:0;color:#6b7280;font-size:13px;">Your session timer only starts after you confirm — but don't linger, other drivers are waiting.</p>`,
      };
    case "charging_started":
      return {
        subject: `Charging started · ${p("station") || "session active"}`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Your ${mins("chargeMinutes", 45)} session at ${p("station") || "the station"}${p("location") ? ` (${p("location")})` : ""} has begun.</p>
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">We'll email you when <b>10 minutes remain</b> and again when your EV is <b>fully charged</b>.</p>
          <p style="margin:0;color:#6b7280;font-size:13px;">Ends around ${p("endTime")}.</p>`,
      };
    case "almost_done":
      return {
        subject: `⏰ 10 minutes left — get ready to move`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Your charging session at ${p("station") || "the station"}${p("location") ? ` (${p("location")})` : ""} has <b>10 minutes remaining</b>.</p>
          <p style="margin:0;color:#374151;font-size:14px;line-height:1.6;">Please make your way back to your EV so you can move it promptly when the full-charge alert arrives.</p>`,
      };
    case "fully_charged":
      return {
        subject: `⚡ Fully charged — please move your EV now`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Your EV at ${p("station") || "the station"}${p("location") ? ` (${p("location")})` : ""} is <b>fully charged</b>.</p>
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;"><b>Move your vehicle now.</b> From one minute after your session ends, overtime is billed to your wallet for every minute the EV still blocks the gun — and once the wallet is empty it is added to your account balance. Only a move code from the station operator stops it.</p>
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Tap “I've moved my EV” in ECQM EV Charging once done. Within the first minute the button works on its own; after that the app asks for the move code — collect it from the operator at the station and enter it to stop overtime immediately. The operator is alerted if the gun is still held ${mins("graceMinutes", 10)} minutes after full charge.</p>`,
      }
    case "admin_escalation":
      return {
        subject: `🚨 Overstay: ${p("userName")} — ${p("station") || "the gun"}`,        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;"><b>${p("userName")}</b> (${p("userEmail")}) has not moved their EV from ${p("station") || "the charging gun"}${p("location") ? ` (${p("location")})` : ""}.</p>
          <table style="width:100%;border-collapse:collapse;font-size:14px;color:#374151;">
            <tr><td style="padding:6px 0;color:#6b7280;">Vehicle reg</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("vehicleReg") || "—"}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Phone</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("phone") || "—"}</td>
            <tr><td style="padding:6px 0;color:#6b7280;">Fully charged at</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("completedAt") || "—"}</td></tr>
          </table>
          <p style="margin:14px 0 0;color:#6b7280;font-size:13px;">The grace period has expired. Contact the driver or arrange a tow/move.</p>`,
      };
    case "driver_escalation":
      // Parity with the ECQM 07 n8n workflow email: final branded move-or-else
      // reminder before the admin escalation (ECQM 10) fires.
      return {
        subject: `🚨 Final reminder — please move your vehicle now`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Your EV at <b>${p("station") || "the station"}${p("location") ? ` (${p("location")})` : ""}</b> finished charging and has now been in the gun for <b>${mins("graceMinutes", 10)}</b> past the move window.</p>
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;"><b>This is the final reminder.</b> The vehicle has not been marked as moved, so overtime keeps being added to your account every minute until it is.</p>
          <p style="margin:0;color:#374151;font-size:14px;line-height:1.6;">Open ECQM EV Charging and tap “I've moved my EV” once the gun is clear. Past the first minute after your session ends you'll need the move code from the station operator to confirm it.</p>`,
      };
    case "cancelled":
      return {
        subject: `Booking cancelled · ${p("when")}`,
        body: `<p style="margin:0;color:#374151;font-size:14px;line-height:1.6;">Your charging booking for ${p("when")} has been cancelled${p("byAdmin") === "true" ? " by the station operator" : ""}. Book a new slot any time.</p>`,
      };
    case "queue_update":
      return {
        subject: `Queue update — you're #${p("queuePosition")}`,
        body: `<p style="margin:0;color:#374151;font-size:14px;line-height:1.6;">Your queue position for ${p("when")} is now <b>#${p("queuePosition")}</b>. We'll notify you the moment a charging gun frees up.</p>`,
      };
    case "turn_soon":
      return {
        subject: `⏱ ${mins("turnMinutes", 10)} to your turn`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">You're <b>#${p("queuePosition")}</b> in the queue and your turn is expected around <b>${p("estimatedTurn")}</b>.</p>
          <p style="margin:0;color:#374151;font-size:14px;line-height:1.6;">Please get your EV ready to move into your charging gun — we'll alert you the moment it frees up.</p>`,
      };
    case "wallet_funded":
      return {
        subject: `Wallet funded — ${p("coinsAdded") || "new"} charge coins added`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">Good news — your ECQM charge wallet has been credited. Your coins are ready to spend on charging.</p>
          <table style="width:100%;border-collapse:collapse;font-size:14px;color:#374151;">
            <tr><td style="padding:6px 0;color:#6b7280;">Coins added</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("coinsAdded") || "added to your wallet"}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Wallet balance</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("balanceCoins") ? `${p("balanceCoins")} coins` : "updated"}</td></tr>
            ${p("debtCleared") && p("debtCleared") !== "0" ? `<tr><td style="padding:6px 0;color:#6b7280;">Outstanding balance cleared</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("debtCleared")} coins</td></tr>` : ""}
          </table>
          <p style="margin:14px 0 0;color:#6b7280;font-size:13px;">Open ECQM EV Charging to book a slot or see your wallet activity.</p>`,
      };
    case "payment_update":
      return {
        subject: `Transfer payment ${p("status") === "approved" ? "confirmed" : "update"} — ${p("amount")}`,
        body: `
          <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.6;">${message}</p>
          <table style="width:100%;border-collapse:collapse;font-size:14px;color:#374151;">
            <tr><td style="padding:6px 0;color:#6b7280;">Amount</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("amount") || "your transfer amount"}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Coins requested</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("coinsAdded") || "not stated"}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Reference</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("reference") || "not provided"}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;">Status</td><td style="padding:6px 0;text-align:right;font-weight:600;">${p("status") || "under review"}</td></tr>
          </table>`,
      };
    default:
      return { subject: title, body: `<p style="margin:0;color:#374151;font-size:14px;line-height:1.6;">${message}</p>` };
  }
}
