import { useMemo, useState } from "react";
import { useConvex, useMutation, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { toast } from "sonner";
import {
  BatteryCharging,
  Bell,
  BellOff,
  BellRing,
  CalendarClock,
  Car,
  CheckCircle2,
  Clock,
  KeyRound,
  ListOrdered,
  Loader2,
  LogIn,
  MapPin,
  Phone,
  Save,
  User,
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
import { enablePushNotifications } from "@/lib/push";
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
          <ChargePanel />
        )}
      </TabsContent>
      <TabsContent value="bookings" className="mt-4">
        <HistoryPanel />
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

function ChargePanel() {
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

  const bookSlot = useMutation(api.appBookings.bookSlot);
  const bookAtStation = useMutation(api.appBookings.bookAtStation);
  const joinQueue = useMutation(api.appBookings.joinQueue);
  const cancelMine = useMutation(api.appBookings.cancelMine);
  const startCharging = useMutation(api.appBookings.startCharging);
  const confirmMoved = useMutation(api.appBookings.confirmMoved);

  const [selectedGun, setSelectedGun] = useState<string | null>(null);
  const [pendingSlot, setPendingSlot] = useState<number | null>(null);

  // Past-slot handling: a window whose start time has already passed is no
  // longer bookable and shows as "Passed". Computed against the live clock
  // (useNow ticks every 10s) because Convex queries only re-run on DB
  // changes — without this, stale "available" slots linger for hours.
  const gridSlots = useMemo(() => {
    return (allSlots ?? [])
      .map((s) => ({ ...s, isPast: s.startTs <= now }))
      // With a specific gun chosen, fully-booked windows stay clickable: a
      // busy gun queues the driver behind its existing sessions. Without a
      // gun choice only genuinely available windows make sense.
      .filter(
        (s) =>
          s.isPast ||
          s.status === "available" ||
          (s.status === "full" && selectedGun !== null),
      )
      .sort((a, b) => a.startTs - b.startTs);
  }, [allSlots, now, selectedGun]);
  const bookableCount = gridSlots.filter((s) => !s.isPast).length;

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

  const handleStart = async () => {
    try {
      await startCharging({});
      toast.success("Session started — have a good charge!");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't start.");
    }
  };

  const handleMoved = async () => {
    try {
      await confirmMoved({});
      toast.success("Thanks! The charging gun is free for the next driver.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't confirm.");
    }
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
          value={`${settings?.slotDurationMinutes ?? 45} min`}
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
                  onSelect={setSelectedGun}
                />
              )}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                {gridSlots.map((s) => {
                  const disabled =
                    s.isPast ||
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
                  <p className="text-sm font-medium">No bookable windows left</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {dayOffset === 0
                      ? "Every remaining window has already passed or is taken — join the queue and we'll alert you when a charging gun frees up."
                      : "This day is fully booked. Join the queue to hold your place in line."}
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
                {settings?.slotDurationMinutes ?? 45} minutes.
              </p>
            </div>
          ) : (
            <SessionCard
              myToday={myToday}
              myQueuePos={myQueuePos}
              now={now}
              onStart={handleStart}
              onMoved={handleMoved}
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
    </div>
  );
}

function SessionCard({
  myToday,
  myQueuePos,
  now,
  onStart,
  onMoved,
  onCancel,
}: {
  myToday: NonNullable<MyToday>;
  myQueuePos: number | null;
  now: number;
  onStart: () => void;
  onMoved: () => void;
  onCancel: () => void;
}) {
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
            {myToday.slotEndTime && myToday.slotStartTime
              ? Math.round((myToday.slotEndTime - myToday.slotStartTime) / 60_000)
              : 45}
            -minute session timer.
          </p>
          <Button size="lg" className="glow-lime mt-4 gap-2" onClick={onStart}>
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
            Ends {fmtTime(myToday.slotEndTime)} · we'll notify you at 10 minutes left.
          </p>
          <Button size="sm" variant="outline" className="mt-4" onClick={onCancel}>
            Cancel session
          </Button>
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
            Please move your EV now — grace ends {fmtTime(myToday.graceDeadline)} (
            {fmtCountdown(myToday.graceDeadline, now)} left). Miss it and you'll get one
            final reminder; the operator is alerted 10 minutes after that.
          </p>
          <Button size="lg" className="glow-lime mt-4 gap-2" onClick={onMoved}>
            <CheckCircle2 className="size-5" />
            I've moved my EV
          </Button>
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
      if (s.adminOpen === false && s.status !== "maintenance") {
        g.unavailable = true;
      }
      if (s.status === "available" && s.adminOpen !== false) g.free += 1;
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
          const free = st.guns.filter((g) => g.status !== "maintenance" && g.waiters === 0).length;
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
                    free > 0
                      ? "border-primary/50 text-primary"
                      : "text-muted-foreground"
                  }
                >
                  {free > 0 ? `${free}/${st.guns.length} free` : "busy"}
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
