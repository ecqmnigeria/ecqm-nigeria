# n8n Workflows for Pro-Code Solutions EV Charging

The app fires every notification event as a JSON **POST to `{N8N_WEBHOOK_BASE_URL}/{event}`**.
Each event has a ready-made n8n workflow you can import in seconds.

## Where to get the workflows

The importable JSON files live in **`public/n8n-workflows/`** in the project —
this folder is indexed by the editor's file tree (and shipped as static app
assets), so you can open and copy each JSON right from the tree. The build
source stays in `n8n/templates/` + `n8n/build-workflows.ts`.

| # | File | Webhook path | Fired when |
|---|------|--------------|------------|
| 01 | `Pro-Code Solutions_01_welcome.json` | `/welcome` | First profile save → onboarding email |
| 02 | `Pro-Code Solutions_02_booking-confirmed.json` | `/booking-confirmed` | Slot booked or driver joins queue |
| 03 | `Pro-Code Solutions_03_your-turn.json` | `/your-turn` | Bay freed → next driver promoted |
| 04 | `Pro-Code Solutions_04_charging-started.json` | `/charging-started` | Driver confirms "I've started charging" |
| 05 | `Pro-Code Solutions_05_ten-minute-warning.json` | `/ten-minute-warning` | 10 minutes left in session |
| 06 | `Pro-Code Solutions_06_ev-fully-charged.json` | `/ev-fully-charged` | Session complete → grace window starts |
| 07 | `Pro-Code Solutions_07_driver-escalation.json` | `/driver-escalation` | Grace expired → final reminder to driver |
| 08 | `Pro-Code Solutions_08_queue-update.json` | `/queue-update` | Driver's queue position changed |
| 09 | `Pro-Code Solutions_09_booking-cancelled.json` | `/booking-cancelled` | Booking cancelled (driver or admin) |
| 10 | `Pro-Code Solutions_10_admin-escalation.json` | `/admin-escalation` | Driver overstayed → ops alert to facilities |

> **Links in every email:** CTA buttons deep-link to `/dashboard?tab=…`, the
> **Help Center** button opens `/help`, and the legal pages live at `/privacy`
> and `/terms` — those last two are the URLs Google asks for in the OAuth
> consent-screen verification form.

## Import steps (click-by-click)

1. Open `public/n8n-workflows/` in the editor's file tree and copy each JSON
   (or download it).
2. In n8n: **Workflows → ⋯ (top-right) → Import from File** — or drag the JSON
   onto an empty canvas (Ctrl/Cmd+V with the JSON copied also works). Repeat for each file.
3. Each workflow is **Pro-Code Solutions Event (Webhook) → Verify Secret → Send Gmail**:
   - **Send Gmail** node: connect your **Gmail credential** (OAuth2 — n8n walks
     you through "Sign in with Google"; a regular Gmail account can send ~500
     emails/day, Google Workspace ~2,000). The nodes ship with the credential
     name "Gmail account (Pro-Code Solutions)" — create your Gmail credential with that
     name, or pick your own in each node.
   - Sender name shows as **Pro-Code Solutions EV Charging**; emails come from your Gmail
     account's address (Gmail always sends from the connected account).
   - **Verify Secret** node: replace the empty `EXPECTED_SECRET = ''` with your
     `N8N_WEBHOOK_SECRET` value (or leave it empty to skip the check).
   - **Admin Escalation** only: recipient is `{{ $json.admin_email || "support@evcharging.pro-codesolutions.com" }}`
     — change `support@evcharging.pro-codesolutions.com` to your real ops mailbox.
4. **Save** each workflow, then toggle it **Active**. n8n returns 404 for
   inactive production webhooks, so this step is mandatory.

## Environment variables (Keys tab)

| Variable | Required | Purpose |
|---|---|---|
| `N8N_WEBHOOK_BASE_URL` | **Yes** | n8n base URL, no trailing slash, no event path — e.g. `https://n8n.yourcompany.com/webhook` |
| `N8N_WEBHOOK_SECRET` | Recommended | Any long random string; sent as `secret` in every payload and checked by Verify Secret |
| `APP_URL` | **Yes** (for working buttons) | This app's **public** URL, no trailing slash — use `https://mtnnigeriaevqueuemanager.freebuff.app` (the domain you actually open the app on). Injected as `app_url` in every payload so the email CTA buttons and `@font-face` URLs resolve. Every template also carries this URL as a hardcoded fallback, so buttons work even if `APP_URL` is empty |

