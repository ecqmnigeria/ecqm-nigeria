/**
 * Pro-Code Solutions EV Charging branded email templates — one full HTML document per
 * notification type, with {{token}} placeholders filled at send time.
 *
 * Used two ways:
 *  - The admin template panel ("Insert Pro-Code Solutions branded template") copies a
 *    template's HTML into the editor, so the admin can tweak and save it as
 *    the per-type custom template.
 *  - The {{token}} syntax is the same one `interpolateTemplate` fills at
 *    send time, so a saved template renders with live booking data.
 *
 * Token units: {{chargeMinutes}}, {{graceMinutes}} and {{turnMinutes}} now
 * include their unit ("45 minutes") because the interpolation layer appends
 * it — the copy below must NOT add a second "-minute(s)" suffix.
 *
 * Standalone module: no Node imports, safe to import from both the query
 * runtime (notifications.ts) and "use node" files.
 */

export const APP_URL_FALLBACK = "https://evcharging.pro-codesolutions.com";

/**
 * The app URL that email buttons must use.
 *
 * `APP_URL` can still hold the retired hosted URL, and a saved template can
 * carry a caller-supplied `app_url`. Both are replaced with the current
 * domain here, so no email can send a dead link.
 */
export function resolveAppUrl(value?: unknown): string {
  const raw = typeof value === "string" ? value.trim().replace(/\/+$/, "") : "";
  if (!raw || /mtnnigeriaevqueuemanager\.freebuff\.app/i.test(raw)) {
    return APP_URL_FALLBACK;
  }
  return raw;
}

/** Branded subject line per notification type. */
export function brandedSubject(type: string): string {
  switch (type) {
    case "welcome":
      return "Welcome to Pro-Code Solutions EV Charging";
    case "booking_confirmed":
      return "Booking confirmed · {{when}}";
    case "your_turn":
      return "It's your turn — plug in now";
    case "charging_started":
      return "Charging started · {{station}}";
    case "almost_done":
      return "10 minutes left — get ready to move";
    case "fully_charged":
      return "Fully charged — move your EV within {{graceMinutes}}";
    case "admin_escalation":
      return "Overstay alert: {{userName}} · {{station}}";
    case "driver_escalation":
      return "Final reminder — please move your vehicle now";
    case "cancelled":
      return "Booking cancelled · {{when}}";
    case "queue_update":
      return "Queue update — you're #{{queuePosition}}";
    case "turn_soon":
      return "{{turnMinutes}} to your turn";
    case "wallet_funded":
      return "Wallet funded — {{coinsAdded}} charge coins added";
    case "payment_update":
      return "Transfer payment update — {{amount}}";
    default:
      return "{{title}}";
  }
}

interface BrandCopy {
  eyebrow: string;
  heroIcon: string;
  heroTitle: string;
  heroSubtitle: string;
  heroBg: string; // hero band background color
}

const BRAND: Record<string, BrandCopy> = {
  welcome: {
    eyebrow: "Pro-Code Solutions EV Charging System",
    heroIcon: "🎉",
    heroTitle: "Welcome Aboard!",
    heroSubtitle: "Your account is ready to go",
    heroBg: "#FFCC00",
  },
  booking_confirmed: {
    eyebrow: "Slot confirmed",
    heroIcon: "✅",
    heroTitle: "Your slot is booked",
    heroSubtitle: "See you at the station",
    heroBg: "#FFCC00",
  },
  your_turn: {
    eyebrow: "Charging gun ready",
    heroIcon: "🔌",
    heroTitle: "It's your turn",
    heroSubtitle: "Move in and plug in now",
    heroBg: "#FFCC00",
  },
  charging_started: {
    eyebrow: "Session active",
    heroIcon: "⚡",
    heroTitle: "Charging started",
    heroSubtitle: "We'll keep you posted",
    heroBg: "#FFCC00",
  },
  almost_done: {
    eyebrow: "Heads up",
    heroIcon: "⏰",
    heroTitle: "10 minutes left",
    heroSubtitle: "Get ready to move your EV",
    heroBg: "#FFCC00",
  },
  fully_charged: {
    eyebrow: "Session complete",
    heroIcon: "🔋",
    heroTitle: "Your EV is fully charged",
    heroSubtitle: "Please move it within the grace window",
    heroBg: "#FFCC00",
  },
  admin_escalation: {
    eyebrow: "Operator alert",
    heroIcon: "🚨",
    heroTitle: "Overstay at the station",
    heroSubtitle: "Grace period expired — action needed",
    heroBg: "#FFCC00",
  },
  driver_escalation: {
    eyebrow: "Final reminder",
    heroIcon: "🚨",
    heroTitle: "Please move your EV now",
    heroSubtitle: "The operator has been alerted",
    heroBg: "#FFCC00",
  },
  cancelled: {
    eyebrow: "Booking update",
    heroIcon: "❌",
    heroTitle: "Booking cancelled",
    heroSubtitle: "You can book a new slot any time",
    heroBg: "#FFCC00",
  },
  queue_update: {
    eyebrow: "Queue update",
    heroIcon: "📍",
    heroTitle: "You're #{{queuePosition}} in the queue",
    heroSubtitle: "We'll alert you when a gun frees up",
    heroBg: "#FFCC00",
  },
  turn_soon: {
    eyebrow: "Almost your turn",
    heroIcon: "⏱",
    heroTitle: "{{turnMinutes}} to your turn",
    heroSubtitle: "Get your EV ready to move in",
    heroBg: "#FFCC00",
  },
  wallet_funded: {
    eyebrow: "Wallet update",
    heroIcon: "🪙",
    heroTitle: "Wallet funded",
    heroSubtitle: "Your charge coins are ready",
    heroBg: "#FFCC00",
  },
  payment_update: {
    eyebrow: "Payment update",
    heroIcon: "🧾",
    heroTitle: "Transfer payment update",
    heroSubtitle: "We've reviewed your transfer",
    heroBg: "#FFCC00",
  },
  default: {
    eyebrow: "Pro-Code Solutions EV Charging System",
    heroIcon: "⚡",
    heroTitle: "{{title}}",
    heroSubtitle: "",
    heroBg: "#FFCC00",
  },
};

