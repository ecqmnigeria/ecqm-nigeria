#!/usr/bin/env bun
/**
 * Builds importable n8n workflow JSONs from the HTML templates in
 * n8n/templates/. Run from the project root:
 *
 *   bun n8n/build-workflows.ts
 *
 * Output: n8n/workflows/ECQM_<nn>_<slug>.json — one workflow per event.
 * (The ECQM_<nn> filename prefix is a stable identifier kept so existing
 * imports and links keep working; the workflow names and copy inside are
 * Pro-Code Solutions branded.)
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Spec = {
  file: string; // template file in n8n/templates/
  name: string; // workflow name in n8n
  path: string; // webhook path segment (app appends this to N8N_WEBHOOK_BASE_URL)
  subject: string; // email subject (may use {{ $json.* }} expressions)
  adminRecipient?: boolean; // route to ops mailbox instead of user.email
};

const SPECS: Spec[] = [
  {
    file: "01-welcome.html",
    name: "Pro-Code Solutions 01 · Welcome",
    path: "welcome",
    subject: `Welcome to Pro-Code Solutions EV Charging, {{ $json.user_name || "driver" }}!`,
  },
  {
    file: "07-booking-confirmed.html",
    name: "Pro-Code Solutions 02 · Booking Confirmed",
    path: "booking-confirmed",
    subject: `Your charging slot is confirmed · {{ $json.when || "today" }}`,
  },
  {
    file: "05-your-turn.html",
    name: "Pro-Code Solutions 03 · Your Turn",
    path: "your-turn",
    subject: `It's your turn — plug in now`,
  },
  {
    file: "08-charging-started.html",
    name: "Pro-Code Solutions 04 · Charging Started",
    path: "charging-started",
    subject: `Charging started · {{ $json.station || "session active" }}`,
  },
  {
    file: "09-ten-minute-warning.html",
    name: "Pro-Code Solutions 05 · 10-Minute Warning",
    path: "ten-minute-warning",
    subject: `⏰ 10 minutes left — get ready to move`,
  },
  {
    file: "02-charging-time-up.html",
    name: "Pro-Code Solutions 06 · Charging Time Up",
    path: "ev-fully-charged",
    subject: `⏰ Your charging time is up — move your EV`,
  },
  {
    file: "03-first-escalation.html",
    name: "Pro-Code Solutions 07 · Final Reminder to Driver",
    path: "driver-escalation",
    subject: `🚨 Final reminder — please move your vehicle now`,
  },
  {
    file: "10-queue-update.html",
    name: "Pro-Code Solutions 08 · Queue Update",
    path: "queue-update",
    subject: `Queue update — you're now #{{ $json.queue_position || "1" }}`,
  },
  {
    file: "06-booking-cancelled.html",
    name: "Pro-Code Solutions 09 · Booking Cancelled",
    path: "booking-cancelled",
    subject: `Your charging booking has been cancelled`,
  },
  {
    file: "04-admin-alert.html",
    name: "Pro-Code Solutions 10 · Admin Escalation (Ops)",
    path: "admin-escalation",
    subject: `🛠️ Manual attention required — unresponsive EV user`,
    adminRecipient: true,
  },
  {
    file: "11-login-code.html",
    name: "Pro-Code Solutions 11 · Login Code",
    path: "login-code",
    subject: `Your Pro-Code Solutions EV Charging login code: {{ $json.otp }}`,
  },
  {
    file: "12-turn-soon.html",
    name: "Pro-Code Solutions 12 · 10 Minutes To Your Turn",
    path: "turn-soon",
    subject: `⏳ {{ $json.turn_minutes || "10" }} minutes to your turn — get ready`,
  },
];

const slugOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

const VERIFY_SECRET_CODE = `// Verify the webhook secret sent by Pro-Code Solutions EV Charging.
// 1) Set N8N_WEBHOOK_SECRET in the app's Keys tab.
// 2) Paste the SAME value below.
// Leave '' to skip verification.
const EXPECTED_SECRET = '';

const raw = $input.first().json;
// Webhook node wraps JSON payloads under 'body'
const body = raw.body ?? raw;

if (EXPECTED_SECRET && body.secret !== EXPECTED_SECRET) {
  // Spoofed or misconfigured request — drop silently.
  return [];
}

return [{ json: body }];`;

function workflowFor(spec: Spec) {
  const html = readFileSync(join(import.meta.dir, "templates", spec.file), "utf8");

  const recipient = spec.adminRecipient
    ? `={{ $json.admin_email || "support@evcharging.pro-codesolutions.com" }}`
    : `={{ $json.user_email }}`;

  const nodes = [
    {
      parameters: {
        httpMethod: "POST",
        path: spec.path,
        responseMode: "onReceived",
        options: {},
      },
      id: `wh-00000000-0000-4000-8000-${slugOf(spec.path).padEnd(12, "0").slice(0, 12)}`,
      name: "Pro-Code Solutions Event",
      type: "n8n-nodes-base.webhook",
      typeVersion: 2,
      position: [0, 0],
      webhookId: `ecqm-${spec.path}`,
    },
    {
      parameters: { jsCode: VERIFY_SECRET_CODE },
      id: `code-00000000-0000-4000-8000-${slugOf(spec.path).padEnd(12, "0").slice(0, 12)}`,
      name: "Verify Secret",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [220, 0],
    },
    {
      parameters: {
        sendTo: recipient,
        subject: spec.subject,
        emailType: "html",
        message: html,
        options: { senderName: "Pro-Code Solutions EV Charging" },
      },
      id: `mail-00000000-0000-4000-8000-${slugOf(spec.path).padEnd(12, "0").slice(0, 12)}`,
      name: "Send Gmail",
      type: "n8n-nodes-base.gmail",
      typeVersion: 2.1,
      position: [440, 0],
      credentials: {
        gmailOAuth2: { id: "REPLACE_WITH_YOUR_GMAIL_CREDENTIAL_ID", name: "Gmail account (Pro-Code Solutions)" },
      },
    },
  ];

  const connections = {
    "Pro-Code Solutions Event": {
      main: [[{ node: "Verify Secret", type: "main", index: 0 }]],
    },
    "Verify Secret": {
      main: [[{ node: "Send Gmail", type: "main", index: 0 }]],
    },
  };

  return {
    name: spec.name,
    nodes,
    connections,
    meta: { templateCredsSetupCompleted: false },
    settings: { executionOrder: "v1" },
    pinData: {},
    active: false,
  };
}

mkdirSync(join(import.meta.dir, "workflows"), { recursive: true });

for (const spec of SPECS) {
  const out = join(
    import.meta.dir,
    "workflows",
    `ECQM_${slugOf(spec.name.split("·")[1] ?? spec.name)}.json`,
  );
  // Derive a stable numbered filename from the spec order instead.
  const idx = String(SPECS.indexOf(spec) + 1).padStart(2, "0");
  const file = join(import.meta.dir, "workflows", `ECQM_${idx}_${slugOf(spec.path)}.json`);
  writeFileSync(file, JSON.stringify(workflowFor(spec), null, 2) + "\n");
  console.log(`✔ ${file}`);
}

console.log(
  "\nDone. Import each JSON into n8n, select your Gmail credential on the",
  "'Send Gmail' node, paste N8N_WEBHOOK_SECRET into 'Verify Secret', activate.",
);
