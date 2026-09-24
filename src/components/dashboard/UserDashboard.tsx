import { useMemo, useState } from "react";
import { useConvex, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import {
  BatteryCharging,
  BellRing,
  CalendarClock,
  Car,
  CheckCircle2,
  Clock,
  ListOrdered,
  LogIn,
  MapPin,
  Phone,
  Save,
  User,
  Zap,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { enablePushNotifications } from "@/lib/push";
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
  stationName: string | null;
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
          <ProfileForm
            initial={{ name: profile.name, phone: profile.phone, vehicleReg: profile.vehicleReg }}
          />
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
  const slots = useQuery(api.appBookings.slots, { date: dateKey });
  const myToday = useQuery(api.appBookings.myToday) as MyToday | undefined;
  const summary = useQuery(api.appBookings.daySummary) as DaySummary | undefined;
  const queue = useQuery(api.appBookings.queue, { date: dateKey }) as QueueRow[] | undefined;
  const mySubs = useQuery(api.notifications.mySubscriptions);

  const bookSlot = useMutation(api.appBookings.bookSlot);
  const joinQueue = useMutation(api.appBookings.joinQueue);
  const cancelMine = useMutation(api.appBookings.cancelMine);
  const startCharging = useMutation(api.appBookings.startCharging);
  const confirmMoved = useMutation(api.appBookings.confirmMoved);

  const [pendingSlot, setPendingSlot] = useState<number | null>(null);

  const next7Days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => dateKeyOffset(i)),
    [],
  );

  const myQueuePos =
    queue?.find((q) => q.bookingId === myToday?._id)?.position ?? myToday?.queuePosition ?? null;

  const handleBook = async (slotStart: number) => {
    setPendingSlot(slotStart);
    try {
      const r = await bookSlot({ date: dateKey, slotStart });
      if (r.isQueued) {
        toast.success(`Window full — you're #${r.queuePosition} in the queue.`);
      } else {
        toast.success("Slot booked! We'll tell you when to plug in.");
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
      toast.success("Thanks! The bay is free for the next driver.");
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

      {/* My session card */}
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
                You have no booking today. Pick a slot below — every driver gets{" "}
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
          {slots === undefined ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {Array.from({ length: 12 }).map((_, i) => (
                <Skeleton key={i} className="h-16" />
              ))}
            </div>
          ) : slots.length === 0 ? (
            <p className="text-sm text-muted-foreground">No slots this day.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {slots.map((s: Slot) => {
                const disabled =
                  s.status !== "available" || pendingSlot !== null || (myToday !== null && dayOffset === 0);
                const free = s.capacity - s.booked;
                return (
                  <button
                    key={s.startTs}
                    disabled={disabled}
                    onClick={() => handleBook(s.startTs)}
                    className={`rounded-lg border p-3 text-left transition-all ${
                      s.status === "available"
                        ? "border-primary/40 bg-primary/5 hover:border-primary hover:bg-primary/15"
                        : "border-border/60 bg-muted/30 opacity-60"
                    } ${pendingSlot === s.startTs ? "animate-pulse" : ""}`}
                  >
                    <p className="text-sm font-semibold">{s.label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {s.status === "past"
                        ? "Past"
                        : s.status === "maintenance"
                          ? "Maintenance"
                          : free > 0
                            ? `${free} bay${free > 1 ? "s" : ""} free`
                            : "Full"}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
          {myToday !== null && dayOffset === 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              You already have a booking today — cancel it above to rebook.
            </p>
          )}
          {slots !== undefined &&
            slots.length > 0 &&
            slots.every(
              (s: { status: string }) =>
                s.status === "full" || s.status === "past" || s.status === "maintenance",
            ) &&
            (slots.some((s: { status: string }) => s.status === "full") ||
              dayOffset > 0) &&
            dayOffset === 0 && (
            <Button
              className="glow-lime-sm mt-4 gap-2"
              onClick={handleJoinQueue}
              disabled={myToday !== null}
            >
              <ListOrdered className="size-4" />
              All full — join the queue
            </Button>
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
        <CardContent>
          {queue === undefined ? (
            <Skeleton className="h-10 w-full" />
          ) : queue.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody waiting right now.</p>
          ) : (
            <ol className="space-y-1.5">
              {queue.map((q) => (
                <li
                  key={q.bookingId}
                  className={`flex items-center gap-3 rounded-md border px-3 py-2 text-sm ${
                    q.bookingId === myToday?._id
                      ? "border-primary/50 bg-primary/10"
                      : "border-border/50 bg-background/40"
                  }`}
                >
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                    {q.position}
                  </span>
                  <span className="truncate font-medium">
                    {q.bookingId === myToday?._id ? "You" : q.name}
                  </span>
                </li>
                ))}
            </ol>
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
          <div className="flex items-center gap-2">
            <Badge className="border-primary/40 bg-primary/10 text-primary">In queue</Badge>
            <span className="text-sm text-muted-foreground">for {myToday.bookingDate}</span>
          </div>
          <p className="mt-3 text-3xl font-bold text-primary">#{myQueuePos ?? "?"}</p>
          <p className="text-sm text-muted-foreground">
            We'll notify you in-app and by email the moment it's your turn.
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
              </span>
            )}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Your bay is ready. Plug in your EV, then confirm below to start your{" "}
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
              </span>
            )}
          </div>
          <p className="mt-3 text-3xl font-bold">
            {fmtCountdown(myToday.slotEndTime, now)}
            <span className="ml-2 text-sm font-normal text-muted-foreground">remaining</span>
          </p>
          <p className="text-sm text-muted-foreground">
            Ends {fmtTime(myToday.slotEndTime)} · we'll warn you at 10 minutes left.
          </p>
          <Button size="sm" variant="outline" className="mt-4" onClick={onCancel}>
            Cancel session
          </Button>
        </>
      )}

      {myToday.status === "completed" && myToday.graceDeadline && (
        <>
          <div className="flex items-center gap-2">
            <Badge className="border-emerald-500/40 bg-emerald-500/10 text-emerald-400">
              Fully charged
            </Badge>
            {myToday.stationName && (
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                <MapPin className="size-3.5" />
                {myToday.stationName}
              </span>
            )}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Please move your EV now — grace ends {fmtTime(myToday.graceDeadline)} (
            {fmtCountdown(myToday.graceDeadline, now)} left). After that the operator is
            alerted.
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
                    <span className="text-muted-foreground">· {b.stationName}</span>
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
  const [name, setName] = useState(initial.name);
  const [phone, setPhone] = useState(initial.phone);
  const [vehicleReg, setVehicleReg] = useState(initial.vehicleReg);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveProfile({ name, phone, vehicleReg });
      toast.success(
        required ? "Profile saved — welcome to Voltline!" : "Profile updated.",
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
