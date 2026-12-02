# Pro-Code Solutions Test Plan — MTN Nigeria EV Charging Queue Manager

**App:** https://mtnnigeriaevqueuemanager.freebuff.app (prod) · dev: honorable-poodle-984
**Stack:** Vite + React 19 + TS, Tailwind v4, shadcn/ui, Convex + Convex Auth (email OTP + anonymous), Bun, n8n Gmail workflows
**Station time zone:** Africa/Lagos (WAT, UTC+1, no DST). All DB timestamps are UTC epoch ms; all *displayed* station times are WAT.

---

## 1. Test environment & prerequisites

| Item | Value |
|---|---|
| Browsers | Chrome (desktop + Android), Safari (iOS), one Firefox spot-check |
| Viewports | 360×800 (phone), 768 (tablet), 1440 (desktop) |
| Keys tab | `APP_URL=https://mtnnigeriaevqueuemanager.freebuff.app`, `N8N_WEBHOOK_BASE_URL`, `N8N_WEBHOOK_SECRET`, VAPID (or provision via admin → Settings → Push Delivery → one-click) |
| n8n | All 12 Pro-Code Solutions workflows **Active** (incl. new **Pro-Code Solutions 12 · 10 Minutes To Your Turn**), Verify Secret `EXPECTED_SECRET` = `N8N_WEBHOOK_SECRET`, Gmail credential selected |
| Admin seed | Promote the first account to admin (or use roleBootstrap) **before** testing |
| Watch tools | Convex dashboard → Data (bookings, users, notificationLogs) + Logs; n8n Executions list; Gmail inbox |

**Reset between scenarios:** admin cancels/force-starts as needed; unique emails make data isolation automatic.

---

## 2. Test user profiles (minimum 6, +1 optional)

| # | Profile | Email (example) | Purpose |
|---|---|---|---|
| T1 | **Admin / Station Operator** | `admin@facilities.mtn.test` | Every admin flow: Live Ops, queue control, escalations, settings, trash |
| T2 | **Primary driver** (email OTP) | `driver1@mtn.test` | Full happy path: book → start → move |
| T3 | **Second driver** (email OTP) | `driver2@mtn.test` | Queue position 2, competing for slots |
| T4 | **Third driver** (email OTP) | `driver3@mtn.test` | Queue position 3; deep-queue propagation |
| T5 | **Anonymous guest** | (no email) | Anonymous sign-in path, limitations (no email notifications) |
| T6 | **Edge-case driver** | `edge@mtn.test` | late arrival, no-show, cancel edge cases; second device for push |
| T7 (opt) | **Ops mailbox viewer** | has access to `support@evcharging.pro-codesolutions.com` inbox | Verifies Pro-Code Solutions 10 admin escalation routing |

> **3 is the true minimum** (T1–T3) to exercise the queue; **6 covers all features**; T7 only if you can read the ops mailbox.

**Minimum inbox requirements:** T2, T3, T4 each need a reachable inbox (Gmail). T1 needs the ops inbox for escalation mail.

---

## 3. Test cases

### 3.1 Auth & onboarding

| ID | Test | Steps | Expected |
|---|---|---|---|
| AUTH-01 | Email OTP sign-in | Enter T2 email → receive 6-digit code → verify | Code arrives ≤1 min, subject/sender branded "MTN EV Charging (Pro-Code Solutions)" (no freebuff wording), lands on `/dashboard` |
| AUTH-02 | Code expiry | Request code, wait >15 min, verify | Rejected; must request a new code |
| AUTH-03 | Wrong code | Enter 5 correct + 1 wrong digit | Rejected with clear error; can retry |
| AUTH-04 | Resend code | Request twice in a row | Both emails arrive; latest code works, old one may too (15-min window) — no crash |
| AUTH-05 | Anonymous sign-in | Choose anonymous option | Dashboard loads; profile shows "Anonymous"; booking allowed; email features absent/skipped |
| AUTH-06 | Return-to-path | Visit `/dashboard?tab=history` signed out | Redirected to `/auth?returnTo=%2Fdashboard…`; after verify, lands on that exact tab |
| AUTH-07 | Protected routes | Open `/dashboard` signed out (fresh tab) | `/auth` redirect; no flash of protected content |

**Acceptance:** no freebuff branding on the auth card; every OTP email renders the MTN app name.

### 3.2 Slot booking (Charge tab)