/** Detail-row block: only types that carry the relevant fields. */
function detailRows(type: string): string {
  const row = (label: string, token: string) => `
        <tr>
          <td class="ecqm-label" style="padding:10px 0;color:#5f6368;font-size:13px;">${label}</td>
          <td class="ecqm-value" style="padding:10px 0;text-align:right;color:#000000;font-size:14px;font-weight:700;">{{${token}}}</td>
        </tr>`;

  switch (type) {
    case "welcome":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        <tr>
          <td style="padding:18px 22px;">
            <p style="margin:0 0 2px;font-size:14px;font-weight:700;color:#1a1a1a;">Account created successfully</p>
            <p style="margin:0;font-size:13px;color:#8a8f98;font-family:'Courier New',monospace;">{{email}}</p>
          </td>
        </tr>
      </table>`;
    case "booking_confirmed":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        ${row("When", "when")}
        ${row("Session length", "chargeMinutes")}
        ${row("Charging gun", "station")}
        ${row("Location", "location")}
        ${row("Queue position", "queuePosition")}
      </table>`;
    case "your_turn":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        ${row("Gun", "station")}
        ${row("Location", "location")}
        ${row("Session length", "chargeMinutes")}
      </table>`;
    case "charging_started":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        ${row("Gun", "station")}
        ${row("Location", "location")}
        ${row("Session length", "chargeMinutes")}
        ${row("Ends around", "endTime")}
      </table>`;
    case "almost_done":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        ${row("Gun", "station")}
        ${row("Location", "location")}
        ${row("Ends around", "endTime")}
      </table>`;
    case "fully_charged":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        ${row("Gun", "station")}
        ${row("Location", "location")}
        ${row("Fully charged at", "completedAt")}
        ${row("Move within", "graceMinutes")}
      </table>`;
    case "admin_escalation":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        ${row("Driver", "userName")}
        ${row("Email", "userEmail")}
        ${row("Vehicle reg", "vehicleReg")}
        ${row("Phone", "phone")}
        ${row("Gun", "station")}
        ${row("Location", "location")}
        ${row("Fully charged at", "completedAt")}
      </table>`;
    case "driver_escalation":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        ${row("Gun", "station")}
        ${row("Location", "location")}
        ${row("Overstay by", "graceMinutes")}
      </table>`;
    case "queue_update":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        ${row("Date", "when")}
        ${row("Charging gun", "station")}
        ${row("Location", "location")}
        ${row("Your position", "queuePosition")}
      </table>`;
    case "turn_soon":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        ${row("Charging gun", "station")}
        ${row("Location", "location")}
        ${row("Queue position", "queuePosition")}
        ${row("Estimated turn", "estimatedTurn")}
      </table>`;
    case "cancelled":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        ${row("When", "when")}
        ${row("Charging gun", "station")}
        ${row("Location", "location")}
      </table>`;
    case "wallet_funded":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        ${row("Coins added", "coinsAdded")}
        ${row("Wallet balance", "balanceCoins")}
        ${row("Outstanding cleared", "debtCleared")}
      </table>`;
    case "payment_update":
      return `
      <table class="ecqm-detail" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#fafafa;border:1px solid #eeeeee;border-radius:12px;margin:0 0 28px;">
        ${row("Amount", "amount")}
        ${row("Coins requested", "coinsAdded")}
        ${row("Reference", "reference")}
        ${row("Status", "status")}
      </table>`;
    default:
      return "";
  }
}

