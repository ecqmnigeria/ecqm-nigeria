# n8n Workflows for MTN ECQM

The app fires every notification event as a JSON **POST to `{N8N_WEBHOOK_BASE_URL}/{event}`**.
Each event has a ready-made n8n workflow you can import in seconds.

## Where to get the workflows

**⬇️ Download page: open `/n8n-workflows/` in the app preview.**

That page lists all 11 workflow JSONs with one-click download links, import
steps, the env-var setup and the escalation timeline. The raw files are at:

| # | File | Webhook path | Fired when |
|---|------|--------------|------------|
| 01 | [`ECQM_01_welcome.json`](../public/n8n-workflows/ECQM_01_welcome.json) | `/welcome` | First profile save → onboarding email |
| 02 | [`ECQM_02_ev-fully-charged.json`](../public/n8n-workflows/ECQM_02_ev-fully-charged.json) | `/ev-fully-charged` | Session complete → grace window starts |
| 03 | [`ECQM_03_your-turn.json`](../public/n8n-workflows/ECQM_03_your-turn.json) | `/your-turn` | Bay freed → next driver promoted |
| 04 | [`ECQM_04_booking-confirmed.json`](../public/n8n-workflows/ECQM_04_booking-confirmed.json) | `/booking-confirmed` | Slot booked or driver joins queue |
| 05 | [`ECQM_05_charging-started.json`](../public/n8n-workflows/ECQM_05_charging-started.json) | `/charging-started` | Driver confirms "I've started charging" |
| 06 | [`ECQM_06_slot-reminder.json`](../public/n8n-workflows/ECQM_06_slot-reminder.json) | `/slot-reminder` | 15-minute slot reminder |
| 07 | [`ECQM_07_booking-cancelled.json`](../public/n8n-workflows/ECQM_07_booking-cancelled.json) | `/booking-cancelled` | Booking cancelled (driver or admin) |
| 08 | [`ECQM_08_queue-update.json`](../public/n8n-workflows/ECQM_08_queue-update.json) | `/queue-update` | Driver's queue position changed |
| 09 | [`ECQM_09_ten-minute-warning.json`](../public/n8n-workflows/ECQM_09_ten-minute-warning.json) | `/ten-minute-warning` | 10 minutes left in session |
| 10 | [`ECQM_10_driver-escalation.json`](../public/n8n-workflows/ECQM_10_driver-escalation.json) | `/driver-escalation` | Grace expired → final reminder to driver |
| 11 | [`ECQM_11_admin-escalation.json`](../public/n8n-workflows/ECQM_11_admin-escalation.json) | `/admin-escalation` | Driver overstayed → ops alert to facilities |

(If the app is running at `https://your-app.vly.sh`, the files are served at
`https://your-app.vly.sh/n8n-workflows/ECQM_01_welcome.json`, etc.)

## Import steps (click-by-click)

1. Open `/n8n-workflows/` in the app preview and download all 11 JSON files.
2. In n8n: **Workflows → ⋯ (top-right) → Import from File** — or drag the JSON
   onto an empty canvas. Repeat for each file.
3. Each workflow is **Webhook → Verify Secret → Send Email**:
   - **Send Email** node: create/select your SMTP credential (call it **MTN SMTP**).
     The default sender is `evcharging@mtn.com` — change the *From* field if needed.
   - **Verify Secret** node: replace the empty `EXPECTED_SECRET = ''` with your
     `N8N_WEBHOOK_SECRET` value (or leave it empty to skip the check).
   - **Admin Escalation** only: recipient is `{{ $json.admin_email || "facilities@mtn.com" }}`
     — change `facilities@mtn.com` to your real ops mailbox.
4. **Save** each workflow, then toggle it **Active**. n8n returns 404 for
   inactive production webhooks, so this step is mandatory.

## Environment variables (Keys tab)

| Variable | Required | Purpose |
|---|---|---|
| `N8N_WEBHOOK_BASE_URL` | **Yes** | n8n base URL, no trailing slash, no event path — e.g. `https://n8n.yourcompany.com/webhook` |
| `N8N_WEBHOOK_SECRET` | Recommended | Any long random string; sent as `secret` in every payload and checked by Verify Secret |

