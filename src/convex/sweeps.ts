import { internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  GRACE_PERIOD_MINUTES,
  MOVE_CODE_AFTER_MINUTES,
  NO_SHOW_GRACE_MINUTES,
  READY_WARNING_MINUTES,
  TURN_SOON_MINUTES,
  USER_TRASH_RETENTION_DAYS,
  combineTs,
  isWeekday,
  todayKey,
  fmtTime,
  gunLabel,
  pricingFrom,
} from "./util";
import { getSettingsOrDefault } from "./helpers";
import { chargeSessionEnergy, chargeWallet } from "./wallet";
import {
  getQueue,
  gunText,
  isOpenForBookings,
  locationText,
  notifyUser,
  promoteNextAtStation,
  promoteNextInQueue,
  renumberQueue,
  releaseStation,
} from "./bookingCore";

/**
 * Escalation/reminder decisions older than this (sweep outage, days-old test
 * rows, pre-rework data) are closed out silently — never emailed after the
 * fact. 12 h comfortably covers a same-day session (station closes 20:00 WAT).
 */
const ESCALATION_WINDOW_MS = 12 * 3_600_000;

/**
 * Runs every minute and drives the whole charging lifecycle:
 *
 *  1. Auto-complete sessions that reached 45 min (full charge) → notify driver
 *     (in-app + email) and start the 10-minute move-EV grace window.
 *  2. Send the "10 minutes left" heads-up to the charging driver.
 *  3. Staged escalation for a driver who didn't move their EV:
 *     +10 min after completion → final reminder to the driver (ECQM 07),
 *     +20 min (another 10 minutes later) → bay released, queue advanced
 *     (ECQM 08) and ops escalated (ECQM 10).
 *  4. Auto-start session timer check is driver-driven; queued drivers whose day
 *     has ended are cancelled.
 *  5. No-show reclaim: a promoted driver who never confirms "I've started
 *     charging" within NO_SHOW_GRACE_MINUTES loses the bay and the queue
 *     advances (prevents a stalled "Your Turn" from freezing the station).
 *  6. "10 minutes to your turn" reminders: queued drivers whose projected
 *     turn is within the window get a one-time heads-up (ECQM 12).
 *  7. Trashed users past the retention window are purged permanently.
 */
