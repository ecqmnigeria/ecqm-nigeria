# n8n Email Setup for MTN Pro-Code Solutions

> **TL;DR:** Ready-to-import workflow JSONs for all 10 events live in
> [`n8n/workflows/`](n8n/workflows/) in the project file tree (open it in the
> editor). Import them, connect a **Gmail credential** on each **Send Gmail**
> node, paste the shared secret into each **Verify Secret** node, activate.
> Full guide: [`n8n/README.md`](n8n/README.md). Everything
> below explains how the integration works and how to build workflows from scratch.

The app fires every notification event as a JSON **POST to an n8n webhook**, and
n8n handles email delivery (SMTP, Gmail, SendGrid, Mailgun — whatever your n8n
instance is wired to). This gives you full control over templates, retries and
routing.

---

## 1. Set the environment variables (Keys tab)

In the Freebuff project **Keys / API keys** UI, add:

| Variable | Required | Example | Purpose |
|---|---|---|---|
| `N8N_WEBHOOK_BASE_URL` | **Yes** | `https://n8n.yourcompany.com/webhook` | Base URL; the app appends the event path |
| `N8N_WEBHOOK_SECRET` | Recommended | any long random string | Included in every payload as `secret`; your n8n workflow checks it |

> ⚠️ Do **not** include a trailing slash in `N8N_WEBHOOK_BASE_URL` and do **not**
> include the event path — the app appends `/ev-fully-charged`, etc. automatically.

If your n8n instance uses **two URLs** (test vs production): production webhooks
are only active after you click **Active** on the workflow. Use the *production*
URL base (it contains `/webhook/`, not `/webhook-test/`).

---

## 2. Create the workflows — import the ready-made JSONs (or build from scratch)

**Fastest path:** import the 10 ready-made workflow files from
[`n8n/workflows/`](n8n/workflows/) in the project file tree (one per event,
pre-wired with secret check and branded MTN templates) — see
[`n8n/README.md`](n8n/README.md) for the click-by-click guide, then skip to
section 4.

### Building from scratch (reference)

The app POSTs to `{N8N_WEBHOOK_BASE_URL}/{event}`:

| Event | Path | Fired when |
|---|---|---|
| `booking_confirmed` | `/booking-confirmed` | A slot is booked or driver joins the queue |
| `your_turn` | `/your-turn` | A bay frees up and the next driver is promoted |
| `charging_started` | `/charging-started` | Driver confirms "I've started charging" |
| `reminder` | `/slot-reminder` | 15-minute slot reminder |
| `ev_fully_charged` | `/ev-fully-charged` | Session complete → move-EV grace window starts |
| `queue_update` | `/queue-update` | Driver's queue position changed |
| `cancelled` | `/booking-cancelled` | Booking cancelled (by driver or admin) |
| `admin_escalation` | `/admin-escalation` | Driver overstayed grace period → ops alert |
| `driver_escalation` | `/driver-escalation` | Grace expired → final reminder to driver |
| `almost_done` | `/ten-minute-warning` | 10 minutes left in session |
| `welcome` | `/welcome` | First profile save → onboarding email |

**Recommended structure:** one workflow per event (easier debugging), or a single
workflow with one **Webhook** node per path feeding a shared **Send Email** node.

### Node-by-node for a single-event workflow (e.g. `/ev-fully-charged`)

1. **Webhook** node
   - HTTP Method: `POST`
   - Path: `ev-fully-charged` (must match exactly — the app builds the URL)
   - Response Mode: `Immediately` (important — the app only waits 5 seconds)
2. **(Recommended) IF / Code node — verify the secret**
   - Condition: `{{ $json.body.secret === 'YOUR_N8N_WEBHOOK_SECRET' }}`
   - Note: n8n puts the JSON payload under `$json.body` when the Content-Type is
     `application/json`. All fields below assume `$json.body.*`.
3. **Send Email** node (or Gmail / SendGrid / Mailgun node)
   - To: `{{ $json.body.user.email }}`
   - Subject: e.g. `⚡ Fully charged — move your EV within {{ $json.body.graceMinutes }} min`
   - Body (HTML): your branded template using the payload fields below
4. Connect nodes, **Save**, then toggle the workflow **Active**.