| ID | Test | Steps | Expected |
|---|---|---|---|
| BOOK-01 | Today's grid | Open Charge tab | Slots 08:00–16:00 WAT at chosen duration; past tiles show "Passed" and are not clickable |
| BOOK-02 | WAT correctness | At e.g. 15:31 WAT | The 15:30 tile is bookable only if current window; a **2:45 PM tile shows "Passed"** (regression test for the UTC/WAT bug) |
| BOOK-03 | Book a slot | T2 books today 14:00 | Confirmation email Pro-Code Solutions 02 within ~1 min; queue position shown; grid tile turns taken |
| BOOK-04 | Double-book guard | T2 tries a second same-day booking | Blocked with clear message |
| BOOK-05 | Collision guard | T3 books the exact same slot in a second tab at the same time | Exactly one succeeds; loser gets a friendly error |
| BOOK-06 | Weekend closed | View Saturday | No bookable tiles / closed message |
| BOOK-07 | Advance days | Pick a date ≤ max advance | Grid renders for that weekday; booking works |
| BOOK-08 | Past-day guard | Attempt past date via UI navigation | Not offered; direct request rejected server-side |
| BOOK-09 | Join queue (all full) | T2–T4 join queue when grid full | Positions #1, #2, #3 assigned; each sees position on card |
| BOOK-10 | Empty state | Fresh day, all slots past (e.g. evening) | Clear "no slots left today" state, not a blank grid |

**Acceptance:** all times read as WAT; no slot in the past is selectable; emails reference durations only (never wrong clock times).

### 3.3 Turn & charging lifecycle (core scenario)

**Setup:** admin sets 2+ bays available, T2–T4 queued, today.