/** Type-specific body copy between the hero and the CTA. */
function bodyCopy(type: string): string {
  switch (type) {
    case "welcome":
      return `
      <p style="margin:0 0 22px;font-size:15px;color:#5f6368;line-height:1.7;">
        Your account has been created successfully. Charging runs on a network of
        <b>6 stations · 12 charging guns</b> — you can charge at any of them:
      </p>
      <div style="margin:0 0 26px;background:#fafafa;border:1px solid #eeeeee;border-radius:12px;padding:16px 22px;">
        <p style="margin:0 0 6px;font-size:14px;color:#1a1a1a;"><b>Riyom</b> — GOP Plaza (Guns A &amp; B)</p>
        <p style="margin:0 0 6px;font-size:14px;color:#1a1a1a;"><b>Gurara</b> &amp; <b>Mambilla</b> — Car park, 2nd Floor</p>
        <p style="margin:0;font-size:14px;color:#1a1a1a;"><b>Dabengwa</b>, <b>Ikogosi</b> &amp; <b>Kajuru</b> — Car park, 3rd Floor</p>
      </div>
      <div style="margin:0 0 26px;">
        <p style="margin:0 0 8px;font-size:14px;color:#1a1a1a;"><b>1 · Book a slot</b> — every driver gets a {{chargeMinutes}} session. With no booking? <b>Scan the QR code</b> at any free gun to check in and start a session on the spot.</p>
        <p style="margin:0 0 8px;font-size:14px;color:#1a1a1a;"><b>2 · Arrive &amp; confirm</b> — tap "I've started charging" once plugged in.</p>
        <p style="margin:0 0 8px;font-size:14px;color:#1a1a1a;"><b>3 · Get warned at 10 min left</b> — in-app and by email.</p>
        <p style="margin:0;font-size:14px;color:#1a1a1a;"><b>4 · Move within the grace window</b> of the full-charge alert.</p>
      </div>`;
    case "booking_confirmed":
      return `
      <p style="margin:0 0 22px;font-size:15px;color:#5f6368;line-height:1.7;">
        Once you're plugged in, open Pro-Code Solutions EV Charging and confirm
        <b>"I've started charging"</b> to begin your session timer.
      </p>`;
    case "your_turn":
      return `
      <p style="margin:0 0 12px;font-size:15px;color:#5f6368;line-height:1.7;">
        <b>Move your EV now</b>, plug in, then confirm "I've started charging" in the app
        to start your {{chargeMinutes}} session.
      </p>
      <p style="margin:0 0 22px;font-size:14px;color:#8a8f98;line-height:1.6;">
        Your session timer only starts after you confirm — but don't linger, other drivers are waiting.
      </p>`;
    case "charging_started":
      return `
      <p style="margin:0 0 22px;font-size:15px;color:#5f6368;line-height:1.7;">
        Your session ends around <b>{{endTime}}</b>. We'll email you when <b>10 minutes remain</b>
        and again when your EV is <b>fully charged</b>.
      </p>`;
    case "almost_done":
      return `
      <p style="margin:0 0 22px;font-size:15px;color:#5f6368;line-height:1.7;">
        Please make your way back to your EV so you can move it promptly when the
        full-charge alert arrives.
      </p>`;
    case "fully_charged":
      return `
      <p style="margin:0 0 12px;font-size:15px;color:#5f6368;line-height:1.7;">
        <b>Move your vehicle within {{graceMinutes}}.</b> After that grace period, overtime is
        billed to your wallet for every minute the EV still blocks the gun, and the operator is notified.
      </p>
      <p style="margin:0 0 22px;font-size:14px;color:#8a8f98;line-height:1.6;">
        Tap "I've moved my EV" in the app once done. Past the first minute after your session ends,
        the operator gives you a move code at the station — entering it stops overtime.
      </p>`;
    case "admin_escalation":
      return `
      <p style="margin:0 0 22px;font-size:15px;color:#5f6368;line-height:1.7;">
        The grace period has expired. Contact the driver or arrange a tow/move.
      </p>`;
    case "driver_escalation":
      return `
      <p style="margin:0 0 12px;font-size:15px;color:#5f6368;line-height:1.7;">
        <b>This is the final reminder.</b> The vehicle has not been marked as moved, so overtime
        keeps being added to your account every minute until it is.
      </p>
      <p style="margin:0 0 22px;font-size:14px;color:#8a8f98;line-height:1.6;">
        Open the app and tap "I've moved my EV" once the gun is clear. Past the first minute after
        your session ends you'll need the move code from the station operator.
      </p>`;
    case "cancelled":
      return `
      <p style="margin:0 0 22px;font-size:15px;color:#5f6368;line-height:1.7;">
        Your charging booking has been cancelled{{byAdminNote}}. Book a new slot any time.
      </p>`;
    case "queue_update":
      return `
      <p style="margin:0 0 22px;font-size:15px;color:#5f6368;line-height:1.7;">
        We'll notify you the moment a charging gun frees up — no action needed until then.
      </p>`;
    case "turn_soon":
      return `
      <p style="margin:0 0 22px;font-size:15px;color:#5f6368;line-height:1.7;">
        Please get your EV ready to move into your charging gun — we'll alert you the moment it frees up.
      </p>`;
    case "wallet_funded":
      return `
      <p style="margin:0 0 22px;font-size:15px;color:#5f6368;line-height:1.7;">
        Your charge coins are ready to spend. Every session is paid straight from your wallet —
        book a slot, plug in and go.
      </p>`;
    case "payment_update":
      return `
      <p style="margin:0 0 22px;font-size:15px;color:#5f6368;line-height:1.7;">
        We've reviewed the bank transfer you submitted as proof of payment. The details are below —
        approved transfers are credited to your wallet automatically.
      </p>`;
    default:
      return `
      <p style="margin:0 0 22px;font-size:15px;color:#5f6368;line-height:1.7;">
        {{message}}
      </p>`;
  }
}