Repeat for each event path with its own subject/template. Tip: duplicate the
workflow and just change the Webhook path + subject — the recipient/secret logic
is identical.

---

## 3. The JSON payload your workflows receive

Every event POSTs the same envelope (extra fields vary by event):

```json
{
  "event_type": "ev_fully_charged",
  "user": {
    "id": "jd7…",
    "email": "driver@mtn.com",
    "push_subscription": null
  },
  "message": "Your EV is fully charged! Please move your vehicle from Bay 1 within 10 minutes.",
  "when": "2026-09-25",
  "station": "Bay 1",
  "graceMinutes": "10",
  "timestamp": "2026-09-25T13:04:11.000Z",
  "secret": "…N8N_WEBHOOK_SECRET…"
}
```

Field reference by event:

| Event | Extra fields |
|---|---|
| `booking_confirmed` | `when` (date), `station` (sometimes), `chargeMinutes`, `queuePosition` |
| `your_turn` | `station`, `chargeMinutes` |
| `charging_started` | `station`, `endTime` ("1:45 PM"), `chargeMinutes` |
| `reminder` | `when`, `station` |
| `ev_fully_charged` | `station`, `graceMinutes` |
| `queue_update` | `when`, `queuePosition` |
| `cancelled` | `when`, `byAdmin` ("true"/"false"), `userName`, `userEmail`, `vehicleReg`, `phone` |
| `admin_escalation` | `station`, `userName`, `userEmail`, `vehicleReg`, `phone`, `completedAt` |
| `welcome` | `name`, `chargeMinutes` |

`user.email` is the recipient. It is always present except for some anonymous
guest sessions (guard with an IF node if you use guest sign-in).

---

## 4. Test without booking anything

```bash
curl -X POST https://n8n.yourcompany.com/webhook/ev-fully-charged \
  -H "Content-Type: application/json" \
  -d '{
    "event_type":"ev_fully_charged",
    "user":{"id":"test","email":"you@mtn.com","push_subscription":null},
    "message":"Test from Pro-Code Solutions",
    "station":"Bay 1","graceMinutes":"10",
    "timestamp":"2026-09-25T13:00:00Z","secret":"YOUR_SECRET"
  }'
```

If you get a 200 and the email arrives, the workflow side is done.

---

## 5. Verify the app → n8n connection

1. Set the env vars in the Keys tab.
2. Book a slot in the app (or wait for any real event).
3. Admin dashboard → **Settings → Notification delivery**: the *n8n webhooks*
   chip flips to **Active** once `N8N_WEBHOOK_BASE_URL` exists.
4. **Recent deliveries** lists each event with per-channel results:
   - `n8n: sent` → POST succeeded (n8n accepted it)
   - `n8n: skipped (N8N_WEBHOOK_BASE_URL not set)` → env var missing
   - `n8n: skipped (webhook call failed)` → URL wrong, n8n down, or workflow
     inactive (n8n returns 404 for inactive production webhooks)
5. n8n side: **Executions** tab shows every received call and node-by-node
   errors.

---

## 6. Troubleshooting checklist

| Symptom | Fix |
|---|---|
| `n8n: skipped (not set)` in Recent deliveries | `N8N_WEBHOOK_BASE_URL` not saved in Keys tab |
| `webhook call failed` | Workflow not **Active** (404), wrong path spelling, or n8n unreachable from Convex's cloud |
| Email never arrives despite `n8n: sent` | Check n8n Executions — the Send Email node's SMTP credentials are the usual culprit |
| Payload empty in n8n expressions | Reference `{{ $json.body.fieldName }}` (body-wrapped), not `{{ $json.fieldName }}` |
| Suspected spoofed calls | Enable the secret check (step 2 of node setup) and set `N8N_WEBHOOK_SECRET` on both sides |

---

## 7. What still works without n8n

- **In-app notifications** — always on (the bell menu).
- **Web Push** — works once VAPID keys are provisioned (admin Settings →
  "Enable Web Push" button; self-provisions, no env vars needed).
- **Direct email** — disabled by default now; if you ever want it back without
  n8n, the VLY integration path still exists as a fallback. With n8n configured,
  n8n is the primary channel and you control everything downstream of it.
