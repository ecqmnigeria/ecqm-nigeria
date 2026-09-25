# MTN ECQM · n8n Workflows — Setup Guide

Ready-to-import n8n workflow JSONs for every ECQM notification event. Each
workflow receives the app's webhook, verifies the shared secret, and sends a
branded MTN email.

```
n8n/
├── README.md                        ← you are here
└── workflows/
    ├── ECQM_01_booking-confirmed.json
    ├── ECQM_02_your-turn.json
    ├── ECQM_03_charging-started.json
    ├── ECQM_04_ev-fully-charged.json
    ├── ECQM_05_queue-update.json
    ├── ECQM_06_booking-cancelled.json
    ├── ECQM_07_slot-reminder.json
    ├── ECQM_08_admin-escalation.json
    └── ECQM_09_welcome.json
```

---

## Quick start (all 9 workflows)

### Step 1 — Import
In n8n: **Workflows → ⋯ (menu) → Import from File**, and import each JSON from
`n8n/workflows/`. (Repeat 9 times, or drag-select all files into the canvas if
your n8n version supports multi-import.)

### Step 2 — Create ONE SMTP credential, reuse in all workflows
1. Go to **Credentials → Add credential → Send Email (SMTP)**.
2. Fill in your mail server details, e.g. MTN Exchange:

   | Field | Value |
   |---|---|
   | User | your mailbox / service account |
   | Password | mailbox password |
   | Host | `smtp.mtn.com` *(example — ask IT for the real SMTP relay)* |
   | Port | `587` |
   | SSL/TLS | ✓ (or STARTTLS) |
   | Disable TLS verification | leave OFF |

3. Name it **`MTN SMTP`** and save.
4. Open each imported workflow → click the **Send Email** node → under
   **Credential** select **MTN SMTP** → save the workflow.

### Step 3 — Set the shared secret
1. In the Freebuff project **Keys tab**, set:
   - `N8N_WEBHOOK_BASE_URL` = your n8n base URL, **no trailing slash**
     (e.g. `https://n8n.mtn.com/webhook`)
   - `N8N_WEBHOOK_SECRET` = a long random string, e.g.
     `ecqm_9f2c1a7e54d84b21a0c3` (any string works — just keep both sides equal)
2. In **every** imported workflow, open the **Verify Secret** Code node and set:

   ```js
   const EXPECTED_SECRET = 'ecqm_9f2c1a7e54d84b21a0c3'; // ← same value as the Keys tab
   ```

   Leave it as `''` only if you chose not to set `N8N_WEBHOOK_SECRET` — then the
   check is skipped entirely.

### Step 4 — Activate all 9 workflows
Toggle each workflow **Active** (top-right). Production webhook URLs are only
live on active workflows.

### Step 5 — Test
```bash
curl -X POST https://n8n.mtn.com/webhook/ev-fully-charged \
  -H "Content-Type: application/json" \
  -d '{
    "event_type":"ev_fully_charged",
    "user":{"id":"test","email":"you@mtn.com","push_subscription":null},
    "message":"Test from ECQM",
    "station":"Bay 1","graceMinutes":"10",
    "timestamp":"2026-09-25T13:00:00Z","secret":"ecqm_9f2c1a7e54d84b21a0c3"
  }'
```
Expect: HTTP 200 + email in `you@mtn.com`'s inbox. Then verify end-to-end by
booking a slot in the app.

---

## Per-workflow reference

Each workflow has 3 nodes: **ECQM Event** (Webhook) → **Verify Secret** (Code)
→ **Send Email**. Workflow 08 (Admin Escalation) adds an **Email Present?**
switch because escalation payloads can lack a recipient email.