export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const today = todayKey();
    const actions: string[] = [];

    // All bookings that are mid-flight, across recent days (today + yesterday
    // edge). Querying by status keeps the scan small.
    const charging = await ctx.db
      .query("bookings")
      .withIndex("by_status", (q) => q.eq("status", "charging"))
      .collect();

    const settingsRow = await getSettingsOrDefault(ctx);
    const sessionMs = settingsRow.slotDurationMinutes * 60_000;

    // Close of business: past the configured closing time (or on a weekend),
    // every gun's daily "available" marking is cleared automatically. Until
    // the admin re-marks guns available after the next morning's physical
    // check, nothing is bookable — the fleet can't linger open overnight.
    const closeTs = combineTs(today, settingsRow.closingTime);
    if (now >= closeTs || !isWeekday(today)) {
      const fleet = await ctx.db.query("chargingStations").collect();
      for (const s of fleet) {
        if (s.adminOpen === true) {
          await ctx.db.patch(s._id, { adminOpen: false });
          actions.push(`close-of-business:${s._id}`);
        }
      }
    }

    for (const b of charging) {
      // Defensive: a session stored without an end time (e.g. force-started
      // before the grid stamped one) derives it from the session start so
      // "Charging Time Up" can never be skipped, whatever the slot duration.
      let slotEnd = b.slotEndTime;
      if (slotEnd === undefined) {
        if (b.chargingStartedAt === undefined) continue;
        slotEnd = b.chargingStartedAt + sessionMs;
        await ctx.db.patch(b._id, { slotEndTime: slotEnd, updatedAt: now });
      } else if (b.chargingStartedAt !== undefined) {
        // The session length is the driver's chosen length when they picked
        // one (capped at one hour), otherwise the admin's configured default.
        // The end is pinned to the actual start + that length, which also
        // repairs sessions booked under an older duration.
        const pinnedEnd =
          b.chargingStartedAt +
          (b.requestedMinutes ?? settingsRow.slotDurationMinutes) * 60_000;
        if (Math.abs(slotEnd - pinnedEnd) > 60_000) {
          slotEnd = pinnedEnd;
          await ctx.db.patch(b._id, { slotEndTime: slotEnd, updatedAt: now });
          actions.push(`retime:${b._id}`);
        }
      }
      const minsLeft = (slotEnd - now) / 60_000;

      // 2. 10-minute warning.
      if (
        !b.readyNotifiedAt &&
        minsLeft > 0 &&
        minsLeft <= READY_WARNING_MINUTES
      ) {
        await ctx.db.patch(b._id, { readyNotifiedAt: now, updatedAt: now });
        actions.push(`warning:${b._id}`);
        const station = b.stationId ? await ctx.db.get(b.stationId) : null;
        await notifyUser(ctx, {
          userId: b.userId,
          bookingId: b._id,
          type: "almost_done",
          title: "10 minutes left",
          message: `Your charging session has 10 minutes remaining. Please get ready to move your EV when the full-charge alert arrives.`,          payload: {
            station: gunText(station),
            location: locationText(station),
            endTime: fmtTime(slotEnd),
          },
        });
      }

      // 1. Auto-complete at session end (EV considered fully charged).
      if (minsLeft <= 0) {
        const station = b.stationId ? await ctx.db.get(b.stationId) : null;
        // Pay-as-you-go settlement: energy delivered = charger power × actual
        // charging time, billed at the admin's coins-per-kWh rate. Coins come
        // out of the wallet; anything the wallet can't cover becomes debt.
        const settled = await chargeSessionEnergy(ctx, {
          userId: b.userId,
          bookingId: b._id,
          gunLabel: gunText(station),
          startedAt: b.chargingStartedAt ?? now,
          endedAt: now,
        });
        const kwh = settled.kwh;
        const coinsDue = settled.coins;
        await ctx.db.patch(b._id, {
          status: "completed",
          completedAt: now,
          notifiedFullyCharged: true,
          graceDeadline: now + GRACE_PERIOD_MINUTES * 60_000,
          energyKwh: kwh,
          coinsCharged: coinsDue,
          settledAt: now,
          updatedAt: now,
        });
        if (station && station.currentBookingId === b._id) {
          // Keep the bay "occupied" during the grace window — the driver's EV
          // is still physically there. It flips to available when they confirm
          // the move, or when an admin clears it after escalation.
          await ctx.db.patch(station._id, { status: "occupied" });
        }
        actions.push(`auto-complete:${b._id}`);
        await notifyUser(ctx, {
          userId: b.userId,
          bookingId: b._id,
          type: "fully_charged",
          title: "Fully charged — move your EV",
          message: `Your EV is fully charged! Please move your vehicle from ${gunText(station)} within ${GRACE_PERIOD_MINUTES} minutes.`,
          payload: {
            station: gunText(station),
            location: locationText(station),
            graceMinutes: GRACE_PERIOD_MINUTES,
            // Fully-charged time ("Fully charged at" row in the email) and
            // the session duration ("Session length") so neither renders as
            // an em-dash in the branded fully_charged template.
            completedAt: fmtTime(now),
            chargeMinutes: b.requestedMinutes ?? settingsRow.slotDurationMinutes,
            // Wallet receipt for this session.
            kwh: String(kwh),
            coinsCharged: String(coinsDue),
            walletCoins: String(settled.coinsLeft),
            debtCoins: String(settled.debt),
          },
        });
        // Bay is still physically blocked by the EV, so the queue is NOT
        // advanced yet — it advances when the driver confirms the move (or an
        // admin clears the bay after escalation).
      }
    }

    // 2b. No-show reclaim: a driver was promoted into a bay (turn told) but
    // never confirmed "I've started charging". After the no-show window the
    // bay is released and the queue advances so the next driver gets their
    // "Your Turn" notification as due.
    const confirmedRows = await ctx.db
      .query("bookings")
      .withIndex("by_status", (q) => q.eq("status", "confirmed"))
      .collect();
    for (const b of confirmedRows) {
      if (b.isQueued || b.stationId === undefined) continue;
      if (b.chargingStartedAt !== undefined) continue;
      // Count from the later of when the driver was told it's their turn
      // (promoted bookings) or their booked slot start (direct bookings),
      // so someone promoted slightly early isn't penalised.
      const readyAt = Math.max(b.turnAt ?? 0, b.slotStartTime ?? 0);
      if (readyAt === 0 || now - readyAt <= NO_SHOW_GRACE_MINUTES * 60_000) continue;
      const station = await ctx.db.get(b.stationId);
      if (!station || station.currentBookingId !== b._id) continue;
      await ctx.db.patch(b._id, {
        status: "no_show",
        stationId: undefined,
        updatedAt: now,
      });
      await ctx.db.patch(station._id, {
        status: "available",
        currentBookingId: undefined,
      });
      // A freed bay serves its own gun waitlist first (drivers who booked
      // this exact gun); the global queue only advances when that list is
      // empty — the promote below still handles that case.
      await promoteNextAtStation(ctx, station._id, b.bookingDate, now);
      actions.push(`no-show:${b._id}`);
      await notifyUser(ctx, {
        userId: b.userId,
        bookingId: b._id,
        type: "cancelled",
        title: "Charging window missed",
        message: `You didn't confirm "I've started charging" within ${NO_SHOW_GRACE_MINUTES} minutes of your turn, so the bay was released to the next driver. Please book a new slot.`,
        payload: { when: b.bookingDate },
      });
      await promoteNextInQueue(ctx, b.bookingDate, now);
    }

    // 3. Staged move-EV escalation for completed sessions:
    //    +10 min after completion (grace expiry), EV still in the bay → one
    //    final reminder to the driver (ECQM 07).
    //    +20 min (another 10 minutes later), still no move → bay handed back,
    //    queue advanced (ECQM 08 for the waiting drivers) and ops escalated
    //    (ECQM 10). A driver (or admin) who marks the EV as moved at any
    //    point before that stamps releasedAt and stops the clock.
    const completed = await ctx.db
      .query("bookings")
      .withIndex("by_status", (q) => q.eq("status", "completed"))
      .collect();
    for (const b of completed) {
      if (b.graceDeadline === undefined || b.releasedAt !== undefined) continue;
      // Overtime is billed from the move-code deadline — one minute after the
      // session ends — not from the 10-minute bay grace. The grace window is
      // only the operator-facing escalation schedule; the driver is charged
      // (and needs a move code) as soon as that first minute lapses.
      // completedAt is when the session actually finished (an admin can close
      // a session early), so it anchors the clock ahead of the booked end time.
      const sessionEnd = b.completedAt ?? b.slotEndTime ?? b.graceDeadline;
      const overtimeStart = sessionEnd + MOVE_CODE_AFTER_MINUTES * 60_000;
      if (now <= overtimeStart) continue;

      const station = b.stationId ? await ctx.db.get(b.stationId) : null;
      const holdsBay = station !== null && station.currentBookingId === b._id;

      // 3a. Overtime billing. The moment the move-EV deadline passes, every
      // whole minute the EV still blocks the gun costs the admin's overtime
      // rate. Coins are spent from the wallet until it is empty; after that
      // the same rate is recorded as debt, which the next top-up clears.
      // Billing continues after an admin escalation — the EV has NOT moved
      // just because the operator was alerted. It stops only when the driver
      // enters the operator's move code (or an admin clears the bay).
      if (
        holdsBay &&
        // Never bill days of "overtime" for stale rows the sweep is about to
        // close silently — only the live overstay window is chargeable.
        now - overtimeStart <= ESCALATION_WINDOW_MS
      ) {
        const pricing = pricingFrom(settingsRow);
        const billedThrough = b.overtimeChargedThrough ?? overtimeStart;
        const minutes = Math.floor((now - billedThrough) / 60_000);
        if (minutes > 0 && pricing.overtimeCoinsPerMinute > 0) {
          const coins = minutes * pricing.overtimeCoinsPerMinute;
          const overtimeCharge = await chargeWallet(ctx, {
            userId: b.userId,
            coins,
            kind: "overtime",
            description: `Overtime at ${gunText(station)} — ${minutes} min past the move-EV deadline`,
            bookingId: b._id,
            minutes,
          });
          const billedTo = billedThrough + minutes * 60_000;
          await ctx.db.patch(b._id, {
            overtimeMinutes: (b.overtimeMinutes ?? 0) + minutes,
            overtimeCoins: (b.overtimeCoins ?? 0) + coins,
            overtimeChargedThrough: billedTo,
            updatedAt: now,
          });
          actions.push(`overtime:${b._id}`);

          if ((b.overtimeMinutes ?? 0) === 0) {
            // First overtime minute — tell the driver what just started.
            await notifyUser(ctx, {
              userId: b.userId,
              bookingId: b._id,
              type: "driver_escalation",
              title: "Overtime charging has started",
              message: `Your EV has been fully charged and parked past the move-EV deadline at ${gunText(station)}. Overtime is now ${pricing.overtimeCoinsPerMinute} charge coins per minute and comes out of your wallet — move the vehicle to stop it.`,
              payload: {
                station: gunText(station),
                location: locationText(station),
                graceMinutes: GRACE_PERIOD_MINUTES,
                overtimeCoinsPerMinute: String(pricing.overtimeCoinsPerMinute),
                walletCoins: String(overtimeCharge.coins),
              },
            });
          }
          if (
            overtimeCharge.debtAdded > 0 &&
            b.debtNotifiedAt === undefined
          ) {
            await ctx.db.patch(b._id, { debtNotifiedAt: now });
            await notifyUser(ctx, {
              userId: b.userId,
              bookingId: b._id,
              type: "driver_escalation",
              title: "Your wallet is empty — overtime is now on account",
              message: `Your charge coins are used up and your EV is still at ${gunText(station)}. Overtime is now being added to your account balance and will be deducted from your next top-up. Move the vehicle to stop it.`,
              payload: {
                station: gunText(station),
                location: locationText(station),
                graceMinutes: GRACE_PERIOD_MINUTES,
                debtCoins: String(overtimeCharge.debtCoins),
              },
            });
          }
        }
      }

      // Stale sessions (past the 12-hour window — an outage or a rolled-over
      // day): close the loop silently (release the bay, mark released)
      // WITHOUT any emails. An escalated but still-current EV is NOT released
      // here: it keeps the bay and keeps billing until the move code lands.
      if (now - b.graceDeadline > ESCALATION_WINDOW_MS) {
        await releaseStation(ctx, b, now);
        await ctx.db.patch(b._id, {
          escalationSentAt: b.escalationSentAt ?? now,
          updatedAt: now,
        });
        actions.push(`silent-close:${b._id}`);
        if (holdsBay) await promoteNextInQueue(ctx, b.bookingDate, now);
        continue;
      }

      // Alert ops once, then keep billing quietly. The driver still sees the
      // move-code prompt, and admins still see the live bay as overdue.
      const escalationDue =
        b.escalationSentAt === undefined &&
        now > b.graceDeadline + GRACE_PERIOD_MINUTES * 60_000;
      const reminderDue =
        now > b.graceDeadline && b.moveReminderSentAt === undefined;

      if (escalationDue) {
        // Stage 2 — another 10 minutes past grace with no move: alert ops.
        // The EV stays in the gun, the bay stays held and overtime keeps
        // accruing until the driver enters the operator's move code (or an
        // admin clears the bay manually). Nothing is auto-released here.
        const user = await ctx.db.get(b.userId);
        const admins = await ctx.db
          .query("users")
          .withIndex("by_creation_time")
          .collect()
          .then((rows) => rows.filter((u) => u.role === "admin"));

        await ctx.db.patch(b._id, {
          escalationSentAt: now,
          moveReminderSentAt: b.moveReminderSentAt ?? now,
          updatedAt: now,
        });
        actions.push(`escalation:${b._id}`);

        for (const admin of admins) {
          await notifyUser(ctx, {
            userId: admin._id,
            bookingId: b._id,
            type: "admin_escalation",
            title: "Overstay escalation",
            message: `${user?.name ?? user?.email ?? "A driver"} has not moved their EV from ${gunText(station)} more than ${GRACE_PERIOD_MINUTES * 2} minutes after full charge. Overtime is still billing — issue a move code once the vehicle moves.`,
            payload: {
              station: gunText(station),
              location: locationText(station),
              userName: user?.name ?? user?.email ?? "the driver",
              userEmail: user?.email ?? "not on file",
              vehicleReg: user?.vehicleReg ?? "not provided",
              phone: user?.phone ?? "not provided",
              completedAt: b.completedAt
                ? fmtTime(b.completedAt)
                : "on full charge",
              queuePosition:
                b.queuePosition !== undefined
                  ? String(b.queuePosition)
                  : "direct session (no queue)",
            },
          });
        }
      } else if (reminderDue) {
        // Stage 1 — grace expired, EV still there: final reminder to the
        // driver only. The bay stays held for another 10 minutes before the
        // queue is advanced and ops are escalated.
        await ctx.db.patch(b._id, { moveReminderSentAt: now, updatedAt: now });
        actions.push(`move-reminder:${b._id}`);
        await notifyUser(ctx, {
          userId: b.userId,
          bookingId: b._id,
          type: "driver_escalation",
          title: "Final reminder — move your vehicle now",
          message: `Your EV finished charging ${GRACE_PERIOD_MINUTES} minutes ago and is still in ${gunText(station)}. Overtime is charging to your wallet. Move the EV now — once the session is past its first minute, tap "I've moved my EV" and enter the move code the operator gives you at the station to stop overtime.`,
          payload: {
            station: gunText(station),
            location: locationText(station),
            graceMinutes: GRACE_PERIOD_MINUTES,
          },
        });
      }
    }

    // 4. Queue entries for days that are over → cancel. Direct slots whose
    // day passed without the driver ever charging are cancelled too, so they
    // can't pin a bay forever.
    const confirmed = await ctx.db
      .query("bookings")
      .withIndex("by_status", (q) => q.eq("status", "confirmed"))
      .collect();
    for (const b of confirmed) {
      if (b.bookingDate >= today) continue;
      if (b.isQueued) {
        await ctx.db.patch(b._id, {
          status: "cancelled",
          isQueued: false,
          queuePosition: undefined,
          // Rejoining on a later day must re-arm the cycle: clear the
          // projected-turn state set by the previous, expired entries.
          turnSoonNotifiedAt: undefined,
          turnAt: undefined,
          notifiedTurn: undefined,
          updatedAt: now,
        });
        actions.push(`stale-queue-cancel:${b._id}`);
        await notifyUser(ctx, {
          userId: b.userId,
          bookingId: b._id,
          type: "cancelled",
          title: "Queue entry expired",
          message: `Your queue entry for ${b.bookingDate} expired because that day has ended.`,
          payload: { when: b.bookingDate },
        });
      } else if (b.chargingStartedAt === undefined) {
        // Never charged and the day is over — close quietly (no email; this
        // also cleans up test rows left behind by older builds).
        await ctx.db.patch(b._id, {
          status: "cancelled",
          stationId: undefined,
          updatedAt: now,
        });
        actions.push(`stale-slot-cancel:${b._id}`);
      }
    }

    // Queued members were just force-expired — compact the remaining
    // positions so every later read and email uses clean 1..N numbers.
    if (actions.some((a) => a.startsWith("stale-queue-cancel"))) {
      await renumberQueue(ctx, today);
    }

    // 4b. Heal stranded direct bookings. Older builds handed the same bay to
    // several drivers (window-overlap only checked stored slot times, which
    // don't reflect a session extended past its end). The losers became
    // "confirmed" bookings outside the queue — no position, no your_turn, no
    // queue_update, no turn_soon, never promoted. Adopt any today booking
    // that never started charging, was never promoted, and doesn't actually
    // hold its bay into the FIFO queue, restoring the whole notification
    // flow for it.
    const strandedToday = (
      await ctx.db
        .query("bookings")
        .withIndex("by_date", (q) => q.eq("bookingDate", today))
        .collect()
    ).filter(
      (b) =>
        b.isQueued === false &&
        b.status === "confirmed" &&
        b.chargingStartedAt === undefined &&
        b.releasedAt === undefined &&
        b.turnAt === undefined,
    );
    // Live-claim check: "holding a bay" means the bay's currentBookingId
    // points at this booking (promotion/startCharging stamp that). A mere
    // stationId left over from booking is not a live claim — that is exactly
    // the ghost state produced by the old double-booking hole.
    const strandedLive: typeof strandedToday = [];
    for (const b of strandedToday) {
      if (!b.stationId) {
        strandedLive.push(b);
        continue;
      }
      const st = await ctx.db.get(b.stationId);
      if (!st) {
        strandedLive.push(b);
        continue;
      }
      // A future slot booked on a specific gun legitimately holds that gun
      // without the station pointing back at it yet (currentBookingId is only
      // stamped on promotion / "I've started charging"). Only adopt a booking
      // when the gun it chose is actually held by a DIFFERENT live booking —
      // that is the real ghost left by older builds. Treating every un-started
      // slot as stranded used to move drivers onto a different (often closed)
      // gun and contradict the gun they picked in the picker.
      if (st.currentBookingId === b._id) continue;
      const holder = st.currentBookingId
        ? await ctx.db.get(st.currentBookingId)
        : null;
      const holderLive =
        holder !== null &&
        holder.releasedAt === undefined &&
        ["pending", "confirmed", "charging", "completed"].includes(
          holder.status,
        );
      if (holderLive) strandedLive.push(b);
    }
    if (strandedLive.length > 0) {
      // Oldest booked slot first so healed members line up behind existing
      // queue entries in a sane order.
      strandedLive.sort(
        (a, b) =>
          (a.slotStartTime ?? a.createdAt) - (b.slotStartTime ?? b.createdAt) ||
          a.createdAt - b.createdAt,
      );
      await renumberQueue(ctx, today);
      let pos = (await getQueue(ctx, today)).length;
      for (const b of strandedLive) {
        pos += 1;
        await ctx.db.patch(b._id, {
          isQueued: true,
          queuePosition: pos,
          stationId: undefined,
          turnSoonNotifiedAt: undefined,
          updatedAt: now,
        });
        actions.push(`heal-queued:${b._id}`);
        await notifyUser(ctx, {
          userId: b.userId,
          bookingId: b._id,
          type: "queue_update",
          title: "Queue update",
          message: `Your booking is now #${pos} in today's queue. We'll notify you the moment a bay frees up.`,
          payload: { when: today, queuePosition: String(pos) },
        });
      }
    }

    // 5. Purge users who have been in the trash longer than the retention
    // window (default 30 days). Their bookings, logs, subscriptions and
    // preferences are removed permanently.
    const usersAll = await ctx.db.query("users").collect();
    const trashed = usersAll.filter((u) => u.deletedAt !== undefined);
    for (const u of trashed) {
      const purgeAt = (u.deletedAt ?? 0) + USER_TRASH_RETENTION_DAYS * 86_400_000;
      if (now < purgeAt) continue;
      const bookings = await ctx.db
        .query("bookings")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .collect();
      for (const b of bookings) {
        if (b.stationId) {
          const station = await ctx.db.get(b.stationId);
          if (station && station.currentBookingId === b._id) {
            await ctx.db.patch(station._id, {
              status: "available",
              currentBookingId: undefined,
            });
          }
        }
        await ctx.db.delete(b._id);
      }
      const logs = await ctx.db
        .query("notificationLogs")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .collect();
      for (const l of logs) await ctx.db.delete(l._id);
      const subs = await ctx.db
        .query("pushSubscriptions")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .collect();
      for (const s of subs) await ctx.db.delete(s._id);
      const prefs = await ctx.db
        .query("userNotificationPrefs")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .collect();
      for (const p of prefs) await ctx.db.delete(p._id);
      // Wallet + ledger go with the account (its debt is uncollectable once
      // the driver is purged, and the MoMo number becomes reusable).
      const wallet = await ctx.db
        .query("walletAccounts")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .first();
      if (wallet) await ctx.db.delete(wallet._id);
      const txns = await ctx.db
        .query("walletTransactions")
        .withIndex("by_user_created", (q) => q.eq("userId", u._id))
        .collect();
      for (const t of txns) await ctx.db.delete(t._id);
      const intents = await ctx.db
        .query("paymentIntents")
        .withIndex("by_user_created", (q) => q.eq("userId", u._id))
        .collect();
      for (const i of intents) await ctx.db.delete(i._id);
      await ctx.db.delete(u._id);
      actions.push(`purged-user:${u._id}`);
    }

    // 6. "10 minutes to your turn" reminders: project when each queued
    // driver will reach the front (bay release + one session per driver) and
    // remind them once, when their projected turn is within the window.
    const stations = await ctx.db.query("chargingStations").collect();
    const queueNow = await getQueue(ctx, today);
    if (queueNow.length > 0 && stations.some((s) => s.status !== "maintenance")) {
      // When each bay could accept the next EV right now. bayDocs[i] is the
      // station behind avail[i] (maintenance bays never free up, so they are
      // excluded from both arrays — keeping the indexes in lockstep).
      const avail: number[] = [];
      const bayDocs: typeof stations = [];
      for (const s of stations) {
        if (s.status === "maintenance") continue;
        bayDocs.push(s);
        if (s.status === "available") {
          avail.push(now);
          continue;
        }
        const occ = s.currentBookingId ? await ctx.db.get(s.currentBookingId) : null;
        if (!occ) {
          avail.push(now);
        } else if (occ.status === "completed") {
          avail.push(now); // bay frees as soon as the EV is moved
        } else {
          avail.push(Math.max(occ.slotEndTime ?? now, now));
        }
      }
      for (let i = 0; i < queueNow.length && avail.length > 0; i++) {
        // Projected turn = earliest free bay; each driver in line then holds
        // the bay for one full session before it frees up for the next.
        let bi = 0;
        for (let j = 1; j < avail.length; j++) {
          if (avail[j] < avail[bi]) bi = j;
        }
        const projected = avail[bi];
        avail[bi] = projected + sessionMs;

        const entry = queueNow[i];
        if (entry.turnSoonNotifiedAt !== undefined) continue;
        if (projected <= now) {
          // The earliest bay is "free now" in projection. If a bay is truly
          // available right now, the sweep promotes the next driver in this
          // very run (see the recovery promotion below) and "Your Turn"
          // covers the heads-up — a turn-soon email a second earlier would
          // just duplicate it. Otherwise the bay is held by a completed
          // session whose EV hasn't moved: the queue only advances when that
          // EV is moved or the sweep force-releases the bay 10 minutes after
          // the grace expires. Fire the heads-up once the grace has lapsed,
          // i.e. inside the 10-minute window before the projected turn
          // materialises — ECQM 12's exact timing. This closes the
          // historical miss where a stalled bay kept every projection at 0
          // and turn-soon never fired while the queue sat silently.
          if (stations.some((s) => s.status === "available")) continue;
          const heldStation = bayDocs[bi];
          const held = heldStation.currentBookingId
            ? await ctx.db.get(heldStation.currentBookingId)
            : null;
          const graceLapsed =
            held !== null &&
            held.status === "completed" &&
            held.graceDeadline !== undefined &&
            now > held.graceDeadline;
          if (!graceLapsed) continue;
          const expectedTurnTs = held.graceDeadline! + GRACE_PERIOD_MINUTES * 60_000;
          await ctx.db.patch(entry._id, { turnSoonNotifiedAt: now, updatedAt: now });
          actions.push(`turn-soon:${entry._id}`);
          await notifyUser(ctx, {
            userId: entry.userId,
            bookingId: entry._id,
            type: "turn_soon",
            title: `${TURN_SOON_MINUTES} minutes to your turn`,
            message: `You're #${i + 1} in the queue — the driver ahead hasn't moved their EV yet, so the bay is expected to free up within the next ${TURN_SOON_MINUTES} minutes (by ${fmtTime(expectedTurnTs)}). Get ready to move in.`,
            payload: {
              when: today,
              queuePosition: String(i + 1),
              estimatedTurn: fmtTime(expectedTurnTs),
              turnMinutes: TURN_SOON_MINUTES,
              chargeMinutes: settingsRow.slotDurationMinutes,
            },
          });
          continue;
        }
        if (projected - now > TURN_SOON_MINUTES * 60_000) continue;

        await ctx.db.patch(entry._id, { turnSoonNotifiedAt: now, updatedAt: now });
        actions.push(`turn-soon:${entry._id}`);
        await notifyUser(ctx, {
          userId: entry.userId,
          bookingId: entry._id,
          type: "turn_soon",
          title: `${TURN_SOON_MINUTES} minutes to your turn`,
          message: `You're #${i + 1} in the queue — your turn is expected around ${fmtTime(projected)}. Get your EV ready to move into the bay.`,
          payload: {
            when: today,
            queuePosition: String(i + 1),
            estimatedTurn: fmtTime(projected),
            turnMinutes: TURN_SOON_MINUTES,
            chargeMinutes: settingsRow.slotDurationMinutes,
          },
        });
      }
    }

    // 7. Self-heal: an "occupied" bay with no live booking behind it freezes
    // the queue permanently — promotion only ever uses "available" bays, so
    // every downstream event (ECQM 03 your-turn, 08 queue-update, 12 turn-soon)
    // stops firing. Free any bay whose owner is gone, closed, released, or
    // from a past day.
    for (const s of stations) {
      if (s.status !== "occupied") continue;
      const occ = s.currentBookingId ? await ctx.db.get(s.currentBookingId) : null;
      const live =
        occ !== null &&
        occ.releasedAt === undefined &&
        ["pending", "confirmed", "charging", "completed"].includes(occ.status) &&
        occ.bookingDate >= today;
      if (!live) {
        await ctx.db.patch(s._id, { status: "available", currentBookingId: undefined });
        actions.push(`self-heal-bay:${s._id}`);
      }
    }

    // Sanity: if a bay is free and nobody is charging, promote — each free
    // bay's own gun waitlist first (FIFO per gun), then the global pool for
    // any bay still unclaimed (e.g. after a crash).
    for (const s of stations) {
      if (s.status !== "available") continue;
      if (await promoteNextAtStation(ctx, s._id, today, now)) {
        actions.push(`recovery-promote:${s._id}`);
      }
    }
    // Only a gun the admin marked available may take a queue promotion —
    // otherwise an overnight "closed" gun would quietly become someone's bay.
    const freeBay = stations.find(
      (s) => s.status === "available" && isOpenForBookings(s),
    );
    if (freeBay) {
      const queue = await getQueue(ctx, today);
      if (queue.length > 0) {
        await promoteNextInQueue(ctx, today, now);
        actions.push("recovery-promote");
      }
    }

    if (actions.length > 0) {
      // Visible in the Convex dashboard → Functions → Logs: every lifecycle
      // step the sweep took, so "did it run?" is always answerable.
      console.log(`[ECQM sweep] ${actions.length} action(s): ${actions.join(", ")}`);
    }

    // Stamp the heartbeat LAST — /api/ops/status reads it to prove the
    // schedule is alive. It must reflect completed runs, not intent.
    const hb = await ctx.db.query("opsHeartbeat").first();
    if (hb) {
      await ctx.db.patch(hb._id, { lastRunAt: now, actions: actions.length });
    } else {
      await ctx.db.insert("opsHeartbeat", { lastRunAt: now, actions: actions.length });
    }

    // 8. Requeue lost dispatches: a notificationLog stuck "pending" for more
    // than 10 minutes means its scheduled delivery action never completed
    // (lost mid-deploy, scheduler hiccup, crash). Re-derive the delivery
    // args exactly like logNotification and schedule dispatch again — every
    // event eventually reaches the user even after an infra hiccup.
    const recentLogs = await ctx.db
      .query("notificationLogs")
      .withIndex("by_creation_time")
      .order("desc")
      .take(100);
    for (const l of recentLogs) {
      if (l.status !== "pending") continue;
      if (now - l.createdAt <= 10 * 60_000) continue;
      // Don't stack retries: at most one per 10 minutes per log.
      const retriedAt =
        typeof l.payload === "object" && l.payload !== null
          ? (l.payload as Record<string, unknown>).retriedAt
          : undefined;
      if (typeof retriedAt === "number" && now - retriedAt < 10 * 60_000) continue;
      // Terminal cap: after 6 retries (~1 h of sweep-side attempts) a
      // dispatch is marked FAILED rather than retried forever — pending
      // rows are invisible in the admin panel, so a truly broken delivery
      // must surface as a red record, not lurk as a ghost.
      const retryCount =
        typeof retriedAt === "number"
          ? (typeof (l.payload as Record<string, unknown>).retryCount === "number"
              ? ((l.payload as Record<string, unknown>).retryCount as number)
              : 1)
          : 0;
      if (retryCount >= 6) {
        await ctx.db.patch(l._id, {
          status: "failed",
          payload: {
            ...(typeof l.payload === "object" && l.payload !== null
              ? (l.payload as Record<string, unknown>)
              : {}),
            error: "delivery could not be scheduled after 6 retries",
          },
        });
        actions.push(`dispatch-cap:${l._id}`);
        continue;
      }

      const [user, sub] = await Promise.all([
        ctx.db.get(l.userId),
        ctx.db
          .query("pushSubscriptions")
          .withIndex("by_user", (q) => q.eq("userId", l.userId))
          .first(),
      ]);
      if (!user) {
        await ctx.db.patch(l._id, { status: "failed", sentAt: undefined });
        continue;
      }
      const settingsRow2 = await getSettingsOrDefault(ctx);
      const prefs = await ctx.db
        .query("userNotificationPrefs")
        .withIndex("by_user", (q) => q.eq("userId", l.userId))
        .unique();
      const payload =
        typeof l.payload === "object" && l.payload !== null
          ? (l.payload as Record<string, unknown>)
          : {};
      await ctx.db.patch(l._id, {
        payload: { ...payload, retriedAt: now, retryCount: retryCount + 1 },
      });
      actions.push(`requeue-dispatch:${l._id}`);
      await ctx.scheduler.runAfter(0, internal.notify.dispatch, {
        logId: l._id,
        userId: l.userId,
        ...(l.bookingId !== undefined ? { bookingId: l.bookingId } : {}),
        email: user.email ?? null,
        userName: user.name ?? null,
        type: l.notificationType,
        title: typeof payload.title === "string" ? payload.title : "ECQM notification",
        message: typeof payload.message === "string" ? payload.message : "",
        payload: payload,
        pushSubscription: sub
          ? { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth }
          : null,
        emailEnabled: prefs ? prefs.emailEnabled : settingsRow2.emailNotifications,
        pushEnabled: prefs ? prefs.pushEnabled : settingsRow2.pushNotifications,
        removeSubscription: true,
      });
    }

    return { actions, count: actions.length };
  },
});

/** Admin-facing aggregate used by the dashboard for escalation badges. */
export const escalationCount = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const completed = await ctx.db
      .query("bookings")
      .withIndex("by_status", (q) => q.eq("status", "completed"))
      .collect();
    return completed.filter((b) => b.graceDeadline !== undefined && now > b.graceDeadline).length;
  },
});

export const sweepArgs = v.object({});
