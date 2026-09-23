import { useMemo, useState } from "react";
import { useConvex, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import {
  BatteryCharging,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock,
  ListOrdered,
  MapPin,
  Zap,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { enablePushNotifications } from "@/lib/push";
import {
  dateKeyOffset,
  fmtCountdown,
  fmtDateKey,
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
  isQueued: boolean;
  queuePosition: number | null;
  slotStartTime: number | null;
  slotEndTime: number | null;
  chargingStartedAt: number | null;
  completedAt: number | null;
  graceDeadline: number | null;
  stationName: string | null;
} | null;

const statusTone: Record<string, string> = {
  confirmed: "border-primary/40 bg-primary/10 text-primary",
  charging: "border-primary/60 bg-primary/20 text-primary",
  completed: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  cancelled: "border-destructive/40 bg-destructive/10 text-destructive",
};

export function UserDashboard() {
  const client = useConvex();
  const [dayOffset, setDayOffset] = useState(0);
  const dateKey = dateKeyOffset(dayOffset);
  const now = useNow(15_000);

  const settings = useQuery(api.settings.getPublic);
  const slots = useQuery(api.appBookings.slots, { date: dateKey });
  const myToday = useQuery(api.appBookings.myToday) as MyToday | undefined;
  const queue = useQuery(api.appBookings.queue, { date: dateKey });
  const history = useQuery(api.appBookings.myBookings, { limit: 20 });

  const createBooking = useMutation(api.bookings.create);
  const joinQueue = useMutation(api.appBookings.joinQueue);
  const cancelMine = useMutation(api.appBookings.cancelMine);
  const confirmMoved = useMutation(api.appBookings.confirmMoved);

  const [pendingSlot, setPendingSlot] = useState<number | null>(null);
  const [pushState, setPushState] = useState<"idle" | "on" | "off">("idle");

  const next7Days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => dateKeyOffset(i)),
    [],
  );

  const handleBook = async (slotStart: number) => {
    setPendingSlot(slotStart);
    try {
      const r = await createBooking({ date: dateKey, slotStart });
      if (r.isQueued) {
        toast.success(`All bays busy for that window — you're #${r.queuePosition} in the queue.`);
      } else {
        toast.success("Booking confirmed! See you at the station.");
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

  const handleConfirmMoved = async () => {
    try {
      await confirmMoved({});
      toast.success("Thanks! The bay is now free for the next driver.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't confirm.");
    }
  };

  const handleEnablePush = async () => {
    const result = await enablePushNotifications(client);
    if (result.ok) {
      setPushState("on");
      toast.success("Push notifications enabled.");
    } else {
      setPushState("off");
      toast.error(result.reason);
    }
  };

  return (
    <div className="space-y-6">
      {/* Today status */}
      <Card className="border-primary/25 bg-gradient-to-br from-card to-card/40">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <BatteryCharging className="size-5 text-primary" />
                Today at the station
              </CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                {settings
                  ? `Open ${settings.openingTime}–${settings.closingTime} UTC · ${settings.slotDurationMinutes}-minute slots`
                  : "Loading hours…"}
              </p>
            </div>
            <Button
              variant={pushState === "on" ? "outline" : "secondary"}
              size="sm"
              className="gap-2"
              onClick={handleEnablePush}
              disabled={pushState === "on"}
            >
              <BellRing className="size-4" />
              {pushState === "on" ? "Notifications on" : "Enable notifications"}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {myToday === undefined ? (
            <Skeleton className="h-20 w-full" />
          ) : myToday === null ? (
            <div className="flex items-center gap-3 rounded-lg border border-dashed border-border p-4">
              <CalendarClock className="size-5 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                No booking today yet — pick a slot below or join the queue.
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-border/70 bg-background/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge className={statusTone[myToday.status] ?? ""}>
                      {myToday.status === "charging"
                        ? "Charging now"
                        : myToday.isQueued
                          ? `In queue · #${myToday.queuePosition}`
                          : myToday.status}
                    </Badge>
                    {myToday.stationName && (
                      <span className="flex items-center gap-1 text-sm text-muted-foreground">
                        <MapPin className="size-3.5" />
                        {myToday.stationName}
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {myToday.status === "completed" && myToday.graceDeadline
                      ? `Please move your vehicle — grace ends ${fmtTime(myToday.graceDeadline)}`
                      : myToday.slotStartTime !== null
                        ? `${fmtTime(myToday.slotStartTime)} → ${fmtTime(myToday.slotEndTime)}`
                        : "Waiting for a free bay…"}
                  </p>
                </div>
                <div className="flex gap-2">
                  {myToday.status === "completed" && myToday.graceDeadline && (
                    <Button size="sm" className="gap-2" onClick={handleConfirmMoved}>
                      <CheckCircle2 className="size-4" />
                      I've moved my EV
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={handleCancel}>
                    Cancel booking
                  </Button>
                </div>
              </div>
              {myToday.status === "charging" && myToday.slotEndTime && (
                <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                  <Clock className="size-4 text-primary" />
                  Session ends {fmtTime(myToday.slotEndTime)} (
                  {fmtCountdown(myToday.slotEndTime, now)} left)
                </div>
              )}
            </div>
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
          <CardTitle className="text-base">
            Slots for {fmtDateKey(dateKey)}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {slots === undefined ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {Array.from({ length: 12 }).map((_, i) => (
                <Skeleton key={i} className="h-16" />
              ))}
            </div>
          ) : slots.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No slots this day (check opening hours).
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {slots.map((s: Slot) => {
                const disabled =
                  s.status !== "available" || pendingSlot !== null || (myToday !== null && dayOffset === 0);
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
                          : `${s.capacity - s.booked} of ${s.capacity} free`}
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
        </CardContent>
      </Card>

      {/* Queue snapshot */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ListOrdered className="size-4 text-primary" />
            Queue · {fmtDateKey(dateKey)}
          </CardTitle>
          <Button
            size="sm"
            variant="secondary"
            className="gap-2"
            onClick={handleJoinQueue}
            disabled={myToday !== null && dayOffset === 0}
          >
            <Zap className="size-4" />
            Join queue
          </Button>
        </CardHeader>
        <CardContent>
          {queue === undefined ? (
            <Skeleton className="h-10 w-full" />
          ) : queue.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody waiting — grab a slot!</p>
          ) : (
            <ol className="space-y-1.5">
              {queue.map((q) => (
                <li
                  key={q.bookingId}
                  className="flex items-center gap-3 rounded-md border border-border/50 bg-background/40 px-3 py-2 text-sm"
                >
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                    {q.position}
                  </span>
                  <span className="truncate font-medium">{q.name}</span>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      {/* History */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Your bookings</CardTitle>
        </CardHeader>
        <CardContent>
          {history === undefined ? (
            <Skeleton className="h-16 w-full" />
          ) : history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No bookings yet.</p>
          ) : (
            <div className="space-y-2">
              {history.map((b) => (
                <div
                  key={b._id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/50 bg-background/40 px-3 py-2 text-sm"
                >
                  <div className="flex items-center gap-3">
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
    </div>
  );
}