| # | Workflow JSON | Webhook path | Email subject (template) | Payload fields used |
|---|---|---|---|---|
| 01 | `ECQM_01_booking-confirmed.json` | `POST /booking-confirmed` | "Your charging slot is confirmed · {when}" | `user.email`, `when`, `station`, `chargeMinutes`, `queuePosition` |
| 02 | `ECQM_02_your-turn.json` | `POST /your-turn` | "It's your turn — plug in now" | `user.email`, `station`, `chargeMinutes` |
| 03 | `ECQM_03_charging-started.json` | `POST /charging-started` | "Charging started · {station}" | `user.email`, `station`, `endTime`, `chargeMinutes` |
| 04 | `ECQM_04_ev-fully-charged.json` | `POST /ev-fully-charged` | "⚡ Fully charged — move your EV within {graceMinutes} min" | `user.email`, `station`, `graceMinutes` |
| 05 | `ECQM_05_queue-update.json` | `POST /queue-update` | "Queue update — you're #{queuePosition}" | `user.email`, `when`, `queuePosition` |
| 06 | `ECQM_06_booking-cancelled.json` | `POST /booking-cancelled` | "Booking cancelled · {when}" | `user.email`, `when`, `byAdmin` ("true"/"false") |
| 07 | `ECQM_07_slot-reminder.json` | `POST /slot-reminder` | "Reminder · your charging slot is coming up" | `user.email`, `when`, `station` |
| 08 | `ECQM_08_admin-escalation.json` | `POST /admin-escalation` | "🚨 Overstay: {userName} — {station}" | `user.email`, `userName`, `userEmail`, `station`, `vehicleReg`, `phone`, `completedAt` |
| 09 | `ECQM_09_welcome.json` | `POST /welcome` | "Welcome to MTN EV Charging, {name}!" | `user.email`, `name`, `chargeMinutes` |

### Payload envelope (all events)

```json
{
  "event_type": "your_turn",
  "user": { "id": "…", "email": "driver@mtn.com", "push_subscription": null },
  "message": "…",
  "timestamp": "2026-09-25T13:04:11.000Z",
  "secret": "…N8N_WEBHOOK_SECRET…",
  "...event-specific fields": "…"
}
```

---

## Workflow-by-workflow setup notes

**01 · Booking Confirmed** — fires on every booking and queue join. No special
config beyond the shared steps. Optional tweak: add a `queuePosition` check
(direct slot vs queued) to vary the copy.

**02 · Your Turn** — the most time-critical email. If your SMTP relay is slow,
consider adding a retry. Do **not** delay this one.

**03 · Charging Started** — confirms the driver's timer started; includes the
calculated end time (`endTime`, e.g. "1:45 PM").

**04 · Fully Charged** — triggers the 10-minute move-EV grace window. The
subject includes the deadline so it reads well in notification previews.

**05 · Queue Update** — can be high-volume when many drivers are queued
(position changes notify everyone behind). If volume is a concern, you can
filter in n8n: only send when `queuePosition <= 3`.

**06 · Booking Cancelled** — `byAdmin` distinguishes operator cancellations
from driver cancellations; the template reflects it.

**07 · Slot Reminder** — 15-minute pre-slot heads-up. Low volume, purely
informational.

**08 · Admin Escalation** — the ops-critical one. Goes to the driver's email
**and** should be reviewed by staff: consider adding a second Send Email node
(or Slack/Teams node) targeting your facilities mailbox with the vehicle reg +
phone. The **Email Present?** switch routes payloads without an email to a log
node so nothing is silently lost.

**09 · Welcome** — one-time onboarding email on first profile save. Good place
to link the ECQM app URL.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| App shows `n8n: skipped (not set)` | `N8N_WEBHOOK_BASE_URL` missing in the Keys tab |
| App shows `n8n: skipped (webhook call failed)` | Workflow not **Active** (404), path typo, or n8n unreachable from Convex cloud |
| n8n execution succeeds, no email | SMTP credential wrong / relay refuses relay for the sender domain — check **Executions → Send Email node** |
| `{{ $json.field }}` empty in expressions | Payload is body-wrapped; the Verify Secret node already unwraps it — make sure Send Email connects **after** it |
| Unauthorized drops (empty executions) | Secret mismatch — the Code node returns `[]`; align `EXPECTED_SECRET` with the Keys tab |
| 404 from curl | You called `/webhook-test/…` instead of the production `/webhook/…` URL, or workflow inactive |

---

## Security notes

- The `secret` check happens **before** any email is sent — spoofed requests are
  dropped with an empty execution.
- n8n webhook URLs are semi-public (URL-path auth); the shared secret is what
  actually protects them. Always set `N8N_WEBHOOK_SECRET` in production.
- Emails originate from `evcharging@mtn.com` — ensure your SMTP relay is
  authorized to send as that address (SPF/DKIM), or delivery will fail or land
  in spam.