/** CTA label + path per type (empty = no button). */
function ctaFor(type: string): { label: string; path: string } | null {
  switch (type) {
    case "welcome":
      return { label: "Book Your First Slot", path: "/dashboard?tab=charge" };
    case "booking_confirmed":
      return { label: "View My Booking", path: "/dashboard?tab=bookings" };
    case "your_turn":
      return { label: "I've Started Charging", path: "/dashboard?tab=charge" };
    case "fully_charged":
    case "driver_escalation":
      return { label: "I've Moved My EV", path: "/dashboard?tab=charge" };
    case "queue_update":
    case "turn_soon":
      return { label: "Check the Queue", path: "/dashboard?tab=charge" };
    case "wallet_funded":
    case "payment_update":
      return { label: "Open My Wallet", path: "/dashboard?tab=wallet" };
    case "admin_escalation":
      return { label: "Open Station Control", path: "/dashboard?tab=live" };
    default:
      return { label: "Open Pro-Code Solutions EV Charging", path: "/dashboard" };
  }
}

/**
 * The full branded HTML document for one notification type, with live
 * {{token}} placeholders left in place (filled at send time by
 * interpolateTemplate). `title`/`message` fill the generic fallback.
 */
export function brandedTemplate(
  type: string,
  title: string,
  message: string,
  extra: Record<string, unknown>,
): string {
  const brand = BRAND[type] ?? BRAND.default;
  const str = (k: string, fb = "") =>
    typeof extra[k] === "string" && (extra[k] as string) !== ""
      ? (extra[k] as string)
      : fb;
  const appUrl = resolveAppUrl(str("app_url"));

  // Hero title: prefer the type-specific brand copy; the generic fallback
  // renders the caller's title verbatim.
  const heroTitle =
    type in BRAND
      ? brand.heroTitle
      : title || brand.heroTitle;
  const heroSubtitle = type in BRAND ? brand.heroSubtitle : "";

  // "cancelled by the operator" note without a token that could print blank.
  const messageHtml = message ? message : "";

  const cta = ctaFor(type);
  const ctaBlock = cta
    ? `
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:30px auto 6px;">
        <tr>
          <td style="border-radius:50px;background:#000000;">
            <a href="${appUrl}${cta.path}" style="display:inline-block;padding:16px 44px;font-family:Arial,sans-serif;font-size:15px;font-weight:700;color:#FFCC00;text-decoration:none;border-radius:50px;">${cta.label}</a>
          </td>
        </tr>
      </table>`
    : "";

  const byAdminNote =
    str("byAdmin") === "true"
      ? " by the station operator"
      : "";

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${heroTitle}</title>
<style>
  :root { color-scheme: light dark; }
  @media only screen and (max-width: 600px) {
    .ecqm-wrap { padding: 0 !important; }
    .ecqm-card { border-radius: 0 !important; }
    .ecqm-header, .ecqm-hero, .ecqm-body, .ecqm-footer { padding-left: 24px !important; padding-right: 24px !important; }
    .ecqm-hero-title { font-size: 25px !important; }
  }
  /*
   * Dark-mode adaptation. Inline styles keep the light design (email
   * clients that don't understand this media query); clients that do
   * (Apple Mail, iOS Mail, Outlook.com, Thunderbird…, on a dark device
   * appearance) re-map the neutrals via the classes above with !important.
   * Brand surfaces — the yellow hero band and the black header — stay
   * untouched: both already read well on either background.
   */
  @media (prefers-color-scheme: dark) {
    body.ecqm-page { background: #161309 !important; }
    .ecqm-card { background: #232017 !important; border-color: #3a3626 !important; }
    .ecqm-body p { color: #d8d5c9 !important; }
    .ecqm-body table.ecqm-detail { background: #2a2619 !important; }
    .ecqm-label { color: #a6a49b !important; }
    .ecqm-value { color: #fffdf5 !important; }
    .ecqm-rule { border-top-color: #3a3626 !important; }
    .ecqm-footer { background: #1d1a12 !important; border-top-color: #3a3626 !important; }
    .ecqm-footer p, .ecqm-footer a { color: #a6a49b !important; }
  }
</style>
</head>
<body class="ecqm-page" style="margin:0;padding:0;background:#f2f3f0;">
<div class="ecqm-wrap" style="padding:32px 16px;font-family:'MTNBrighterSans',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div class="ecqm-card" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e8e8e6;">

    <!-- Header -->
    <div class="ecqm-header" style="background:#000000;padding:26px 40px 20px;text-align:center;">
      <table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td style="padding-bottom:6px;">
            <svg width="52" height="52" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" style="display:block;">
              <circle cx="50" cy="50" r="48" fill="#FFCC00"/>
              <text x="50" y="60" font-family="Arial,sans-serif" font-size="22" font-weight="700" fill="#000000" text-anchor="middle">PCS</text>
            </svg>
          </td>
        </tr>
      </table>
      <p style="margin:0;color:#FFCC00;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">${brand.eyebrow}</p>
    </div>

    <!-- Hero: yellow band, black text (high contrast, WCAG AA) -->
    <div class="ecqm-hero" style="background:${brand.heroBg};padding:42px 40px 38px;text-align:center;">
      <div style="width:78px;height:78px;background:#000000;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;margin-bottom:18px;">
        <span style="font-size:36px;line-height:78px;">${brand.heroIcon}</span>
      </div>
      <p class="ecqm-hero-title" style="margin:0 0 6px;color:#000000;font-size:29px;font-weight:700;line-height:1.2;">${heroTitle}</p>
      ${heroSubtitle ? `<p style="margin:0;color:#000000;font-size:15px;font-weight:600;">${heroSubtitle}</p>` : ""}
    </div>

    <!-- Body -->
    <div class="ecqm-body" style="padding:38px 40px 8px;">
${bodyCopy(type).replace("{{byAdminNote}}", byAdminNote)}
${detailRows(type)}
${messageHtml ? `
      <p style="margin:0 0 18px;font-size:14px;color:#8a8f98;line-height:1.6;">${messageHtml}</p>` : ""}
${ctaBlock}
    </div>

    <!-- Divider -->
    <div style="padding:0 40px;">
      <hr class="ecqm-rule" style="border:none;border-top:1px solid #eeeeee;margin:30px 0 0;">
    </div>

    <!-- Footer -->
    <div class="ecqm-footer" style="background:#fafafa;padding:30px 40px 32px;text-align:center;border-top:1px solid #eeeeee;">
      <p style="margin:0 0 4px;font-size:14px;color:#5f6368;">Thanks,</p>
      <p style="margin:0 0 18px;font-size:14px;font-weight:700;color:#000000;">Pro-Code Solutions EV Charging Team</p>
      <p style="margin:0 0 14px;font-size:12px;color:#8a8f98;">
        <a href="${appUrl}/help" style="color:#8a8f98;text-decoration:none;">Help Center</a> ·
        <a href="mailto:support@pro-codesolutions.com" style="color:#8a8f98;text-decoration:none;">Contact Support</a>
      </p>
      <p style="margin:0;font-size:11px;color:#b0b3b8;">© ${new Date().getFullYear()} Pro-Code Solutions. All rights reserved.</p>
    </div>

  </div>
</div>
</body>
</html>`;
}