## Test without booking anything

```bash
curl -X POST https://n8n.yourcompany.com/webhook/ev-fully-charged \
  -H "Content-Type: application/json" \
  -d '{
    "event_type":"ev_fully_charged",
    "user":{"id":"test","email":"you@mtn.com","push_subscription":null},
    "user_name":"Test Driver","user_email":"you@mtn.com",
    "message":"Test from ECQM",
    "station":"Bay 1","graceMinutes":"10","grace_minutes":"10",
    "timestamp":"2026-09-28T13:00:00Z","secret":"YOUR_SECRET"
  }'
```

A 200 + delivered email = workflow side done.

## Payload reference

Every event POSTs the same envelope; extra fields vary:

```json
{
  "event_type": "ev_fully_charged",
  "user": { "id": "jd7…", "email": "driver@mtn.com", "name": "Driver", "push_subscription": null },
  "user_name": "Driver",
  "user_email": "driver@mtn.com",
  "name": "Driver",
  "email": "driver@mtn.com",
  "message": "…",
  "grace_minutes": "10", "charge_minutes": "45", "queue_position": "3", "end_time": "1:45 PM",
  "station": "Bay 1", "when": "2026-09-28",
  "timestamp": "…", "secret": "…"
}
```

| Event | Extra fields |
|---|---|
| `welcome` | `name`, `chargeMinutes`/`charge_minutes` |
| `booking_confirmed` | `when`, `station`, `chargeMinutes`, `queuePosition` (+ snake_case aliases) |
| `your_turn` | `station`, `chargeMinutes` |
| `charging_started` | `station`, `endTime`, `chargeMinutes` |
| `reminder` | `when`, `station` |
| `ev_fully_charged` | `station`, `graceMinutes` |
| `almost_done` | `station` |
| `queue_update` | `when`, `queuePosition` |
| `cancelled` | `when`, `byAdmin`, `userName`, `userEmail`, `vehicleReg`, `phone` |
| `driver_escalation` | `station`, `graceMinutes`, `queuePosition` |
| `admin_escalation` | `station`, `userName`, `userEmail`, `vehicleReg`, `phone`, `completedAt` |

Templates use the top-level snake_case fields (`{{ $json.user_name }}`,
`{{ $json.grace_minutes }}`, …) with camelCase fallbacks inside the payload.

## Escalation timeline (2 automated reminders)

1. Session end → **Charging Time Up** (reminder 1) — the `/ev-fully-charged` workflow
2. Grace expires → **Final Reminder** to driver (reminder 2) — `/driver-escalation`
3. Still not moved → **Ops Alert** to facilities — `/admin-escalation`
   (recipient `{{ $json.admin_email || "facilities@mtn.com" }}`)

## Verify the app → n8n connection

1. Set the env vars in the Keys tab.
2. Trigger any event (book a slot, or the curl above).
3. Admin dashboard → **Settings → Notification delivery**: the *n8n webhooks*
   chip flips to **Active** once `N8N_WEBHOOK_BASE_URL` exists.
4. **Recent deliveries** shows per-channel results:
   - `n8n: sent` → POST succeeded
   - `n8n: skipped (N8N_WEBHOOK_BASE_URL not set)` → env var missing
   - `n8n: skipped (webhook call failed)` → wrong URL, n8n down, or workflow inactive
5. n8n **Executions** tab shows every received call and node errors.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Can't find the workflows | They're served from the app: open `/n8n-workflows/` in the preview |
| `n8n: skipped (not set)` in Recent deliveries | `N8N_WEBHOOK_BASE_URL` not saved in Keys tab |
| `webhook call failed` | Workflow not **Active** (404), wrong path, or n8n unreachable |
| Email never arrives despite `n8n: sent` | Check n8n Executions — SMTP credential is the usual culprit |
| Payload empty in n8n expressions | The Verify Secret code node unwraps `$json.body` — reference fields directly (`{{ $json.user_name }}`) |

## Customizing the email design

Each workflow's **Send Email** node contains the full HTML template inline.
Edit it right in n8n (Expression editor), or ask me to regenerate the files —
they live in `public/n8n-workflows/` and are rebuilt with the persistent file
tools, so they survive redeploys.