## Test without booking anything

```bash
curl -X POST https://n8n.yourcompany.com/webhook/ev-fully-charged \
  -H "Content-Type: application/json" \
  -d '{
    "event_type":"ev_fully_charged",
    "user":{"id":"test","email":"you@mtn.com","push_subscription":null},
    "user_name":"Test Driver","user_email":"you@mtn.com",
    "message":"Test from Pro-Code Solutions",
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
  "app_url": "https://friendly-ermine-41.vly.sh",
  "message": "…",
  "grace_minutes": "10", "charge_minutes": "45", "queue_position": "3", "end_time": "1:45 PM",
  "station": "Bay 1", "when": "2026-09-28",
  "timestamp": "…", "secret": "…"
}
```

| Event | Extra fields |
|---|---|
| `welcome` | `name`, `chargeMinutes`/`charge_minutes` |
| `booking_confirmed` | `when`, `station`, `chargeMinutes`, `queuePosition` (+ snake_case aliases). For a direct slot booking `station` is the assigned bay name and `queuePosition` is the **day ordinal** (first booking that day = 1, second = 2, …); for queued bookings it's the FIFO position |
| `your_turn` | `station`, `chargeMinutes`, `graceMinutes` |
| `charging_started` | `station`, `endTime`, `chargeMinutes` |
| `reminder` | `when`, `station` |
| `ev_fully_charged` | `station`, `graceMinutes` |
| `almost_done` | `station` |
| `queue_update` | `when`, `queuePosition` (always present) |
| `cancelled` | `when`, `byAdmin`, `userName`, `userEmail`, `vehicleReg`, `phone` |
| `driver_escalation` | `station`, `graceMinutes`, `queuePosition` |
| `admin_escalation` | `station`, `userName`, `userEmail`, `vehicleReg`, `phone`, `completedAt` |

Templates use the top-level snake_case fields (`{{ $json.user_name }}`,
`{{ $json.grace_minutes }}`, …) with camelCase fallbacks inside the payload.
Every template also carries expression fallbacks (e.g. `{{ $json.station || "the station" }}`)
so a missing field can never render as `[undefined]`.

## Email fonts (MTN Brighter Sans)

The fonts live in `public/fonts/` in this project and are served at
`https://mtnnigeriaevqueuemanager.freebuff.app/fonts/MTNBrighterSans-*.ttf`.
Every template's `@font-face` hardcodes this production URL directly, so the
font is always served by the app itself — no external CDN and no dependency on
the `APP_URL` variable.

> **Gmail caveat:** Gmail strips `@font-face` from all email HTML and renders
> the fallback system fonts instead — no workaround exists for Gmail. Apple
> Mail, iOS Mail and Thunderbird will display the real MTN Brighter Sans.

## Escalation timeline (2 automated reminders)

1. Session end → **Charging Time Up** (reminder 1) — the `/ev-fully-charged` workflow
2. Grace expires → **Final Reminder** to driver (reminder 2) — `/driver-escalation`
3. Still not moved → **Ops Alert** to facilities — `/admin-escalation`
   (recipient `{{ $json.admin_email || "support@evcharging.pro-codesolutions.com" }}`)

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
| Can't find the workflows | They live in `public/n8n-workflows/` in the file tree (that folder is always indexed) |
| `n8n: skipped (not set)` in Recent deliveries | `N8N_WEBHOOK_BASE_URL` not saved in Keys tab |
| `webhook call failed` | Workflow not **Active** (404), wrong path, or n8n unreachable |
| Email never arrives despite `n8n: sent` | Check n8n Executions — the Gmail credential (re-auth) is the usual culprit |
| Payload empty in n8n expressions | The Verify Secret code node unwraps `$json.body` — reference fields directly (`{{ $json.user_name }}`) |

## Customizing the email design

Each workflow's **Send Gmail** node contains the full HTML template inline
(**Message** field, expression editor). Edit it right in n8n, or edit the
source HTML in `n8n/templates/` and run `bun n8n/build-workflows.ts` to
regenerate all 10 JSONs, then copy the changed ones from `n8n/workflows/`
into `public/n8n-workflows/` so they appear in the editor tree again.