| ID | Test | Steps | Expected |
|---|---|---|---|
| TURN-01 | Your-turn promotion | T1 cancels the holder of Bay 1 (or completes a session) | T2 (queue #1) instantly gets: in-app "Your turn", email **Pro-Code Solutions 03 · Your Turn** ("plug in now"), bay shows assigned; T3/T4 get Pro-Code Solutions 08 queue update to #1/#2 |
| TURN-02 | Start charging | T2 taps **"I've started charging"** | Status → Charging now; countdown starts at full duration; email Pro-Code Solutions 04 |
| TURN-03 | 10-min warning | Wait until 10 min remain | T2 gets in-app + email Pro-Code Solutions 05 |
| TURN-04 | Auto-complete | Let timer reach 0 | Status → Fully charged; grace countdown (10:00) starts; email Pro-Code Solutions 06; **bay stays occupied**; queue does NOT advance yet |
| TURN-05 | I've moved my EV | T2 taps the **"I've moved my EV"** button on the Charge card (must exist beside the email CTA) | Bay freed; T3 promoted (TURN-01 chain repeats for T3); Pro-Code Solutions 03 to T3; **admin Bookings row flips to “EV moved”** |
| TURN-05b | Admin marks EV moved (two-way) | T1 taps **Mark EV moved** on a completed session (bay card or Bookings row) while T2's button is still showing | T2's Charge card loses the **I've moved my EV** button immediately (session drops out of myToday); admin row shows **EV moved** badge; bay freed → promotion (Pro-Code Solutions 03/08) |
| TURN-05c | Turn-soon reminder | T3 queued while bay holder has ≤10 min left (or a promoted driver is about to hand over) | T3 gets one **Pro-Code Solutions 12 · 10 Minutes To Your Turn** email + in-app notice with position + expected time; no repeat after it fires |
| TURN-06 | Queue propagation | Repeat until T4 is promoted | Every promotion triggers exactly one Pro-Code Solutions 03 to the promoted driver + queue updates behind; **no duplicate emails** |
| TURN-07 | No-show reclaim | T4 ignores their turn ≥15 min after being promoted | Sweep marks `no_show`, bay freed, "Charging window missed" email (Pro-Code Solutions 09), next driver promoted |
| TURN-08 | Late start | Driver confirms start 20 min after their turn | Session still gets full duration from *start* time |
| TURN-09 | Force-start end time | T1 force-starts a confirmed booking | Session end stamped = start + configured duration (not the old booked window) → Pro-Code Solutions 06 fires on time |

**Acceptance:** exactly one Pro-Code Solutions 03 per promotion; countdowns correct in WAT; grace window enforced as designed.

### 3.4 Cancellations & escalations

| ID | Test | Steps | Expected |
|---|---|---|---|
| CANC-01 | Driver cancels queued entry | T3 (queued) → Cancel | Leaves queue; others' positions shift; Pro-Code Solutions 09 email |
| CANC-02 | Driver cancels bay-holder | Active bay-holder cancels | Bay freed → promotion fires (Pro-Code Solutions 03 to next) |
| CANC-03 | Admin cancel | T1 cancels T2's charging session | T2 gets Pro-Code Solutions 09; if charging, promotion fires |
| CANC-04 | Admin mark charged | T1 taps Mark charged | Pro-Code Solutions 06 to driver + grace starts; promotion deferred to move-confirm |
| CANC-05 | **Staged overstay escalation** | Driver completes but never taps moved | **+10 min (grace expiry):** driver gets final reminder **Pro-Code Solutions 07** (bay still held, queue does not advance). **+20 min (another 10 min):** bay released, queue advances (Pro-Code Solutions 08), every admin gets **Pro-Code Solutions 10** with vehicle reg/phone. Each stage fires **once** |
| CANC-05b | Move stops the clock | Driver (or admin) marks EV moved any time before +20 min | No Pro-Code Solutions 10 ever fires for that session; no Pro-Code Solutions 07 after the move. If a move lands in the instant between the sweep's decision and delivery, the log row shows **skipped** ("superseded — EV marked as moved") and no email/push is sent |
| CANC-05c | Move acknowledges the right session | T2 completes session A, moves it, books again, completes session B, then taps **I've moved my EV** for B | Session B (the live one) gets `releasedAt`; button disappears; no escalation for B — regression for the wrong-booking match |
| CANC-06 | Admin mark EV moved | T1 taps **Mark EV moved** on an awaiting-move session | Bay freed; promotion fires; row flips to **EV moved**; driver's move button disappears |
| CANC-07 | Admin force-start | T1 force-starts a confirmed booking | Session starts now; driver notified (your_turn-style email) |
| CANC-08 | Admin prioritize | T1 moves T4 to queue front | T4's next promotion is first; Pro-Code Solutions 08 confirms #1 |

**Acceptance:** escalation emails exactly once per overstay; admin actions always unblock the queue.

### 3.5 Notifications & n8n

| ID | Test | Steps | Expected |
|---|---|---|---|
| N8N-01 | Webhook routing | Trigger each event type | n8n execution log shows the right workflow (`/your-turn`, `/booking-confirmed`, …) with status 200 |
| N8N-02 | Secret verification | Temporarily mismatch `N8N_WEBHOOK_SECRET` vs `EXPECTED_SECRET` | Emails stop (silently dropped in n8n); restore to fix |
| N8N-03 | No duplicates | Any event with n8n active | Exactly **one** email per event (built-in VLY channel shows "skipped — handled by n8n" in notification logs) |
| N8N-04 | Fallback when n8n off | Deactivate one workflow; trigger event | Built-in branded fallback email is sent instead (different design, same content fields) |
| N8N-05 | Undefined fields | Inspect every email | No "[undefined]", "null", or "NaN" anywhere (queue positions, day ordinals, station names) |
| N8N-06 | Links | Click CTAs in each email | Land on prod domain pages (`/dashboard?tab=charge`, `/help`); never on deprecated `friendly-ermine-41.vly.sh` |
| N8N-07 | **Workflow health check** | Admin → Settings → Notification delivery → **Check now** | All 12 rows green (HTTP 200). Any red row = that exact workflow isn't imported/Active or its webhook path mismatches — fix it in n8n and re-check (probe sends no email) |
| PUSH-01 | Web push | T6 enables push (second device), receives turn + warnings | In-app prompt → OS notification arrives; 404/410 cleanup works |

**Acceptance:** 0 duplicate emails; 0 undefined fields; fonts loaded from `mtnnigeriaevqueuemanager.freebuff.app/fonts` (Gmail will still render fallback system fonts — see §5).

### 3.6 User trash / restore (admin → Users)

| ID | Test | Steps | Expected |
|---|---|---|---|
| TRASH-01 | Soft delete | T1 deletes T3 | T3 vanishes from active list; **Trash section** appears with "1 restorable"; T3 cannot sign in; their completed bookings remain in DB; any bay/queue state is cancelled & freed |
| TRASH-02 | Restore | Trash → Restore T3 | T3 back in active list, can sign in and book immediately |
| TRASH-03 | Delete forever | Trash → Delete forever (confirm dialog) | User + bookings + logs + subs + prefs removed permanently; cannot be restored |
| TRASH-04 | Guard: self | T1 tries deleting self | Blocked ("You can't delete your own account") |
| TRASH-05 | Guard: admin | T1 tries deleting another admin | Blocked — must demote first |
| TRASH-06 | Auto-purge | (Staging only) Temporarily set `USER_TRASH_RETENTION_DAYS` low or backdate `deletedAt`; run sweep | Trashed user purged automatically; `purged-user` action logged |
| TRASH-07 | Live-state detachment | Delete a user whose booking holds a bay | Bay freed instantly; queue advances; no stuck station |

**Acceptance:** no instant permanent deletion anywhere; 30-day restore window visible per user; all dialogs use clear wording ("Move to trash", "Delete forever").

### 3.7 Admin settings & misc

| ID | Test | Steps | Expected |
|---|---|---|---|
| SET-01 | Opening/closing hours | Set 08:00–16:00 (labels say **WAT**) | Grid matches WAT hours |
| SET-02 | Slot duration | Change to 30 min | Grid regenerates; TURN cycle uses 30 min |
| SET-03 | Max queue size | Set 2; third driver joins | Rejected with clear message |
| SET-04 | Bay maintenance | Toggle a bay | Queue logic skips it |
| ANLY-01 | Daily analytics | Admin → Analytics → **Today** / **Last 24 hours** | Stats (avg charge, utilization, sessions, drivers/day, hour histogram) reflect only that window; 7/14/30-day ranges still work |
| MISC-01 | Legal pages | Visit /privacy, /terms, /help | All render, branded, linked from footer/emails |
| MISC-02 | Tab normalization | Deep-link `/dashboard?tab=USERS`, odd casing | Correct tab opens (case-normalized) |
| MISC-03 | Unknown route | Visit /nonsense | Styled 404 |

### 3.8 Cross-cutting

| ID | Test | Expected |
|---|---|---|
| X-01 | Freebuff identifier sweep | No "Built with freebuff"/freebuff.com text in app UI; OTP email shows MTN app name; residual freebuff mentions only in code comments/platform files |
| X-02 | Responsive | All tabs usable at 360 px; SessionCard buttons reachable |
| X-03 | Realtime | Two admins: state changes in one reflect in the other without refresh |
| X-04 | Session persistence | Refresh mid-session keeps login + live countdown |
| X-05 | Performance | Dashboard interactive < 3 s on 4G profile |

---

## 4. End-to-end happy-path script (run once, in order)

1. T1 admin signs in; confirms 2 bays, 45-min slots, 08:00–16:00 WAT.
2. T2, T3, T4 sign in via OTP (AUTH-01) — 3 welcome/OTP emails verified.
3. T2 books today 10:00 WAT (BOOK-03) — Pro-Code Solutions 02 received.
4. T3 books 10:00 too → blocked; T3 joins queue (BOOK-09).
5. T1 marks T2's session started early (force-start) OR T2 arrives at 10:00 and starts (TURN-02).
6. Timer runs → warnings (TURN-03/04) → T2 taps **I've moved my EV** (TURN-05).
7. T3 auto-promoted → Pro-Code Solutions 03 → starts → completes → moves.
8. Queue empty; T1 reviews analytics & notification logs: every event has exactly one "sent" email row (N8N-03/05).

---

## 5. Known limitations / out of scope

- **Gmail strips `@font-face`** — MTN Brighter Sans will *not* render inside Gmail regardless of hosting (Google Fonts, self-host, base64 is also stripped). Self-hosted files at `/fonts/` (already live, CORS `*`) are correct for Apple Mail/some clients; in Gmail the templates gracefully fall back to Arial/Helvetica. Hosting elsewhere will not change Gmail. Render-fidelity test = N8N-05 links/fields only, not typeface.
- **No-show auto-reclaim** fires after `NO_SHOW_GRACE_MINUTES` (15) from the driver's turn/slot start — verify TURN-07 rather than assuming a stall.
- OTP email sender/domain is platform-managed; only the **app name** shown inside is configurable (`VLY_APP_NAME`/fallback).
- Web push requires HTTPS + user permission; iOS needs "Add to Home Screen" (PWA install) first.
