# MTN ECQM · n8n Email Workflows

n8n owns all email delivery for MTN ECQM. The app POSTs an event to
`{N8N_WEBHOOK_BASE_URL}/{event}` and the matching n8n workflow sends the
branded MTN email (your templates) to the recipient.

```
n8n/
├── README.md                  ← this guide
├── build-workflows.ts         ← rebuilds workflows if you edit templates
├── templates/                 ← the 10 MTN-branded HTML emails (source of truth)
│   ├── 01-welcome.html
│   ├── 02-charging-time-up.html
│   ├── 03-first-escalation.html
│   ├── 04-admin-alert.html
│   ├── 05-your-turn.html
│   ├── 06-booking-cancelled.html
│   ├── 07-booking-confirmed.html      ┐
│   ├── 08-charging-started.html       │ added by us, matching your
│   ├── 09-ten-minute-warning.html     │ design language
│   └── 10-queue-update.html           ┘
└── workflows/                 ← READY TO IMPORT (generated)
    ├── ECQM_01_welcome.json
    ├── ECQM_02_booking-confirmed.json
    ├── ECQM_03_your-turn.json
    ├── ECQM_04_charging-started.json
    ├── ECQM_05_ten-minute-warning.json
    ├── ECQM_06_ev-fully-charged.json
    ├── ECQM_07_driver-escalation.json
    ├── ECQM_08_queue-update.json
    ├── ECQM_09_booking-cancelled.json
    └── ECQM_10_admin-escalation.json
```

---

## Quick start

### 1. Import
n8n → **Workflows → Import from File** → import each JSON from `n8n/workflows/`
(10 files).

### 2. SMTP credential (once)
**Credentials → Add → Send Email (SMTP)** — ask MTN IT for the relay host/port.
Name it **`MTN SMTP`**. Then open each workflow's **Send Email** node and select
this credential.

### 3. Shared secret
- App side: Keys tab → `N8N_WEBHOOK_BASE_URL` = `https://n8n…/webhook`
  (no trailing slash) and `N8N_WEBHOOK_SECRET` = a random string.
- n8n side: in each workflow, open **Verify Secret** and set
  `const EXPECTED_SECRET = '<same value>'`. Leave `''` to skip.

### 4. Activate
Toggle each workflow **Active** (production URLs only work when active).

### 5. Test
```bash
curl -X POST https://n8n…/webhook/ev-fully-charged \
  -H "Content-Type: application/json" \
  -d '{"event_type":"ev_fully_charged",
       "user":{"id":"t","email":"you@mtn.com","name":"Test Driver","push_subscription":null},
       "user_name":"Test Driver","user_email":"you@mtn.com",
       "message":"test","station":"Bay 1","grace_minutes":10,
       "timestamp":"2026-09-25T13:00:00Z","secret":"<YOUR_SECRET>"}'
```

---

## Event → template mapping

| # | Workflow file | Webhook path | When the app fires it | Template | Recipient |
|---|---|---|---|---|---|
| 01 | `ECQM_01_welcome.json` | `/welcome` | Account created (first profile save) | 01 Welcome | `user_email` |
| 02 | `ECQM_02_booking-confirmed.json` | `/booking-confirmed` | Slot booked / joined queue | 07 Booking Confirmed | `user_email` |
| 03 | `ECQM_03_your-turn.json` | `/your-turn` | Bay freed → next driver promoted | 05 Your Turn | `user_email` |
| 04 | `ECQM_04_charging-started.json` | `/charging-started` | Driver confirms "I've started charging" | 08 Charging Started | `user_email` |
| 05 | `ECQM_05_ten-minute-warning.json` | `/ten-minute-warning` | 10 minutes left in session | 09 10-Minute Warning | `user_email` |
| 06 | `ECQM_06_ev-fully-charged.json` | `/ev-fully-charged` | 45 min elapsed → grace window opens | 02 Charging Time Up | `user_email` |
| 07 | `ECQM_07_driver-escalation.json` | `/driver-escalation` | Grace expired, EV not moved | 03 First Escalation | `user_email` |
| 08 | `ECQM_08_queue-update.json` | `/queue-update` | Driver's queue position changed | 10 Queue Update | `user_email` |
| 09 | `ECQM_09_booking-cancelled.json` | `/booking-cancelled` | Booking cancelled | 06 Booking Cancelled | `user_email` |
| 10 | `ECQM_10_admin-escalation.json` | `/admin-escalation` | Grace expired → ops alert | 04 Admin Alert | `admin_email` (fallback `facilities@mtn.com`) |

### Escalation timeline (matches your Admin Alert template)

```
Session ends (45 min)          → 06 Charging Time Up        (reminder 1)
   └─ 10-min grace expires     → 07 Final Reminder (driver) (reminder 2)
                                  10 Admin Alert (ops)      ← manual follow-up
```

---

## Payload reference (fields your templates use)

Every webhook POST includes:

```json
{
  "event_type": "ev_fully_charged",
  "user": { "id": "…", "email": "…", "name": "…", "push_subscription": null },
  "user_name": "Ada Obi",
  "user_email": "ada@mtn.com",
  "name": "Ada Obi",
  "email": "ada@mtn.com",
  "message": "…",
  "station": "Bay 1",
  "grace_minutes": 10,
  "charge_minutes": 45,
  "queue_position": 3,
  "end_time": "1:45 PM",
  "when": "2026-09-25",
  "byAdmin": "false",
  "timestamp": "2026-09-25T13:04:11.000Z",
  "secret": "…"
}
```

Notes:
- `name`/`email` (top level) exist for template 01's `{{ $json.name }}` /
  `{{ $json.email }}`.
- Event-specific fields: `end_time` on charging-started & ten-minute-warning;
  `queue_position` on booking-confirmed (when queued), queue-update and
  admin-escalation; `when` on booking-confirmed, queue-update,
  booking-cancelled, slot-reminder.
- Missing fields render blank in email clients — that's safe; each field is
  only used by the template that gets it.

### Admin escalation recipient
Workflow 10 sends to `{{ $json.admin_email }}` with fallback
`facilities@mtn.com`. The app doesn't send `admin_email` yet — either hardcode
your ops mailbox in the **Send Email** node's "To Email" field, or add
`admin_email` via a Set node. (A future app update can emit the admin's address
automatically.)

---

## Editing templates

The HTML files in `templates/` are the source of truth. To change any email:

1. Edit the `.html` file (keep the `{{ $json.* }}` expressions).
2. Rebuild: `bun n8n/build-workflows.ts`
3. Re-import the changed workflow JSON into n8n (or paste the new HTML into the
   Send Email node directly).

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| App shows `n8n: skipped (not set)` | `N8N_WEBHOOK_BASE_URL` missing in Keys tab |
| `n8n: skipped (webhook call failed)` | Workflow not **Active** (404), path typo, n8n unreachable from Convex |
| Execution succeeds, no email | SMTP credential/relay issue — check **Executions → Send Email** node error |
| `{{ $json.field }}` blank in received email | Payload wrapped: the Verify Secret node unwraps `body`; ensure Send Email connects after it |
| Empty executions (dropped) | Secret mismatch — align `EXPECTED_SECRET` with the Keys tab |
| 404 from curl | Used `/webhook-test/…` instead of production `/webhook/…`, or workflow inactive |

---

## Security

- The shared secret is checked **before** any email is sent; spoofed requests
  produce empty executions.
- Webhook URLs are URL-path auth only — set `N8N_WEBHOOK_SECRET` in production.
- Sender `evcharging@mtn.com`: ensure the SMTP relay is authorized (SPF/DKIM)
  for that address or mail will fail / land in spam.
