import { useEffect, useMemo, useState } from "react";
import { useAction, useConvex, useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { toast } from "sonner";
import {
  AlertTriangle,
  BatteryCharging,
  Bell,
  BellOff,
  BellRing,
  CalendarClock,
  Car,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  KeyRound,
  ListOrdered,
  Loader2,
  LogIn,
  MapPin,
  Phone,
  Save,
  Upload,
  User,
  Wallet,
  Zap,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { enablePushNotifications } from "@/lib/push";
import { shrinkReceipt } from "@/lib/shrinkImage";
import { InstallBanner } from "@/components/pwa/InstallBanner";
import {
  dateKeyOffset,
  fmtCountdown,
  fmtDateKey,
  fmtHm12,
  fmtTime,
  useNow,
} from "./useDayKey";

type Slot = {
  startTs: number;
  endTs: number;
  label: string;
  booked: number;
  capacity: number;
  status: "available" | "full" | "past" | "maintenance";
};

type MyToday = {
  _id: string;
  status: string;
  bookingDate: string;
  isQueued: boolean;
  queuePosition: number | null;
  slotStartTime: number | null;
  slotEndTime: number | null;
  chargingStartedAt: number | null;
  completedAt: number | null;
  graceDeadline: number | null;
  releasedAt: number | null;
  stationName: string | null;
  stationLocation: string | null;
  energyKwh: number | null;
  coinsCharged: number | null;
  overtimeMinutes: number | null;
  overtimeCoins: number | null;
  /** Driver-chosen session length; null means the admin's default. */
  requestedMinutes: number | null;
  /** When the free move window ends and a move code becomes mandatory. */
  moveCodeRequiredAt: number | null;
  moveCodeRequestedAt: number | null;
  /** Operator has generated a code (the code itself is only shown to them). */
  moveCodeIssued: boolean;
} | null;

type DaySummary = {
  slotsRemaining: number;
  slotsTotal: number;
  fullWindows: number;
  allFull: boolean;
  nextSlotStart: number | null;
  queueLength: number;
} | null;

type QueueRow = {
  position: number;
  bookingId: string;
  name: string;
  userId: string;
  /** Label of the gun this driver is queued on — null = global waitlist. */
  gun: string | null;
};

type BookingRow = {
  _id: string;
  bookingDate: string;
  status: string;
  isQueued: boolean;
  queuePosition: number | null;
  slotStartTime: number | null;
  slotEndTime: number | null;
  stationName: string | null;
  stationLocation: string | null;
};

/** One charging gun as offered by the booking-screen picker. */
type PickerGun = {
  _id: string;
  label: string;
  stationName: string;
  gun: string | null;
  location: string | null;
  status: string;
  /** Selectable at all (open for bookings, not under maintenance). */
  bookable: boolean;
  /** A live booking already claims this gun for the chosen day. */
  claimed: boolean;
  /** Drivers already holding a place on this gun's waitlist. */
  waiters: number;
};

/** Wallet snapshot returned by api.wallet.myWallet. */
type WalletInfo = {
  coins: number;
  debtCoins: number;
  momoMsisdn: string | null;
  momoMasked: string | null;
  currency: string;
  coinPrice: number;
  coinsPerKwh: number;
  chargerPowerKw: number;
  overtimeCoinsPerMinute: number;
  sessionMinutes: number;
  sessionCoins: number;
  paymentProviderReady: boolean;
  transfer: {
    accountName: string;
    accountNumber: string;
    bank: string;
  };
  transactions: {
    _id: string;
    kind: string;
    coins: number;
    debtCoins: number;
    balanceAfter: number;
    debtAfter: number;
    description: string;
    createdAt: number;
  }[];
};

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString()}`;
  }
}

const statusTone: Record<string, string> = {
  confirmed: "border-primary/40 bg-primary/10 text-primary",
  charging: "border-primary/60 bg-primary/20 text-primary",
  completed: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  cancelled: "border-destructive/40 bg-destructive/10 text-destructive",
};

export function UserDashboard({
  tab: controlledTab,
  onTabChange,
}: {
  tab?: string;
  onTabChange?: (id: string) => void;
} = {}) {
  const client = useConvex();
  const [internalTab, setInternalTab] = useState("charge");
  const tab = controlledTab ?? internalTab;
  const setTab = onTabChange ?? setInternalTab;

  const profile = useQuery(api.profiles.myProfile);
  const profileLoading = profile === undefined;

  return (
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList className="hidden sm:inline-flex">
        <TabsTrigger value="charge" className="gap-1.5">
          <Zap className="size-4" /> Charge
        </TabsTrigger>
        <TabsTrigger value="bookings" className="gap-1.5">
          <CalendarClock className="size-4" /> My bookings
        </TabsTrigger>
        <TabsTrigger value="wallet" className="gap-1.5">
          <Wallet className="size-4" /> Wallet
        </TabsTrigger>
        <TabsTrigger value="profile" className="gap-1.5">
          <User className="size-4" /> Profile
        </TabsTrigger>
      </TabsList>
      <TabsContent value="charge" className="mt-4">
        {profileLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : profile && !profile.profileComplete ? (
          <ProfileForm
            initial={{ name: profile.name, phone: profile.phone, vehicleReg: profile.vehicleReg }}
            required
          />
        ) : (
          <ChargePanel onOpenWallet={() => setTab("wallet")} />
        )}
      </TabsContent>
      <TabsContent value="bookings" className="mt-4">
        <HistoryPanel />
      </TabsContent>
      <TabsContent value="wallet" className="mt-4">
        <WalletPanel />
      </TabsContent>
      <TabsContent value="profile" className="mt-4">
        {profileLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : profile ? (
          <div className="space-y-6">
            <ProfileForm
              initial={{ name: profile.name, phone: profile.phone, vehicleReg: profile.vehicleReg }}
            />
            <NotificationPrefsCard />
          </div>
        ) : null}
      </TabsContent>
    </Tabs>
  );
}

/* ---------------- Charge tab ---------------- */

function ChargePanel({ onOpenWallet }: { onOpenWallet: () => void }) {
  const client = useConvex();
  const [dayOffset, setDayOffset] = useState(0);
  const dateKey = dateKeyOffset(dayOffset);
  const now = useNow(10_000);

  const settings = useQuery(api.settings.getPublic);
  const allSlots = useQuery(api.appBookings.allSlots, { date: dateKey });
  const myToday = useQuery(api.appBookings.myToday) as MyToday | undefined;
  const summary = useQuery(api.appBookings.daySummary) as DaySummary | undefined;
  const queue = useQuery(api.appBookings.queue, { date: dateKey }) as QueueRow[] | undefined;
  const gunPicker = useQuery(api.appBookings.stations, { date: dateKey }) as
    | PickerGun[]
    | undefined;
  const mySubs = useQuery(api.notifications.mySubscriptions);
  const wallet = useQuery(api.wallet.myWallet) as WalletInfo | undefined;

  const bookSlot = useMutation(api.appBookings.bookSlot);
  const bookAtStation = useMutation(api.appBookings.bookAtStation);
  const joinQueue = useMutation(api.appBookings.joinQueue);
  const cancelMine = useMutation(api.appBookings.cancelMine);
  const startCharging = useMutation(api.appBookings.startCharging);
  const confirmMoved = useMutation(api.appBookings.confirmMoved);
  const requestMoveCode = useMutation(api.appBookings.requestMoveCode);

  const [selectedGun, setSelectedGun] = useState<string | null>(null);
  const [pendingSlot, setPendingSlot] = useState<number | null>(null);
  // Session length the driver picked for their next charge (null = admin's
  // default). Capped at one hour by the backend.
  const [sessionMinutes, setSessionMinutes] = useState<number | null>(null);
  // The admin default is rounded onto the same 5-minute grid the server
  // enforces, so an odd configured length can never pre-select a rejected value.
  const defaultMinutes = Math.min(
    60,
    Math.max(20, Math.round((settings?.slotDurationMinutes ?? 45) / 5) * 5),
  );
  const chosenMinutes = sessionMinutes ?? defaultMinutes;
  // Shown as a friendly in-app popup when a driver tries to start a session
  // their wallet can't pay for: never surface the raw server error.
  const [coinShort, setCoinShort] = useState<{
    needed: number | null;
    balance: number | null;
  } | null>(null);
  // Booking gate: an empty (or too-thin) wallet can't hold a gun or a time
  // slot, so the picker explains that it needs a top-up instead of letting the
  // driver reserve a slot they could never start.
  const [coinBlock, setCoinBlock] = useState<{
    needed: number;
    balance: number;
  } | null>(null);

  /**
   * A driver needs coins in the wallet before a gun or slot is theirs. Note
   * this asks for *any* coins, not a full session's worth: a driver holding
   * some coins can still choose a shorter charge, and the exact cost is only
   * settled when charging starts.
   */
  const walletCanBook = (w: WalletInfo): boolean => w.coins > 0;

  /**
   * Stop a coin-less driver before they pick a gun or a slot. Returns true when
   * the attempt was blocked (the popup is already open). While the wallet is
   * still loading we let the attempt through — the server has the last word.
   */
  const blockedByEmptyWallet = (): boolean => {
    if (!wallet || walletCanBook(wallet)) return false;
    setCoinBlock({ needed: wallet.sessionCoins, balance: wallet.coins });
    return true;
  };

  // Past-slot handling: a window whose start time has already passed is no
  // longer bookable and shows as "Passed". Computed against the live clock
  // (useNow ticks every 10s) because Convex queries only re-run on DB
  // changes — without this, stale "available" slots linger for hours.
  const gridSlots = useMemo(() => {
    return (allSlots ?? [])
      .map((s) => ({ ...s, isPast: s.startTs <= now }))
      // With a specific gun chosen, fully-booked windows stay clickable: a
      // busy gun queues the driver behind its existing sessions. Operator-
      // closed windows are kept so they can be shown as unavailable rather
      // than silently vanishing (or worse, reading as "free").
      .filter(
        (s) =>
          s.isPast ||
          s.status === "available" ||
          s.status === "maintenance" ||
          (s.status === "full" && selectedGun !== null),
      )
      .sort((a, b) => a.startTs - b.startTs);
  }, [allSlots, now, selectedGun]);
  const bookableCount = gridSlots.filter(
    (s) => !s.isPast && s.status !== "maintenance",
  ).length;
  // Every gun closed by the operator (before the morning check, after close of
  // business, or all in maintenance) — no window can be booked at all.
  const operatorClosed =
    (allSlots ?? []).length > 0 && (allSlots ?? []).every((s) => s.capacity === 0);

  // Station operates Monday–Friday only — skip weekends in the day picker.
  const next7Days = useMemo(() => {
    const days: string[] = [];
    for (let i = 0; days.length < 7; i++) {
      const key = dateKeyOffset(i);
      const dow = new Date(`${key}T12:00:00Z`).getUTCDay();
      if (dow >= 1 && dow <= 5) days.push(key);
    }
    return days;
  }, []);

  const myQueuePos =
    queue?.find((q) => q.bookingId === myToday?._id)?.position ?? myToday?.queuePosition ?? null;

  const handleBook = async (slotStart: number) => {
    if (blockedByEmptyWallet()) return;
    setPendingSlot(slotStart);
    try {
      const chosen = selectedGun
        ? gunPicker?.find((g) => g._id === selectedGun)
        : undefined;
      const r = selectedGun
        ? await bookAtStation({
            date: dateKey,
            slotStart,
            stationId: selectedGun as Id<"chargingStations">,
          })
        : await bookSlot({ date: dateKey, slotStart });
      if (r.isQueued) {
        toast.success(
          chosen
            ? `${chosen.label} is busy — you're #${r.queuePosition} in its queue. We'll alert you the moment it frees up.`
            : `Window full — you're #${r.queuePosition} in the queue.`,
        );
      } else {
        toast.success(
          chosen
            ? `Slot booked at ${chosen.label}! We'll tell you when to plug in.`
            : "Slot booked! We'll tell you when to plug in.",
        );
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Booking failed.");
    } finally {
      setPendingSlot(null);
    }
  };

  const handleJoinQueue = async () => {
    try {
      const r = await joinQueue({ date: dateKey });
      toast.success(`You're #${r.queuePosition} in the queue for ${fmtDateKey(dateKey)}.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't join the queue.");
    }
  };

  const handleCancel = async () => {
    try {
      await cancelMine({});
      toast.success("Booking cancelled.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't cancel.");
    }
  };

  /** Coins the backend will hold for a session of `minutes`. */
  const estimateCoins = (minutes: number): number => {
    if (!wallet) return 0;
    const kwh = wallet.chargerPowerKw * (Math.max(1, minutes) / 60);
    return Math.max(1, Math.ceil(kwh * wallet.coinsPerKwh));
  };

  const handleStart = async (minutes: number) => {
    const needed = estimateCoins(minutes);
    // The wallet query already knows the balance, so the common case is
    // caught here — the popup explains it instead of the server throwing.
    if (wallet && wallet.coins < needed) {
      setCoinShort({ needed, balance: wallet.coins });
      return;
    }
    try {
      await startCharging({ minutes });
      toast.success(
        `Session started — ${minutes} minutes of charging. Have a good charge!`,
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      // Pricing can change between the query and the tap, so a refusal from
      // the server still becomes the same friendly popup, with its numbers.
      if (/charge coins and you have/i.test(message)) {
        const nums = message.match(/needs (\d+) charge coins and you have (\d+)/);
        setCoinShort({
          needed: nums ? Number(nums[1]) : (wallet?.sessionCoins ?? null),
          balance: nums ? Number(nums[2]) : (wallet?.coins ?? null),
        });
        return;
      }
      // Known non-money reasons keep their own wording; anything else is
      // reported as what it actually means for the driver — the wallet needs
      // more charge coins before a session can start.
      if (
        /don't have a confirmed slot|not your turn|already started|Choose a charge time/i.test(
          message,
        )
      ) {
        toast.error(message);
        return;
      }
      toast.error(
        wallet
          ? `Not enough charge coins to start this session — you need ${needed} and your wallet holds ${wallet.coins}. Top up in the Wallet tab, then try again.`
          : "Not enough charge coins in your wallet to start this session. Top up in the Wallet tab, then tap “I've started charging” again.",
      );
    }
  };

  const openWalletCard = () => {
    setCoinShort(null);
    // Let the popup finish closing (it locks page scrolling) before switching
    // tabs, so the wallet opens cleanly at the top of its own view.
    window.setTimeout(() => {
      onOpenWallet();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }, 200);
  };

  const handleMoved = async (code?: string) => {
    await confirmMoved(code ? { code } : {});
    toast.success(
      code
        ? "Move code accepted — overtime has stopped and the gun is free."
        : "Thanks! The charging gun is free for the next driver.",
    );
  };

  const handleRequestCode = async () => {
    const r = await requestMoveCode({});
    toast.success(
      r.issued
        ? "A move code is already waiting for you with the station operator."
        : "Move code requested — collect it from the station operator at the desk.",
    );
  };

  const handleEnablePush = async () => {
    const result = await enablePushNotifications(client);
    if (result.ok) toast.success("Push notifications enabled.");
    else toast.error(result.reason);
  };

  // Is my bay ready (turn confirmed, waiting for driver to start)?
  const isMyTurn = myToday?.status === "confirmed" && !myToday.isQueued && myToday.stationName !== null && myToday.chargingStartedAt === null;

  return (
    <div className="space-y-6">
      {/* PWA install awareness (hidden when already installed) */}
      <InstallBanner compact />

      {/* Day stats strip */}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          icon={<CalendarClock className="size-4" />}
          label={
            summary?.allFull
              ? "All slots fully booked"
              : "Slots remaining today"
          }
          value={
            summary
              ? summary.allFull
                ? "Full"
                : `${summary.slotsRemaining}${
                    summary.slotsTotal ? ` / ${summary.slotsTotal}` : ""
                  }`
              : "…"
          }
        />
        <StatCard
          icon={<ListOrdered className="size-4" />}
          label="Drivers in queue"
          value={summary ? String(summary.queueLength) : "…"}
        />
        <StatCard
          icon={<Clock className="size-4" />}
          label="Charge time per driver"
          value={settings ? `${settings.slotDurationMinutes} min` : "…"}
        />
      </div>

      {/* Where to plug in: all stations with locations + live gun availability */}
      <StationLocations />

      {/* Day picker */}
      <div className="flex flex-wrap gap-2">
        {next7Days.map((d, i) => (
          <Button
            key={d}
            size="sm"
            variant={d === dateKey ? "default" : "outline"}
            onClick={() => setDayOffset(i)}
          >
            {i === 0 ? "Today" : fmtDateKey(d)}
          </Button>
        ))}
      </div>

      {/* Slot grid */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Pick a slot · {fmtDateKey(dateKey)}</CardTitle>
        </CardHeader>
        <CardContent>
          {allSlots === undefined ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {Array.from({ length: 12 }).map((_, i) => (
                <Skeleton key={i} className="h-16" />
              ))}
            </div>
          ) : gridSlots.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-4">
              <p className="text-sm font-medium">No available slots this day</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {dayOffset === 0
                  ? "Every remaining window is taken or already past — join the queue and we'll alert you when a charging gun frees up."
                  : "This day is fully booked or the station is closed (weekends). Join the queue to hold your place in line."}
              </p>
              <Button
                className="glow-lime-sm mt-3 gap-2"
                size="sm"
                onClick={handleJoinQueue}
                disabled={myToday !== null && dayOffset === 0}
              >
                <ListOrdered className="size-4" />
                Join the queue
              </Button>
            </div>
          ) : (
            <>
              {gunPicker === undefined ? (
                <Skeleton className="mb-4 h-16 w-full" />
              ) : (
                <GunPicker
                  picker={gunPicker}
                  selected={selectedGun}
                  onSelect={(id) => {
                    if (blockedByEmptyWallet()) return;
                    setSelectedGun(id);
                  }}
                />
              )}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                {gridSlots.map((s) => {
                  const unavailable =
                    s.status === "maintenance" || s.capacity === 0;
                  const disabled =
                    s.isPast ||
                    unavailable ||
                    pendingSlot !== null ||
                    (myToday !== null && dayOffset === 0);
                  return (
                    <button
                      key={s.startTs}
                      disabled={disabled}
                      onClick={() => handleBook(s.startTs)}
                      className={`rounded-lg border p-3 text-left transition-all ${
                        disabled
                          ? "border-border/60 bg-muted/30 opacity-60"
                          : "border-primary/40 bg-primary/5 hover:border-primary hover:bg-primary/15"
                      } ${pendingSlot === s.startTs ? "animate-pulse" : ""}`}
                    >
                      <p className="text-sm font-semibold">{s.label}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {s.isPast
                          ? "Passed"
                          : unavailable
                            ? "Unavailable"
                            : s.capacity - s.booked > 0
                              ? `${s.capacity - s.booked} gun${s.capacity - s.booked > 1 ? "s" : ""} free`
                              : selectedGun
                                ? "Taken — queues behind"
                                : "Available"}
                      </p>
                    </button>
                  );
                })}
              </div>
              {bookableCount === 0 && (
                <div className="mt-3 rounded-lg border border-dashed border-border p-4">
                  <p className="text-sm font-medium">
                    {operatorClosed
                      ? "No stations open for booking"
                      : "No bookable windows left"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {operatorClosed
                      ? "Every charging gun is marked unavailable by the operator right now. Guns open again once they have been physically checked and marked available at the start of business."
                      : dayOffset === 0
                        ? "Every remaining window has already passed or is taken — join the queue and we'll alert you when a charging gun frees up."
                        : "This day is fully booked. Join the queue to hold your place in line."}
                  </p>
                  {!operatorClosed && (
                    <Button
                      className="glow-lime-sm mt-3 gap-2"
                      size="sm"
                      onClick={handleJoinQueue}
                      disabled={myToday !== null && dayOffset === 0}
                    >
                      <ListOrdered className="size-4" />
                      Join the queue
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
          {myToday !== null && dayOffset === 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              You already have a booking today — cancel it above to rebook.
            </p>
          )}
        </CardContent>
      </Card>

      {/* My session card (after the slot picker, before the queue) */}
      <Card className="border-primary/25 bg-gradient-to-br from-card to-card/40">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <BatteryCharging className="size-5 text-primary" />
                My session today
              </CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                {settings
                  ? `Station open ${fmtHm12(settings.openingTime)}–${fmtHm12(settings.closingTime)} (UTC)`
                  : "Loading…"}
              </p>
            </div>
            <Button
              variant={mySubs && mySubs.length > 0 ? "outline" : "secondary"}
              size="sm"
              className="gap-2"
              onClick={handleEnablePush}
              disabled={mySubs !== undefined && mySubs.length > 0}
            >
              <BellRing className="size-4" />
              {mySubs && mySubs.length > 0 ? "Notifications on" : "Enable notifications"}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {myToday === undefined ? (
            <Skeleton className="h-24 w-full" />
          ) : myToday === null ? (
            <div className="flex items-center gap-3 rounded-lg border border-dashed border-border p-4">
              <CalendarClock className="size-5 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                You have no booking today. Pick a slot above — every driver gets{" "}
                {settings
                  ? `${settings.slotDurationMinutes} minutes`
                  : "the operator's configured session length"}
                .
              </p>
            </div>
          ) : (
            <SessionCard
              myToday={myToday}
              myQueuePos={myQueuePos}
              now={now}
              chargeMinutes={chosenMinutes}
              defaultMinutes={defaultMinutes}
              chosenMinutes={chosenMinutes}
              onChooseMinutes={setSessionMinutes}
              wallet={wallet}
              onStart={handleStart}
              onMoved={handleMoved}
              onRequestCode={handleRequestCode}
              onCancel={handleCancel}
            />
          )}
        </CardContent>
      </Card>

      {/* Queue */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ListOrdered className="size-4 text-primary" />
            Queue · {fmtDateKey(dateKey)}
          </CardTitle>
        </CardHeader>
        <CardContent>          {queue === undefined ? (
            <Skeleton className="h-10 w-full" />
          ) : queue.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody waiting right now.</p>
          ) : (
            <QueueListing queue={queue} myBookingId={myToday?._id ?? null} />
          )}
        </CardContent>
      </Card>

      {/* Pay-as-you-go wallet summary — the full wallet lives in its own tab. */}
      <WalletSummary wallet={wallet} onOpen={onOpenWallet} />

      {/* Relatable explanation when a driver can't pay for a session yet. */}
      <AlertDialog
        open={coinShort !== null}
        onOpenChange={(open) => {
          if (!open) setCoinShort(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Coins className="size-5 text-primary" />
              You need a few more charge coins
            </AlertDialogTitle>
            <AlertDialogDescription>
              {coinShort &&
              coinShort.needed !== null &&
              coinShort.balance !== null ? (
                <>
                  Your wallet holds <strong>{coinShort.balance} charge coins</strong> and
                  one session costs {coinShort.needed}. Top up in your wallet and your
                  charging gun stays yours — you don't need to book again.
                </>
              ) : (
                <>
                  Your wallet doesn't have enough charge coins for a session yet. Top up
                  below, then tap “I've started charging” again.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <AlertDialogAction onClick={openWalletCard}>Top up my wallet</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Shown when a driver with an empty (or too-thin) wallet taps a gun or a
          time slot: nothing gets reserved until the wallet can pay. */}
      <AlertDialog
        open={coinBlock !== null}
        onOpenChange={(open) => {
          if (!open) setCoinBlock(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Coins className="size-5 text-primary" />
              You don't have any charge coins yet
            </AlertDialogTitle>
            <AlertDialogDescription>
              Charge coins pay for charging, so a charging gun and time slot can only be
              reserved once your wallet has some.
              {coinBlock && coinBlock.needed > 0
                ? ` ${coinBlock.needed} coins covers one session.`
                : ""}{" "}
              Top up in the Wallet tab, then come back and pick your slot.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <AlertDialogAction onClick={openWalletCard}>Buy / top up coins</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/**
 * Free-form session length. The presets cover the common cases; this handles
 * "25 minutes" without forcing a dropdown. Typing is never clamped mid-keystroke
 * (that made "4" impossible to finish), only on blur or Enter, and the value is
 * always rounded to a 5-minute step inside the 5–60 range the server enforces.
 */
function CustomMinutesInput({
  value,
  onChange,
}: {
  value: number;
  onChange: (minutes: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number(draft);
    const next = Number.isFinite(parsed)
      ? Math.min(60, Math.max(20, Math.round(parsed / 5) * 5))
      : value;
    setDraft(String(next));
    if (next !== value) onChange(next);
  };

  return (
    <div className="flex items-center gap-1.5">
      <Input
        type="number"
        inputMode="numeric"
        min={20}
        max={60}
        step={5}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
        className="h-9 w-20"
        aria-label="Custom charge time in minutes"
      />
      <span className="text-xs text-muted-foreground">min</span>
    </div>
  );
}

function SessionCard({
  myToday,
  myQueuePos,
  now,
  chargeMinutes,
  defaultMinutes,
  chosenMinutes,
  onChooseMinutes,
  wallet,
  onStart,
  onMoved,
  onRequestCode,
  onCancel,
}: {
  myToday: NonNullable<MyToday>;
  myQueuePos: number | null;
  now: number;
  /** Session length for the copy (driver's choice or the admin default). */
  chargeMinutes: number;
  /** Admin-configured default, offered as the "Default" chip. */
  defaultMinutes: number;
  chosenMinutes: number;
  onChooseMinutes: (minutes: number) => void;
  wallet: WalletInfo | undefined;
  onStart: (minutes: number) => Promise<void>;
  onMoved: (code?: string) => Promise<void>;
  onRequestCode: () => Promise<void>;
  onCancel: () => void;
}) {
  // Move-code flow state (only used once the free move window has passed).
  const [moveCode, setMoveCode] = useState("");
  const [moveError, setMoveError] = useState<string | null>(null);
  const [moveBusy, setMoveBusy] = useState(false);
  const [codeRequested, setCodeRequested] = useState(false);

  const codeRequired =
    myToday.status === "completed" &&
    myToday.moveCodeRequiredAt !== null &&
    now > myToday.moveCodeRequiredAt;
  const requestedAt = myToday.moveCodeRequestedAt ?? (codeRequested ? now : null);

  const submitMove = async (withCode: boolean) => {
    setMoveBusy(true);
    setMoveError(null);
    try {
      await onMoved(withCode ? moveCode.trim() : undefined);
    } catch (e) {
      setMoveError(
        e instanceof Error ? e.message : "Couldn't confirm your move. Try again.",
      );
    } finally {
      setMoveBusy(false);
    }
  };

  const askForCode = async () => {
    setMoveBusy(true);
    setMoveError(null);
    try {
      await onRequestCode();
      setCodeRequested(true);
    } catch (e) {
      setMoveError(e instanceof Error ? e.message : "Couldn't request a move code.");
    } finally {
      setMoveBusy(false);
    }
  };
  // NOTE: status "completed" handling lives here via graceDeadline
  const isCharging = myToday.status === "charging";
  const awaitingStart =
    myToday.status === "confirmed" && !myToday.isQueued && myToday.stationName !== null && myToday.chargingStartedAt === null;
  const inQueue = myToday.isQueued;

  return (
    <div className="rounded-lg border border-border/70 bg-background/50 p-4">
      {inQueue && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="border-primary/40 bg-primary/10 text-primary">In queue</Badge>
            <span className="text-sm text-muted-foreground">for {myToday.bookingDate}</span>
            {myToday.stationName && (
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                <MapPin className="size-3.5" />
                waiting on {myToday.stationName}
                {myToday.stationLocation ? ` · ${myToday.stationLocation}` : ""}
              </span>
            )}
          </div>
          <p className="mt-3 text-3xl font-bold text-primary">#{myQueuePos ?? "?"}</p>
          <p className="text-sm text-muted-foreground">
            {myToday.stationName
              ? "The gun serves its own waitlist first — we'll notify you in-app and by email the moment it frees up."
              : "We'll notify you in-app and by email the moment it's your turn."}
          </p>
          <Button size="sm" variant="outline" className="mt-4" onClick={onCancel}>
            Leave queue
          </Button>
        </>
      )}

      {awaitingStart && (
        <>
          <div className="flex items-center gap-2">
            <Badge className="border-amber-500/40 bg-amber-500/10 text-amber-400">
              Your turn
            </Badge>
            {myToday.stationName && (
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                <MapPin className="size-3.5" />
                {myToday.stationName}
                {myToday.stationLocation && (
                  <span className="text-xs">· {myToday.stationLocation}</span>
                )}
              </span>
            )}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Your charging gun is ready. Plug in your EV, then confirm below to start your{" "}
            {chargeMinutes > 0 ? `${chargeMinutes}-minute` : "charging"} session timer.
            The clock starts when you tap the button — starting early never shortens or
            lengthens the session.
          </p>
          <div className="mt-4 rounded-lg border border-border/60 bg-background/40 p-3">
            <p className="text-sm font-medium">How long do you want to charge?</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Pick a preset or type your own — from 20 minutes up to 1 hour, in
              5-minute steps.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {[20, 30, 40].map((m) => (
                <Button
                  key={m}
                  size="sm"
                  variant={chosenMinutes === m ? "default" : "outline"}
                  onClick={() => onChooseMinutes(m)}
                >
                  {m} min{m === defaultMinutes ? " · default" : ""}
                </Button>
              ))}
              <CustomMinutesInput value={chosenMinutes} onChange={onChooseMinutes} />
            </div>
            {wallet && (
              <p className="mt-2 text-xs text-muted-foreground">
                Balance {wallet.coins} coins · {chosenMinutes} min uses about{" "}
                {Math.max(
                  1,
                  Math.ceil(
                    wallet.chargerPowerKw *
                      (chosenMinutes / 60) *
                      wallet.coinsPerKwh,
                  ),
                )}{" "}
                coins.
                {wallet.coins <
                Math.max(
                  1,
                  Math.ceil(
                    wallet.chargerPowerKw *
                      (chosenMinutes / 60) *
                      wallet.coinsPerKwh,
                  ),
                )
                  ? " Top up in the Wallet tab before you start."
                  : ""}
              </p>
            )}
          </div>
          <Button
            size="lg"
            className="glow-lime mt-4 gap-2"
            onClick={() => onStart(chosenMinutes)}
          >
            <LogIn className="size-5" />
            I've started charging
          </Button>
          <Button size="sm" variant="ghost" className="ml-2" onClick={onCancel}>
            Cancel
          </Button>
        </>
      )}

      {isCharging && myToday.slotEndTime && (
        <>
          <div className="flex items-center gap-2">
            <Badge className="border-primary/50 bg-primary/15 text-primary">Charging now</Badge>
            {myToday.stationName && (
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                <MapPin className="size-3.5" />
                {myToday.stationName}
                {myToday.stationLocation && (
                  <span className="text-xs">· {myToday.stationLocation}</span>
                )}
              </span>
            )}
          </div>
          <p className="mt-3 text-3xl font-bold">
            {fmtCountdown(myToday.slotEndTime, now)}
            <span className="ml-2 text-sm font-normal text-muted-foreground">remaining</span>
          </p>
          <p className="text-sm text-muted-foreground">
            {chargeMinutes > 0 ? `${chargeMinutes}-minute session · ` : ""}ends{" "}
            {fmtTime(myToday.slotEndTime)} · we'll notify you at 10 minutes left.
          </p>
          {wallet && myToday.chargingStartedAt !== null && (
            <p className="mt-1 text-xs text-muted-foreground">
              Used so far ≈{" "}
              {(
                (wallet.chargerPowerKw *
                  (now - myToday.chargingStartedAt)) /
                3_600_000
              ).toFixed(2)}{" "}
              kWh ≈{" "}
              {Math.round(
                wallet.coinsPerKwh *
                  ((wallet.chargerPowerKw * (now - myToday.chargingStartedAt)) /
                    3_600_000),
              )}{" "}
              coins · wallet {wallet.coins} coins
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {/* Finishing early is a normal move, not an overstay: settle the
                energy delivered and free the gun without a move code. */}
            <Button
              size="sm"
              className="glow-lime-sm gap-1.5"
              onClick={() => submitMove(false)}
              disabled={moveBusy}
            >
              {moveBusy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <CheckCircle2 className="size-4" />
              )}
              I've moved my EV
            </Button>
            <Button size="sm" variant="outline" onClick={onCancel}>
              Cancel session
            </Button>
          </div>
          {moveError && <p className="mt-2 text-xs text-destructive">{moveError}</p>}
        </>
      )}

      {myToday.status === "completed" && myToday.graceDeadline && !myToday.releasedAt && (
        <>
          <div className="flex items-center gap-2">
            <Badge className="border-emerald-500/40 bg-emerald-500/10 text-emerald-400">
              Fully charged
            </Badge>
            {myToday.stationName && (
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                <MapPin className="size-3.5" />
                {myToday.stationName}
                {myToday.stationLocation && (
                  <span className="text-xs">· {myToday.stationLocation}</span>
                )}
              </span>
            )}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Please move your EV now. One minute after your session ends, overtime is
            billed at {wallet?.overtimeCoinsPerMinute ?? 0} coins per minute — taken from
            your wallet until it runs out, then added to your account balance — and only
            a move code from the station operator will stop it. The operator is alerted
            if the gun is still held at {fmtTime(myToday.graceDeadline)} (
            {fmtCountdown(myToday.graceDeadline, now)} left).
          </p>
          {(myToday.energyKwh !== null || myToday.coinsCharged !== null) && (
            <p className="mt-1 text-xs text-muted-foreground">
              This session: {myToday.energyKwh ?? 0} kWh · {myToday.coinsCharged ?? 0}{" "}
              coins
            </p>
          )}
          {codeRequired ? (
            <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-amber-400">
                <KeyRound className="size-4" />
                Overtime is running
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Your session ended more than a minute ago, so a move code is needed.
                Collect the code from the station operator at{" "}
                {myToday.stationName ?? "your charging gun"}
                {myToday.stationLocation ? ` (${myToday.stationLocation})` : ""}, then
                enter it here to confirm your EV is moved and stop the charge.
              </p>
              {(myToday.overtimeMinutes ?? 0) > 0 && (
                <p className="mt-1 text-xs font-medium text-amber-400">
                  Overtime so far: {myToday.overtimeMinutes} min ·{" "}
                  {myToday.overtimeCoins ?? 0} coins
                </p>
              )}
              {!requestedAt ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  onClick={askForCode}
                  disabled={moveBusy}
                >
                  {moveBusy ? (
                    <Loader2 className="mr-1 size-4 animate-spin" />
                  ) : (
                    <KeyRound className="mr-1 size-4" />
                  )}
                  Request my move code
                </Button>
              ) : (
                <div className="mt-3 space-y-2">
                  <p className="text-xs text-muted-foreground">
                    {myToday.moveCodeIssued
                      ? "Your code is ready — the operator at the desk has it."
                      : requestedAt
                        ? `Code requested at ${fmtTime(requestedAt)}. The operator has been alerted.`
                        : ""}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={moveCode}
                      onChange={(e) => setMoveCode(e.target.value)}
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="6-digit move code"
                      className="h-9 w-40 tracking-widest"
                      aria-label="Move code"
                    />
                    <Button
                      size="sm"
                      className="glow-lime-sm"
                      onClick={() => submitMove(true)}
                      disabled={moveBusy || moveCode.replace(/\D/g, "").length < 4}
                    >
                      {moveBusy ? (
                        <Loader2 className="mr-1 size-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="mr-1 size-4" />
                      )}
                      Confirm EV moved
                    </Button>
                    {!myToday.moveCodeIssued && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={askForCode}
                        disabled={moveBusy}
                      >
                        Resend request
                      </Button>
                    )}
                  </div>
                  {moveError && (
                    <p className="text-xs text-destructive">{moveError}</p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              <Button
                size="lg"
                className="glow-lime mt-4 gap-2"
                onClick={() => submitMove(false)}
                disabled={moveBusy}
              >
                {moveBusy ? (
                  <Loader2 className="size-5 animate-spin" />
                ) : (
                  <CheckCircle2 className="size-5" />
                )}
                I've moved my EV
              </Button>
              {moveError && (
                <p className="mt-2 text-xs text-destructive">{moveError}</p>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

/* ---------------- Bookings tab ---------------- */

function HistoryPanel() {
  const history = useQuery(api.appBookings.myBookings, { limit: 30 }) as BookingRow[] | undefined;
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Booking history</CardTitle>
      </CardHeader>
      <CardContent>
        {history === undefined ? (
          <Skeleton className="h-24 w-full" />
        ) : history.length === 0 ? (
          <p className="text-sm text-muted-foreground">No bookings yet.</p>
        ) : (
          <div className="space-y-2">
            {history.map((b) => (
              <div
                key={b._id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/50 bg-background/40 px-3 py-2 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className={statusTone[b.status] ?? ""}>
                    {b.status.replace(/_/g, " ")}
                  </Badge>
                  <span className="font-medium">{fmtDateKey(b.bookingDate)}</span>
                  <span className="text-muted-foreground">
                    {b.slotStartTime !== null
                      ? `${fmtTime(b.slotStartTime)} → ${fmtTime(b.slotEndTime)}`
                      : b.isQueued
                        ? "queued"
                        : ""}
                  </span>
                  {b.stationName && (
                    <span className="text-muted-foreground">
                      · {b.stationName}
                      {b.stationLocation ? ` · ${b.stationLocation}` : ""}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ---------------- Profile ---------------- */

function ProfileForm({
  initial,
  required = false,
}: {
  initial: { name: string; phone: string; vehicleReg: string };
  required?: boolean;
}) {
  const profile = useQuery(api.profiles.myProfile);
  const saveProfile = useMutation(api.profiles.saveProfile);
  const { signIn } = useAuthActions();
  const [name, setName] = useState(initial.name);
  const [phone, setPhone] = useState(initial.phone);
  const [vehicleReg, setVehicleReg] = useState(initial.vehicleReg);
  const [saving, setSaving] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);

  const sendNewCode = async () => {
    if (!profile?.email) return;
    setSendingCode(true);
    try {
      await signIn("email-otp", { email: profile.email });
      toast.success(
        `A fresh 6-digit sign-in code was sent to ${profile.email}. It's valid for 15 minutes.`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Couldn't send a new code. Try again.",
      );
    } finally {
      setSendingCode(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveProfile({ name, phone, vehicleReg });
      toast.success(
        required ? "Profile saved — welcome to ECQM EV Charging!" : "Profile updated.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="max-w-xl">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <User className="size-4 text-primary" />
          {required ? "Complete your driver profile" : "Profile settings"}
        </CardTitle>
        {required && (
          <p className="text-sm text-muted-foreground">
            These details are required before booking. We use them to contact you about your
            session and identify your vehicle at the station.
          </p>
        )}
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Full name">
            <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
          </Field>
          <Field label="Email (sign-in email, read-only)">
            <Input value={profile?.email ?? ""} disabled />
          </Field>
          <Field label="Phone number">
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
              type="tel"
              placeholder="+44 7700 900123"
            />
          </Field>
          <Field label="Vehicle registration">
            <Input
              value={vehicleReg}
              onChange={(e) => setVehicleReg(e.target.value.toUpperCase())}
              required
              placeholder="AB12 CDE"
            />
          </Field>
          <Button type="submit" className="glow-lime-sm gap-2" disabled={saving}>
            <Save className="size-4" />
            {saving ? "Saving…" : required ? "Save & continue" : "Save changes"}
          </Button>
        </form>

        {!required && (
          <div className="mt-6 space-y-3 border-t border-border/60 pt-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="flex items-center gap-2 text-sm font-medium">
                  <KeyRound className="size-4 text-primary" />
                  Forgot password / new sign-in code
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  ECQM uses passwordless sign-in — there's no password to reset. If you're
                  locked out or want to sign in on a new device, we'll email you a fresh
                  6-digit code (valid for 15 minutes).
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              className="gap-2"
              onClick={sendNewCode}
              disabled={sendingCode || !profile?.email}
            >
              {sendingCode ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <KeyRound className="size-4" />
              )}
              {sendingCode ? "Sending code…" : "Email me a new sign-in code"}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ---------------- Notification preferences ---------------- */

function NotificationPrefsCard() {
  const prefs = useQuery(api.notificationPrefs.myPrefs) as
    | { email: boolean; push: boolean; custom: boolean }
    | undefined;
  const update = useMutation(api.notificationPrefs.updateMine);
  const [saving, setSaving] = useState(false);

  const setPref = async (key: "email" | "push", value: boolean) => {
    setSaving(true);
    try {
      await update({ [key]: value });
      toast.success(
        value
          ? key === "email"
            ? "Email notifications on."
            : "Push notifications on."
          : key === "email"
            ? "Email notifications off."
            : "Push notifications off.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save preference.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="max-w-xl">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <BellRing className="size-4 text-primary" />
          Notification preferences
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Choose how ECQM reaches you — your settings are independent of everyone else's
          and of the station-wide defaults.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between rounded-lg border border-border/60 p-3">
          <div className="flex items-start gap-3">
            {prefs?.email ? (
              <Bell className="mt-0.5 size-4 text-primary" />
            ) : (
              <BellOff className="mt-0.5 size-4 text-muted-foreground" />
            )}
            <div>
              <p className="text-sm font-medium">Email notifications</p>
              <p className="text-xs text-muted-foreground">
                Booking confirmations, your-turn alerts and full-charge reminders.
              </p>
            </div>
          </div>
          <Switch
            checked={prefs?.email ?? false}
            onCheckedChange={(v) => setPref("email", v)}
            disabled={saving || prefs === undefined}
          />
        </div>
        <div className="flex items-center justify-between rounded-lg border border-border/60 p-3">
          <div className="flex items-start gap-3">
            {prefs?.push ? (
              <Bell className="mt-0.5 size-4 text-primary" />
            ) : (
              <BellOff className="mt-0.5 size-4 text-muted-foreground" />
            )}
            <div>
              <p className="text-sm font-medium">Push notifications</p>
              <p className="text-xs text-muted-foreground">
                Browser/device alerts — enable push below to receive them.
              </p>
            </div>
          </div>
          <Switch
            checked={prefs?.push ?? false}
            onCheckedChange={(v) => setPref("push", v)}
            disabled={saving || prefs === undefined}
          />
        </div>
        {prefs && !prefs.custom && (
          <p className="text-xs text-muted-foreground">
            Currently following the station-wide defaults. Saving a change creates your personal
            override.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/* ---------------- Shared ---------------- */

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="space-y-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function StatCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <Card className="border-border/60">
      <CardContent className="flex items-center gap-3 p-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-xl font-bold leading-tight">{value}</p>
          <p className="truncate text-xs text-muted-foreground">{label}</p>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * "Station locations" — every station with its physical location and how
 * many of its 2 guns are free right now, so a driver always knows where to
 * plug in without asking the operator.
 */
function StationLocations() {
  const stations = useQuery(api.walkIns.stations, {}) as
    | {
        _id: string;
        label: string;
        stationName: string;
        gun: string | null;
        location: string | null;
        status: string;
        adminOpen: boolean;
      }[]
    | undefined;

  const grouped = useMemo(() => {
    if (!stations) return undefined;
    const map = new Map<
      string,
      {
        name: string;
        location: string | null;
        free: number;
        total: number;
        unavailable: boolean;
      }
    >();
    const order: string[] = [];
    for (const s of stations) {
      const key = `${s.stationName}#${s.location ?? ""}`;
      if (!map.has(key)) {
        order.push(key);
        map.set(key, {
          name: s.stationName,
          location: s.location,
          free: 0,
          total: 0,
          unavailable: false,
        });
      }
      const g = map.get(key)!;
      g.total += 1;
      // Only guns the operator has actually marked Available today count as
      // free; a closed gun is never advertised as usable capacity.
      if (!s.adminOpen && s.status !== "maintenance") {
        g.unavailable = true;
      }
      if (s.status === "available" && s.adminOpen) g.free += 1;
    }
    return order.map((k) => map.get(k)!);
  }, [stations]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <MapPin className="size-4 text-primary" />
          Station locations
        </CardTitle>
      </CardHeader>
      <CardContent>
        {grouped === undefined ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {grouped.map((g) => (
              <div key={g.name} className="rounded-lg border border-border/60 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">{g.name}</p>
                  <Badge
                    variant="outline"
                    className={
                      g.free > 0
                        ? "border-primary/50 text-primary"
                        : g.unavailable
                          ? "border-amber-500/50 text-amber-400"
                          : "text-muted-foreground"
                    }
                  >
                    {g.free > 0
                      ? `${g.free}/${g.total} free`
                      : g.unavailable
                        ? "Unavailable"
                        : "busy"}
                  </Badge>
                </div>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                  <MapPin className="size-3.5" />
                  {g.location ?? "Location not set"}
                </p>
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Plugging in without a booking? Scan the QR code at the gun and use
          the check-in page so your session is tracked.
        </p>
      </CardContent>
    </Card>
  );
}

/**
 * "Choose your charging gun" — groups every bookable gun by its physical
 * station and location so the driver can book the exact bay they want. A gun
 * is selectable only when the server marks it bookable for the chosen day
 * (not under maintenance, not already claimed by a live booking). Leaving it
 * unselected keeps the previous behaviour: the system assigns any free gun.
 */
function GunPicker({
  picker,
  selected,
  onSelect,
}: {
  picker: PickerGun[];
  selected: string | null;
  onSelect: (gunId: string | null) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<
      string,
      { name: string; location: string | null; guns: PickerGun[] }
    >();
    for (const g of picker) {
      const key = `${g.stationName}#${g.location ?? ""}`;
      if (!map.has(key)) {
        map.set(key, { name: g.stationName, location: g.location, guns: [] });
      }
      map.get(key)!.guns.push(g);
    }
    return Array.from(map.values());
  }, [picker]);

  const chosen = selected
    ? picker.find((g) => g._id === selected) ?? null
    : null;
  const chosenBusy = chosen ? chosen.claimed || chosen.waiters > 0 : false;

  // Immediate feedback the moment a gun is picked (before any slot choice):
  // free vs booked, and exactly which queue place a busy gun would give.
  const tellAvailable = (g: PickerGun) => {
    if (!g.bookable) return;
    if (g.claimed || g.waiters > 0) {
      toast.warning(
        `${g.label} is busy right now — choosing it puts you #${g.waiters + 1} in this gun's own queue. We'll alert you the moment it frees up.`,
      );
    } else {
      toast.success(
        `${g.label} is free right now — book a slot and you can plug in immediately.`,
      );
    }
  };

  return (
    <div className="mb-4 rounded-lg border border-border/60 bg-muted/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">Choose your charging gun</p>
          <p className="text-xs text-muted-foreground">
            {chosen ? (
              <span>
                Booking on{" "}
                <span className="font-semibold text-primary">{chosen.label}</span>
                {chosen.location ? ` · ${chosen.location}` : ""} — or{" "}
              </span>
            ) : (
              "Optional — book the exact gun you'll plug into. Busy guns hold your place in their queue, or you can let the system assign any free one."
            )}
          </p>
        </div>
        {chosen && (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 shrink-0 text-xs"
            onClick={() => onSelect(null)}
          >
            Any free gun
          </Button>
        )}
      </div>
      {chosen && (
        <div
          className={`mt-2 rounded-md border p-3 text-sm ${
            chosen.claimed || chosen.waiters > 0
              ? "border-amber-500/40 bg-amber-500/10"
              : "border-primary/40 bg-primary/10"
          }`}
        >
          <p
            className={`font-medium ${
              chosenBusy ? "text-amber-400" : "text-primary"
            }`}
          >
            {chosenBusy ? "Currently booked" : "Free right now"} —{" "}
            {chosen.label}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {chosenBusy
              ? `Someone is charging (or booked) on this gun today. If you still want it, you'll hold place #${chosen.waiters + 1} in this gun's own queue — full slot windows stay clickable and you're notified the moment it frees up.`
              : `Nobody is on this gun for the selected day. Pick a slot window below and you can plug in immediately when your slot starts${chosen.location ? ` at ${chosen.location}` : ""}.`}
          </p>
        </div>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map((st) => {
          const key = `${st.name}#${st.location ?? ""}`;
          const openGuns = st.guns.filter((g) => g.bookable);
          // "Free" means: operator-marked Available, nobody on it now, and no
          // one waiting on its queue.
          const free = openGuns.filter((g) => !g.claimed && g.waiters === 0).length;
          const closed = openGuns.length === 0;
          return (
            <div
              key={key}
              className="rounded-lg border border-border/60 bg-background/40 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">{st.name}</p>
                <Badge
                  variant="outline"
                  className={
                    closed
                      ? "border-amber-500/50 text-amber-400"
                      : free > 0
                        ? "border-primary/50 text-primary"
                        : "text-muted-foreground"
                  }
                >
                  {closed
                    ? "Unavailable"
                    : free > 0
                      ? `${free}/${st.guns.length} free`
                      : "busy"}
                </Badge>
              </div>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                <MapPin className="size-3" />
                {st.location ?? "Location not set"}
              </p>              <div className="mt-2 flex flex-wrap gap-1.5">
                {st.guns.map((g) => (
                  <button
                    key={g._id}
                    type="button"
                    disabled={!g.bookable}
                    title={
                      g.status === "maintenance"
                        ? "Under maintenance"
                        : !g.bookable
                          ? "Marked unavailable by the operator right now"
                          : g.waiters > 0 || g.claimed
                            ? `Busy — you'd be #${g.waiters + 1} in this gun's queue if you book it`
                            : `Free — plug in immediately once your slot starts`
                    }
                    onClick={() => {
                      tellAvailable(g);
                      onSelect(g._id === selected ? null : g._id);
                    }}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-all ${
                      g.status === "maintenance"
                        ? "cursor-not-allowed border-border/40 bg-muted/30 text-muted-foreground opacity-60"
                        : !g.bookable
                          ? "cursor-not-allowed border-border/40 bg-muted/30 text-muted-foreground line-through opacity-60"
                          : g._id === selected
                            ? "border-primary bg-primary/15 text-primary"
                            : g.waiters > 0 || g.claimed
                              ? "border-amber-500/50 bg-amber-500/5 text-amber-500 hover:border-amber-500 hover:bg-amber-500/10"
                              : "border-border/60 bg-background hover:border-primary hover:bg-primary/10"
                      }`}
                  >
                    {g.gun ? `Gun ${g.gun}` : g.label}
                    {g.status === "maintenance"
                      ? " · maintenance"
                      : !g.bookable
                        ? " · unavailable"
                        : g.waiters > 0
                          ? ` · queue #${g.waiters + 1}`
                          : ""}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Queue panel: one section per waitlist — the global "any free gun" pool
 * first, then each gun's own independent line. Positions are per-queue,
 * exactly as the booking engine (and every email) reports them.
 */
function QueueListing({
  queue,
  myBookingId,
}: {
  queue: QueueRow[];
  myBookingId: string | null;
}) {
  const groups = useMemo(() => {
    const global = queue.filter((q) => q.gun === null);
    const byGun = new Map<string, QueueRow[]>();
    for (const q of queue) {
      if (q.gun === null) continue;
      if (!byGun.has(q.gun)) byGun.set(q.gun, []);
      byGun.get(q.gun)!.push(q);
    }
    return [
      ...(global.length > 0
        ? [{ label: "Any free gun", rows: global, location: null as string | null }]
        : []),
      ...Array.from(byGun.entries()).map(([gun, rows]) => ({
        label: gun,
        rows,
        location: null as string | null,
      })),
    ];
  }, [queue]);

  const row = (q: QueueRow) => (
    <li
      key={q.bookingId}
      className={`flex items-center gap-3 rounded-md border px-3 py-2 text-sm ${
        q.bookingId === myBookingId
          ? "border-primary/50 bg-primary/10"
          : "border-border/50 bg-background/40"
      }`}
    >
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
        {q.position}
      </span>
      <span className="truncate font-medium">
        {q.bookingId === myBookingId ? "You" : q.name}
      </span>
    </li>
  );

  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <div key={g.label}>
          <div className="mb-1.5 flex items-center gap-1.5">
            <MapPin className="size-3.5 text-muted-foreground" />
            <p className="text-xs font-semibold text-muted-foreground">{g.label}</p>
            <Badge variant="outline" className="h-5 px-1.5 text-[10px] text-muted-foreground">
              {g.rows.length}
            </Badge>
          </div>
          <ol className="space-y-1.5">{g.rows.map(row)}</ol>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Wallet (pay-as-you-go) ---------------- */

const TXN_TONE: Record<string, string> = {
  topup: "text-emerald-400",
  session: "text-foreground",
  overtime: "text-amber-400",
  debt: "text-destructive",
  adjustment: "text-muted-foreground",
};

/** Plain-language labels — a driver reads "Top-up", not "topup". */
const TXN_LABEL: Record<string, string> = {
  topup: "Top-up",
  session: "Charging session",
  overtime: "Overtime",
  debt: "Outstanding balance",
  adjustment: "Operator adjustment",
};

/** Compact balance strip on the Charge tab — the full wallet has its own tab. */
function WalletSummary({
  wallet,
  onOpen,
}: {
  wallet: WalletInfo | undefined;
  onOpen: () => void;
}) {
  const sessions =
    wallet && wallet.sessionCoins > 0
      ? Math.floor(wallet.coins / wallet.sessionCoins)
      : 0;
  return (
    <Card className="border-primary/25">
      <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Wallet className="size-5" />
          </span>
          <div>
            <p className="text-lg font-bold leading-tight">
              {wallet === undefined ? "…" : `${wallet.coins} charge coins`}
            </p>
            <p className="text-xs text-muted-foreground">
              {wallet === undefined
                ? "Loading your wallet"
                : wallet.debtCoins > 0
                  ? `${wallet.debtCoins} coins owed — cleared by your next top-up`
                  : sessions > 0
                    ? `Enough for about ${sessions} full charging session${sessions === 1 ? "" : "s"}`
                    : "Add coins to start your next charging session"}
            </p>
          </div>
        </div>
        <Button size="sm" className="glow-lime-sm gap-1.5" onClick={onOpen}>
          <Coins className="size-4" />
          Open wallet
        </Button>
      </CardContent>
    </Card>
  );
}

/**
 * "Wallet" — one simple place to see the balance, understand what it buys,
 * add coins with mobile money and review every movement. Coins are spent per
 * kWh, and overtime past the move-EV deadline is kept as debt that the next
 * top-up clears first.
 */
function WalletPanel() {
  const wallet = useQuery(api.wallet.myWallet) as WalletInfo | undefined;
  const startTopUp = useMutation(api.wallet.startTopUp);
  const requestPayment = useAction(api.payments.requestTopUp);
  const checkPayment = useAction(api.payments.checkTopUp);
  const getProofUploadUrl = useMutation(api.payments.proofUploadUrl);
  const submitProof = useMutation(api.payments.submitTransferProof);
  const myProofs = useQuery(api.payments.myTransferProofs);
  const [coins, setCoins] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState<string | null>(null);
  // Manual bank-transfer path: receipt upload + the payer's own reference.
  const [bankRef, setBankRef] = useState("");
  const [proofNote, setProofNote] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofBusy, setProofBusy] = useState(false);

  const chosen = coins ?? wallet?.sessionCoins ?? 15;
  const price = wallet ? chosen * wallet.coinPrice : null;

  const sendProof = async () => {
    if (!wallet) return;
    // Reference is optional — the receipt is the proof.
    if (!proofFile) {
      toast.error("Attach a screenshot or PDF of your payment receipt.");
      return;
    }
    setProofBusy(true);
    try {
      // Downscale photo receipts before uploading (PDFs pass through).
      const outbound = await shrinkReceipt(proofFile);
      const uploadUrl = await getProofUploadUrl({});
      const upload = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          "Content-Type": outbound.type || "application/octet-stream",
        },
        body: outbound,
      });
      if (!upload.ok) {
        throw new Error("Couldn't upload the receipt — check your connection and try again.");
      }
      const { storageId } = (await upload.json()) as { storageId: string };
      await submitProof({
        coins: chosen,
        ...(bankRef.trim() ? { reference: bankRef.trim() } : {}),
        storageId: storageId as Id<"_storage">,
        fileName: outbound.name,
        ...(outbound.type ? { contentType: outbound.type } : {}),
        ...(proofNote.trim() ? { note: proofNote.trim() } : {}),
      });
      toast.success(
        "Proof sent. The station operator will check it and credit your wallet — you'll be notified the moment it lands.",
      );
      setBankRef("");
      setProofNote("");
      setProofFile(null);
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Couldn't send your payment proof.",
      );
    } finally {
      setProofBusy(false);
    }
  };

  const copyTransfer = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied.`);
    } catch {
      toast.error(`Copy ${value} manually.`);
    }
  };

  // Poll MoMo while a payment is outstanding — the callback may not reach a
  // deployment without a public URL, so the driver's own session settles it.
  useEffect(() => {
    if (!reference) return;
    let cancelled = false;
    let attempts = 0;
    const tick = async () => {
      attempts += 1;
      try {
        const r = await checkPayment({ reference });
        if (cancelled) return;
        if (r.status === "paid") {
          toast.success(
            `Wallet topped up — ${r.credited ?? ""} coins added${wallet?.debtCoins ? " after clearing your outstanding balance" : ""}.`,
          );
          setReference(null);
        } else if (r.status === "failed") {
          toast.error("That mobile money payment failed. Start a new top-up.");
          setReference(null);
        } else if (attempts >= 20) {
          setReference(null);
          toast.message(
            "Still waiting on MoMo. If you approved the prompt, tap \"I've paid — check\" in a moment.",
          );
        }
      } catch {
        if (attempts >= 20) setReference(null);
      }
    };
    const id = window.setInterval(() => {
      void tick();
    }, 7000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [reference, checkPayment, wallet?.debtCoins]);

  const buy = async () => {
    setBusy(true);
    try {
      const intent = await startTopUp({ coins: chosen });
      setReference(intent.reference);
      try {
        await requestPayment({ reference: intent.reference });
        toast.success(
          `Approve the ${money(intent.amount, intent.currency)} MoMo request on ${intent.msisdn}.`,
        );
      } catch (e) {
        // Nothing is outstanding on MoMo's side (unconfigured keys or a
        // rejected request) — drop the reference so the driver can retry.
        setReference(null);
        toast.error(
          e instanceof Error
            ? e.message
            : "Couldn't start the mobile money payment.",
        );
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't start the top-up.");
    } finally {
      setBusy(false);
    }
  };

  const checkNow = async () => {
    if (!reference) return;
    setBusy(true);
    try {
      const r = await checkPayment({ reference });
      if (r.status === "paid") {
        toast.success(`Wallet topped up — ${r.credited ?? ""} coins added.`);
        setReference(null);
      } else if (r.status === "failed") {
        toast.error("That payment failed. Start a new top-up.");
        setReference(null);
      } else if (r.status === "unconfigured") {
        setReference(null);
        toast.error(
          "We couldn't confirm that MoMo request. Use the bank transfer option below and upload your receipt.",
        );
      } else {
        toast.message("MoMo says the payment is still pending. Approve it, then check again.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't check the payment.");
    } finally {
      setBusy(false);
    }
  };

  if (wallet === undefined)
    return (
      <div className="space-y-4">
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    );

  const sessions =
    wallet.sessionCoins > 0 ? Math.floor(wallet.coins / wallet.sessionCoins) : 0;
  const kwh = wallet.coinsPerKwh > 0 ? Math.round(wallet.coins / wallet.coinsPerKwh) : 0;

  return (
    <Card className="border-primary/25">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Wallet className="size-4 text-primary" />
              Wallet
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Charge coins are your prepaid charging credit — add once, spend on any
              session.
            </p>
          </div>
          <Badge variant="outline" className="border-primary/40 text-primary">
            1 coin = {money(wallet.coinPrice, wallet.currency)}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Available balance
          </p>
          <div className="mt-1 flex flex-wrap items-end justify-between gap-2">
            <p className="text-4xl font-bold leading-none text-primary">
              {wallet.coins}
              <span className="ml-2 text-sm font-medium text-muted-foreground">
                charge coins
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              {sessions > 0
                ? `About ${sessions} full charging session${sessions === 1 ? "" : "s"}`
                : "Not enough for a full session yet"}{" "}
              · ≈ {kwh} kWh
            </p>
          </div>
          <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
            <MiniFact
              label="One full session"
              value={`${wallet.sessionCoins} coins · ${wallet.sessionMinutes} min`}
            />
            <MiniFact label="Charging rate" value={`${wallet.coinsPerKwh} coins / kWh`} />
            <MiniFact
              label="Overstay"
              value={`${wallet.overtimeCoinsPerMinute} coins / min`}
            />
          </div>
        </div>

        {wallet.debtCoins > 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
            <p className="text-xs text-destructive">
              You owe {wallet.debtCoins} coins from overtime. The next top-up clears this
              balance automatically before any coins reach your wallet.
            </p>
          </div>
        )}

        <div className="rounded-lg border border-border/60 p-3">
          <p className="text-sm font-medium">Add charge coins</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {wallet.paymentProviderReady
              ? `Pick an amount and approve the request on your phone from ${wallet.momoMasked ?? "your profile phone number"}. Your wallet is credited instantly and we'll notify you as soon as it lands.`
              : "Pick how many coins you need, transfer the total to the account below, then upload your receipt. We'll notify you the moment your wallet is credited."}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {[wallet.sessionCoins, wallet.sessionCoins * 4, wallet.sessionCoins * 10].map(
              (preset) => (
                <Button
                  key={preset}
                  size="sm"
                  variant={chosen === preset ? "default" : "outline"}
                  onClick={() => setCoins(preset)}
                >
                  {preset} coins
                </Button>
              ),
            )}
            <Input
              type="number"
              min={1}
              value={chosen}
              onChange={(e) => setCoins(Math.max(1, Number(e.target.value) || 1))}
              className="h-9 w-28"
              aria-label="Number of charge coins"
            />
          </div>
          {price !== null && (
            <p className="mt-2 text-sm">
              Total to pay{" "}
              <span className="font-semibold">{money(price, wallet.currency)}</span>
              <span className="text-xs text-muted-foreground">
                {" "}
                for {chosen} coins
              </span>
            </p>
          )}
          {wallet.paymentProviderReady && (
            <>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  className="glow-lime-sm gap-2"
                  size="sm"
                  onClick={buy}
                  disabled={busy || (reference !== null && !busy)}
                >
                  {busy ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Coins className="size-4" />
                  )}
                  {reference ? "Payment pending…" : "Pay with MoMo"}
                </Button>
                {reference && (
                  <Button size="sm" variant="outline" onClick={checkNow} disabled={busy}>
                    I've paid — check
                  </Button>
                )}
              </div>
              {reference && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Approve the MoMo prompt on your phone. This page checks automatically
                  every few seconds.
                </p>
              )}
            </>
          )}
        </div>

        {/* Bank transfer + proof of payment — available on every deployment. */}
        <div className="rounded-lg border border-border/60 p-3">
          <p className="text-sm font-medium">Pay by transfer to our MoMo account</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Transfer {price !== null ? money(price, wallet.currency) : "the amount"} from
            your bank app to the account below, then come back and submit your receipt.
            The operator credits your wallet after checking it.
          </p>
          <div className="mt-3 space-y-1.5 rounded-md border border-primary/25 bg-primary/5 p-3 text-sm">
            {[
              { label: "Account name", value: wallet.transfer.accountName },
              { label: "Account number", value: wallet.transfer.accountNumber },
              { label: "Bank", value: wallet.transfer.bank },
            ].map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between gap-2"
              >
                <span className="text-xs text-muted-foreground">{row.label}</span>
                <span className="flex items-center gap-1.5 font-semibold">
                  {row.value}
                  <button
                    type="button"
                    className="text-muted-foreground transition-colors hover:text-primary"
                    onClick={() => copyTransfer(row.value, row.label)}
                    aria-label={`Copy ${row.label}`}
                  >
                    <Copy className="size-3.5" />
                  </button>
                </span>
              </div>
            ))}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium" htmlFor="transfer-reference">
                Transaction reference (optional)
              </label>
              <Input
                id="transfer-reference"
                value={bankRef}
                onChange={(e) => setBankRef(e.target.value)}
                placeholder="Leave blank if your receipt has none"
                className="mt-1 h-9"
              />
            </div>
            <div>
              <label className="text-xs font-medium" htmlFor="transfer-proof">
                Payment receipt
              </label>
              <Input
                id="transfer-proof"
                type="file"
                accept="image/*,application/pdf"
                onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                className="mt-1 h-9 cursor-pointer file:mr-2 file:border-0 file:bg-transparent file:text-xs"
              />
            </div>
          </div>
          <div className="mt-2">
            <label className="text-xs font-medium" htmlFor="transfer-note">
              Note for the operator (optional)
            </label>
            <Input
              id="transfer-note"
              value={proofNote}
              onChange={(e) => setProofNote(e.target.value)}
              placeholder="Paid from my GTB account ending 1234"
              className="mt-1 h-9"
            />
          </div>
          <Button
            size="sm"
            className="glow-lime-sm mt-3 gap-2"
            onClick={sendProof}
            disabled={proofBusy}
          >
            {proofBusy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Upload className="size-4" />
            )}
            Submit payment proof
          </Button>

          {myProofs && myProofs.length > 0 && (
            <div className="mt-4">
              <p className="mb-1.5 text-xs font-semibold text-muted-foreground">
                Your transfer requests
              </p>
              <ul className="space-y-1.5">
                {myProofs.map((p) => (
                  <li
                    key={p._id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/50 bg-background/40 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">
                        {money(p.amount, p.currency)} · {p.coins} coins
                      </p>
                      <p className="truncate text-muted-foreground">
                        {p.reference ? `Ref ${p.reference} · ` : ""}
                        {new Date(p.createdAt).toLocaleString("en-NG", {
                          day: "numeric",
                          month: "short",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </p>
                      {p.reviewNote && (
                        <p className="mt-0.5 text-muted-foreground">{p.reviewNote}</p>
                      )}
                    </div>
                    <Badge
                      variant="outline"
                      className={
                        p.status === "approved"
                          ? "border-emerald-500/40 text-emerald-400"
                          : p.status === "rejected"
                            ? "border-destructive/40 text-destructive"
                            : "border-amber-500/40 text-amber-400"
                      }
                    >
                      {p.status === "pending" ? "Waiting for review" : p.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold text-muted-foreground">
            Recent activity
          </p>
          {wallet.transactions.length === 0 ? (
            <p className="rounded-md border border-dashed border-border/60 px-3 py-3 text-xs text-muted-foreground">
              Nothing yet. Your top-ups and charging sessions will show up here.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {wallet.transactions.map((t) => (
                <li
                  key={t._id}
                  className="flex items-start justify-between gap-3 rounded-md border border-border/50 bg-background/40 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{TXN_LABEL[t.kind] ?? "Wallet update"}</p>
                    <p className="truncate text-muted-foreground">{t.description}</p>
                    <p className="text-muted-foreground">
                      {new Date(t.createdAt).toLocaleString("en-NG", {
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={`font-semibold ${TXN_TONE[t.kind] ?? ""}`}>
                      {t.coins > 0 ? "+" : ""}
                      {t.coins} coins
                    </p>
                    <p className="text-muted-foreground">Balance {t.balanceAfter}</p>
                    {t.debtCoins > 0 && (
                      <p className="text-destructive">+{t.debtCoins} owed</p>
                    )}
                    {t.debtCoins < 0 && (
                      <p className="text-emerald-400">{t.debtCoins} owed cleared</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** Small at-a-glance figure inside the wallet balance panel. */
function MiniFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border/60 bg-background/60 px-2.5 py-2">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-xs font-semibold">{value}</p>
    </div>
  );
}
