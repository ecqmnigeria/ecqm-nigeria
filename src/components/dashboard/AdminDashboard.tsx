import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import {
  Activity,
  BarChart3,
  BellRing,
  CalendarClock,
  Check,
  Cog,
  Forward,
  KeyRound,
  Mail,
  Play,
  ReceiptText,
  Search,
  Trash2,
  Undo2,
  Users,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import { NOTIFICATION_TYPES } from "@/convex/schema";
import {
  PERMISSIONS,
  ROLE_LABELS,
  ROLE_ORDER,
  roleOf,
} from "@/convex/rbac";
import { useAuth } from "@/hooks/use-auth";
import { brandedSubject, brandedTemplate } from "@/convex/brandedTemplates";
import { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { dateKeyOffset, fmtCountdown, fmtDateKey, fmtTime, useNow } from "./useDayKey";
import { InstallBanner } from "@/components/pwa/InstallBanner";
import { QRCodeCanvas } from "qrcode.react";

type StationView = {
  _id: string;
  name: string;
  gun: string | null;
  location: string | null;
  status: string;
  /** Daily open/close marking by the operator — gates user bookings. */
  adminOpen: boolean;
  booking: {
    _id: string;
    userName: string;
    status: string;
    awaitingStart: boolean;
    slotStartTime: number | null;
    slotEndTime: number | null;
    chargingStartedAt: number | null;
    graceDeadline: number | null;
    overdue: boolean;
    overtimeMinutes: number | null;
    overtimeCoins: number | null;
    moveCode: string | null;
    moveCodeRequestedAt: number | null;
  } | null;
};

type DayBooking = {
  _id: string;
  userName: string;
  userEmail: string | null;
  status: string;
  isQueued: boolean;
  queuePosition: number | null;
  slotStartTime: number | null;
  slotEndTime: number | null;
  stationName: string | null;
  stationLocation?: string | null;
  graceDeadline?: number | null;
  releasedAt?: number | null;
  overdue?: boolean;
  requestedMinutes?: number | null;
  overtimeMinutes?: number | null;
  overtimeCoins?: number | null;
  moveCode?: string | null;
  moveCodeRequestedAt?: number | null;
};

type Analytics = {
  windowDays: number;
  totalBookings: number;
  completedSessions: number;
  cancelled: number;
  avgChargingMinutes: number;
  utilizationPct: number;
  peakHourUtc: number | null;
  usersPerDay: { date: string; users: number }[];
  hourHistogram: number[];
};

/** Type the template editor opens on. */
const DEFAULT_TEMPLATE_TYPE = "booking_confirmed";

type Settings = {
  openingTime: string;
  closingTime: string;
  slotDurationMinutes: number;
  maxQueueSize: number;
  maxBookingDurationMinutes: number;
  emailNotifications: boolean;
  pushNotifications: boolean;
  // Pay-as-you-go pricing for the driver wallet.
  currency: string;
  coinPrice: number;
  coinsPerKwh: number;
  chargerPowerKw: number;
  overtimeCoinsPerMinute: number;
};

type AppUserRow = {
  _id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  vehicleReg: string | null;
  role: string;
  isAnonymous: boolean;
  totalBookings: number;
};

type TrashedUserRow = {
  _id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  vehicleReg: string | null;
  role: string;
  isAnonymous: boolean;
  deletedAt: number;
  purgeAt: number;
  daysLeft: number;
};

type DeliveryDetail = {
  channel: string;
  status: string;
  error?: string;
  // Email channel: recorded by notify.sendEmail so admins can see WHO got the
  // message, WHICH provider carried it (sendbyte / brevo / vly-gateway) and
  // the provider message id when delivery needs tracing.
  to?: string;
  messageId?: string;
  via?: string;
};
type NotificationLogRow = {
  _id: string;
  notificationType: string;
  status: string;
  payload: unknown;
  createdAt: number;
};

export function AdminDashboard({
  tab: controlledTab,
  onTabChange,
  permissions,
}: {
  tab?: string;
  onTabChange?: (id: string) => void;
  /** Permissions from rbac.ts. Omitted = full admin access. */
  permissions?: string[];
} = {}) {
  const [internalTab, setInternalTab] = useState("live");
  const tab = controlledTab ?? internalTab;
  const setTab = onTabChange ?? setInternalTab;
  const now = useNow(15_000);

  const overview = useQuery(api.adminBookings.overview);
  const settings = useQuery(api.settings.get) as Settings | undefined;
  // Full gun list (name/gun/location/status) for the walk-in QR panel.
  const stationList = useQuery(api.walkIns.stations);

  // Mirror the server's permission checks so a role never sees a tab it would
  // be refused on. `permissions` is undefined only for full-admin callers.
  const allow = (permission: string) =>
    permissions === undefined || permissions.includes(permission);
  const canLive = allow(PERMISSIONS.BOOKINGS_MANAGE);
  const canAnalytics = allow(PERMISSIONS.REPORTS_VIEW);
  const canPayments = allow(PERMISSIONS.PAYMENTS_MANAGE);
  const canUsers = allow(PERMISSIONS.USERS_MANAGE);
  const canSettings = allow(PERMISSIONS.SETTINGS_MANAGE);

  return (
    <div className="space-y-6">
      {/* PWA install awareness (hidden when already installed) */}
      <InstallBanner compact />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="hidden sm:inline-flex">
          {canLive && (
            <TabsTrigger value="live" className="gap-1.5">
              <Activity className="size-4" /> Live ops
            </TabsTrigger>
          )}
          {canAnalytics && (
            <TabsTrigger value="analytics" className="gap-1.5">
              <BarChart3 className="size-4" /> Analytics
            </TabsTrigger>
          )}
          {canPayments && (
            <TabsTrigger value="payments" className="gap-1.5">
              <ReceiptText className="size-4" /> Payments
            </TabsTrigger>
          )}
          {canUsers && (
            <TabsTrigger value="users" className="gap-1.5">
              <Users className="size-4" /> Users
            </TabsTrigger>
          )}
          {canSettings && (
            <TabsTrigger value="settings" className="gap-1.5">
              <Cog className="size-4" /> Settings
            </TabsTrigger>
          )}
        </TabsList>

        {canLive && (
          <TabsContent value="live" className="mt-4 space-y-6">
            <LiveOps overview={overview} now={now} />
          </TabsContent>
        )}
        {canAnalytics && (
          <TabsContent value="analytics" className="mt-4">
            <AnalyticsPanel />
          </TabsContent>
        )}
        {canUsers && (
          <TabsContent value="users" className="mt-4">
            <UsersPanel />
          </TabsContent>
        )}
        {canPayments && (
          <TabsContent value="payments" className="mt-4">
            <PaymentsPanel />
          </TabsContent>
        )}

        {canSettings && (
          <TabsContent value="settings" className="mt-4">
            <div className="space-y-4">
              <AdminNotificationPrefs />            {settings && overview && (
                <SettingsPanel
                  initial={settings}
                  currentBays={overview.stations.length}
                  stationList={stationList}
                />
              )}
              <WalletAdminCard />
              <NotificationTemplatePanel />
              <PushDeliveryPanel />
            </div>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

function LiveOps({
  overview,
  now,
}: {
  overview:
    | {
        stations: StationView[];
        queueLength: number;
        activeCount: number;
        completedToday: number;
        cancelledToday: number;
        escalations: number;
      }
    | undefined;
  now: number;
}) {
  const dayBookings = useQuery(api.adminBookings.dayBookings, {});
  const queueDetail = useQuery(api.adminBookings.queueDetail, {});
  // Live slot-capacity monitor: how many bookable slot places are used and
  // left for today, computed from the same grid drivers see.
  const capacity = useQuery(api.appBookings.daySummary);
  const setAvailability = useMutation(api.walkIns.setAvailability);
  const setAllAvailability = useMutation(api.walkIns.setAllAvailability);
  const advanceQueue = useMutation(api.bookings.advanceQueue);
  const markCharged = useMutation(api.adminBookings.adminMarkCharged);
  const forceStart = useMutation(api.adminBookings.adminForceStart);
  const prioritize = useMutation(api.adminBookings.adminPrioritize);
  const adminCancel = useMutation(api.adminBookings.adminCancel);
  const clearBay = useMutation(api.adminBookings.adminClearBay);
  const issueMoveCode = useMutation(api.adminBookings.adminIssueMoveCode);

  const run = (fn: () => Promise<unknown>, okMsg: string) =>
    fn()
      .then(() => toast.success(okMsg))
      .catch((e: unknown) =>
        toast.error(e instanceof Error ? e.message : "Action failed."),
      );

  const issueCode = (bookingId: string) =>
    issueMoveCode({ bookingId: bookingId as Id<"bookings"> })
      .then((r) =>
        toast.success(`Move code ${r.code} — read it to the driver at the desk.`),
      )
      .catch((e: unknown) =>
        toast.error(e instanceof Error ? e.message : "Couldn't generate a code."),
      );

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-4">
        {overview === undefined ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)
        ) : (
          <>
            <StatCard label="Active sessions" value={String(overview.activeCount)} />
            <StatCard label="In queue" value={String(overview.queueLength)} />
            <StatCard label="Completed today" value={String(overview.completedToday)} />
            <StatCard
              label="Overstay escalations"
              value={String(overview.escalations ?? 0)}
              tone={overview.escalations > 0 ? "text-destructive" : undefined}
            />
          </>
        )}
      </div>

      {/* Slot capacity monitor */}
      <SlotsMonitor
        capacity={capacity
          ? {
              used: capacity.slotsTotal - capacity.slotsRemaining,
              left: capacity.slotsRemaining,
              total: capacity.slotsTotal,
              fullWindows: capacity.fullWindows,
              waiting: capacity.queueLength,
            }
          : undefined}
      />

      {/* Bays */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
          <CardTitle className="text-base">Charging guns</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                run(
                  () => setAllAvailability({ open: true }),
                  "All guns marked available — open for bookings.",
                )
              }
            >
              Mark all available
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-amber-500"
              onClick={() =>
                run(
                  () => setAllAvailability({ open: false }),
                  "All guns marked unavailable — nothing is bookable until reopened.",
                )
              }
            >
              Mark all unavailable
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-sm text-muted-foreground">
            Before start of business each day, physically confirm the guns and
            mark the working ones <span className="font-medium text-foreground">Available</span> —
            only guns marked Available can be booked by users. At close of
            business the system automatically marks every gun
            <span className="font-medium text-foreground"> Unavailable</span> again until you
            reopen them the next day. Guns with a live session still finish
            their lifecycle normally.
          </p>
          {overview === undefined ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {overview.stations.map((s) => (
                <div
                  key={s._id}
                  className={`rounded-lg border p-4 ${
                    s.status === "occupied"
                      ? "border-primary/40 bg-primary/5"
                      : s.status === "maintenance"
                        ? "border-destructive/30 bg-destructive/5"
                        : "border-border/60 bg-background/40"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-semibold">{s.name}</p>
                      {s.location && (
                        <p className="text-xs text-muted-foreground">{s.location}</p>
                      )}
                    </div>
                    <Badge
                      variant="outline"
                      className={
                        s.status === "occupied"
                          ? "border-primary/50 text-primary"
                          : s.status === "maintenance"
                            ? "border-destructive/40 text-destructive"
                            : !s.adminOpen
                              ? "border-amber-500/50 text-amber-500"
                              : "text-muted-foreground"
                      }
                    >
                      {s.status}
                    </Badge>
                  </div>
                  {s.status !== "maintenance" && (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-border/50 bg-background/60 px-2.5 py-1.5">
                      <span className="text-xs text-muted-foreground">
                        Open for bookings
                      </span>
                      <div className="flex items-center gap-2">
                        <Badge
                          variant="outline"
                          className={
                            s.adminOpen
                              ? "border-primary/50 text-primary"
                              : "border-amber-500/50 text-amber-500"
                          }
                        >
                          {s.adminOpen ? "Available" : "Unavailable"}
                        </Badge>
                        <Switch
                          checked={s.adminOpen}
                          onCheckedChange={(v) =>
                            run(
                              () =>
                                setAvailability({
                                  stationId: s._id as Id<"chargingStations">,
                                  open: v,
                                }),
                              v
                                ? `${s.name} marked available.`
                                : `${s.name} marked unavailable — users can no longer book it.`,
                            )
                          }
                        />
                      </div>
                    </div>
                  )}
                  {s.booking ? (
                    <div className="mt-2 text-sm">
                      <p className="font-medium">{s.booking.userName}</p>
                      <p className="text-xs text-muted-foreground">
                        {s.booking.awaitingStart
                          ? "Waiting for driver to plug in & confirm…"
                          : s.booking.status === "charging"
                            ? `Plugged in ${fmtTime(s.booking.chargingStartedAt)}`
                            : s.booking.graceDeadline
                              ? "Fully charged — awaiting move…"
                              : `Slot ${fmtTime(s.booking.slotStartTime)} → ${fmtTime(s.booking.slotEndTime)}`}
                      </p>
                      {s.booking.graceDeadline && (
                        <p
                          className={`mt-1 text-xs font-medium ${
                            s.booking.overdue ? "text-destructive" : "text-amber-400"
                          }`}
                        >
                          {s.booking.overdue ? "Overdue — " : ""}
                          Move deadline {fmtTime(s.booking.graceDeadline)} (
                          {fmtCountdown(s.booking.graceDeadline, now)})
                        </p>
                      )}
                      {s.booking.status === "completed" &&
                        (s.booking.moveCode ||
                          s.booking.moveCodeRequestedAt ||
                          s.booking.overdue) && (
                        <div className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-2.5 py-2">
                          {s.booking.moveCode ? (
                            <>
                              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                                Move code
                              </p>
                              <p className="font-mono text-lg font-bold tracking-[0.3em] text-amber-400">
                                {s.booking.moveCode}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                Read this to the driver at the desk. Overtime stops the
                                moment they enter it.
                              </p>
                            </>
                          ) : (
                            <>
                              <p className="text-[11px] text-muted-foreground">
                                {s.booking.moveCodeRequestedAt
                                  ? "Driver is requesting a move code."
                                  : "Overtime is billing until the EV is cleared."}
                              </p>
                              <Button
                                size="sm"
                                variant="outline"
                                className="mt-1.5 h-7 gap-1.5 px-2 text-xs"
                                onClick={() => issueCode(s.booking!._id)}
                              >
                                <KeyRound className="size-3" />
                                Generate move code
                              </Button>
                            </>
                          )}
                          {(s.booking.overtimeMinutes ?? 0) > 0 && (
                            <p className="mt-1 text-[11px] text-destructive">
                              Overtime {s.booking.overtimeMinutes} min ·{" "}
                              {s.booking.overtimeCoins ?? 0} coins
                            </p>
                          )}
                        </div>
                      )}
                      {s.booking.status === "charging" && (
                        <Button
                          size="sm"
                          className="mt-3 gap-1.5"
                          onClick={() =>
                            run(
                              () => markCharged({ stationId: s._id as Id<"chargingStations"> }),
                              `${s.name} marked fully charged — the driver's move window has started.`,
                            )
                          }
                        >
                          <Zap className="size-3.5" />
                          Mark fully charged
                        </Button>
                      )}
                      {s.booking.status === "completed" && s.booking.graceDeadline && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-3 gap-1.5"
                          onClick={() =>
                            run(
                              () => clearBay({ bookingId: s.booking!._id as Id<"bookings"> }),
                              `EV marked as moved — next driver notified.`,
                            )
                          }
                        >
                          <Undo2 className="size-3.5" />
                          Mark EV moved
                        </Button>
                      )}
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-muted-foreground">Ready for the next EV.</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Queue */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-base">Queue (FIFO)</CardTitle>
            <Button
              size="sm"
              variant="secondary"
              className="gap-1.5"
              onClick={() =>
                run(() => advanceQueue({}), "Queue advanced.")
              }
            >
              <Forward className="size-4" />
              Advance queue
            </Button>
          </CardHeader>
          <CardContent>
            {queueDetail === undefined ? (
              <Skeleton className="h-16 w-full" />
            ) : queueDetail.length === 0 ? (
              <p className="text-sm text-muted-foreground">Queue is empty.</p>
            ) : (
              <ol className="space-y-1.5">
                {queueDetail.map(
                  (q: {
                    position: number;
                    bookingId: string;
                    name: string;
                    email: string | null;
                    gun: string | null;
                  }) => (
                  <li
                    key={q.bookingId}
                    className="flex items-center justify-between gap-2 rounded-md border border-border/50 bg-background/40 px-3 py-2 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
                        {q.position}
                      </span>
                      <span className="min-w-0 truncate font-medium">{q.name}</span>
                      {q.gun && (
                        <Badge
                          variant="outline"
                          className="shrink-0 border-amber-500/40 text-[10px] text-amber-500"
                        >
                          {q.gun}
                        </Badge>
                      )}
                      <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                        {q.email ?? ""}
                      </span>
                    </div>
                    {q.position !== 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 gap-1 px-2 text-xs"
                        onClick={() =>
                          run(
                            () =>
                              prioritize({ bookingId: q.bookingId as Id<"bookings"> }),
                            "Moved to front.",
                          )
                        }
                      >
                        Prioritize
                      </Button>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>

        {/* Bookings today */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Bookings</CardTitle>
          </CardHeader>
          <CardContent>
            {dayBookings === undefined ? (
              <Skeleton className="h-16 w-full" />
            ) : dayBookings.length === 0 ? (
              <p className="text-sm text-muted-foreground">No bookings today yet.</p>
            ) : (
              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {dayBookings.map((b: DayBooking) => (
                  <div
                    key={b._id}
                    className="rounded-md border border-border/50 bg-background/40 px-3 py-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Badge
                          variant="outline"
                          className={`shrink-0 ${
                            b.status === "charging"
                              ? "border-primary/50 text-primary"
                              : b.status === "cancelled"
                                ? "border-destructive/40 text-destructive"
                                : b.status === "completed"
                                  ? "border-emerald-500/40 text-emerald-400"
                                  : ""
                          }`}
                        >
                          {b.status.replace(/_/g, " ")}
                        </Badge>
                        <span className="truncate font-medium">{b.userName}</span>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {b.isQueued
                          ? `queue #${b.queuePosition}`
                          : `${fmtTime(b.slotStartTime)} → ${fmtTime(b.slotEndTime)}`}
                        {b.stationName ? ` · ${b.stationName}` : ""}
                        {b.stationLocation ? ` · ${b.stationLocation}` : ""}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {b.status === "completed" && (
                        b.releasedAt ? (
                          <Badge
                            variant="outline"
                            className="border-emerald-500/40 text-emerald-400"
                          >
                            EV moved
                          </Badge>
                        ) : (
                          <>
                            <Badge
                              variant="outline"
                              className="border-amber-500/40 text-amber-400"
                            >
                              Awaiting move
                            </Badge>
                            {b.moveCode ? (
                              <Badge
                                variant="outline"
                                className="border-amber-500/50 font-mono tracking-widest text-amber-400"
                              >
                                Code {b.moveCode}
                              </Badge>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 gap-1 px-2 text-xs"
                                onClick={() => issueCode(b._id)}
                              >
                                <KeyRound className="size-3" />
                                Issue code
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 gap-1 px-2 text-xs"
                              onClick={() =>
                                run(
                                  () =>
                                    clearBay({ bookingId: b._id as Id<"bookings"> }),
                                  "EV marked as moved — next driver notified.",
                                )
                              }
                            >
                              <Undo2 className="size-3" />
                              Mark EV moved
                            </Button>
                          </>
                        )
                      )}
                      {b.status === "confirmed" && !b.isQueued && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 gap-1 px-2 text-xs"
                          onClick={() =>
                            run(
                              () => forceStart({ bookingId: b._id as Id<"bookings"> }),
                              "Session started.",
                            )
                          }
                        >
                          <Play className="size-3" />
                          Start now
                        </Button>
                      )}
                      {["pending", "confirmed", "charging"].includes(b.status) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive"
                          onClick={() =>
                            run(
                              () => adminCancel({ bookingId: b._id as Id<"bookings"> }),
                              "Booking cancelled.",
                            )
                          }
                        >
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function AnalyticsPanel() {
  const [range, setRange] = useState<number | "today" | "24h">(7);
  const data = useQuery(api.adminAnalytics.analytics, {
    days: range === "today" ? 7 : range === "24h" ? 1 : range,
    todayOnly: range === "today",
  }) as Analytics | undefined;

  const maxHour = data ? Math.max(...data.hourHistogram, 1) : 1;

  const ranges: { key: typeof range; label: string }[] = [
    { key: "today", label: "Today" },
    { key: "24h", label: "Last 24 hours" },
    { key: 7, label: "Last 7 days" },
    { key: 14, label: "Last 14 days" },
    { key: 30, label: "Last 30 days" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {ranges.map((r) => (
          <Button
            key={String(r.key)}
            size="sm"
            variant={range === r.key ? "default" : "outline"}
            onClick={() => setRange(r.key)}
          >
            {r.label}
          </Button>
        ))}
      </div>

      {data === undefined ? (
        <div className="grid gap-4 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <StatCard
              label="Avg. charging time"
              value={`${data.avgChargingMinutes} min`}
            />
            <StatCard label="Gun utilization" value={`${data.utilizationPct}%`} />
            <StatCard
              label="Peak hour (UTC)"
              value={
                data.peakHourUtc !== null
                  ? `${String(data.peakHourUtc).padStart(2, "0")}:00`
                  : "—"
              }
            />
            <StatCard label="Sessions completed" value={String(data.completedSessions)} />
          </div>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Drivers served per day</CardTitle>
            </CardHeader>
            <CardContent>
              {data.usersPerDay.length === 0 ? (
                <p className="text-sm text-muted-foreground">No completed sessions yet.</p>
              ) : (
                <div className="flex h-32 items-end gap-1.5">
                  {data.usersPerDay.map((d) => {
                    const maxUsers = Math.max(
                      ...data.usersPerDay.map((x) => x.users),
                      1,
                    );
                    return (
                      <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
                        <div
                          className="w-full rounded-t bg-primary/70"
                          style={{ height: `${(d.users / maxUsers) * 100}%` }}
                          title={`${d.date}: ${d.users}`}
                        />
                        <span className="text-[10px] text-muted-foreground">
                          {d.date.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Sessions by hour (UTC)</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex h-24 items-end gap-1">
                {data.hourHistogram.map((count, hour) => (
                  <div key={hour} className="flex flex-1 flex-col items-center gap-1">
                    <div
                      className={`w-full rounded-t ${count > 0 ? "bg-primary/70" : "bg-muted"}`}
                      style={{ height: `${Math.max((count / maxHour) * 100, 4)}%` }}
                      title={`${hour}:00 — ${count}`}
                    />
                    {hour % 3 === 0 && (
                      <span className="text-[10px] text-muted-foreground">{hour}</span>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

/** Transfer payments: driver claims + receipt, decided by the operator. */
function PaymentsPanel() {
  const [date, setDate] = useState(dateKeyOffset(0));
  const [status, setStatus] = useState<
    "pending" | "approved" | "rejected" | "all"
  >("pending");
  const [note, setNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const data = useQuery(api.payments.adminPaymentProofs, { date, status });
  const review = useMutation(api.payments.adminReviewTransferProof);

  const fmtAmount = (amount: number, currency: string) => {
    try {
      return new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency,
        maximumFractionDigits: 0,
      }).format(amount);
    } catch {
      return `${currency} ${amount.toLocaleString()}`;
    }
  };

  const decide = async (proofId: string, approve: boolean) => {
    setBusyId(proofId);
    try {
      const r = await review({
        proofId: proofId as Id<"paymentProofs">,
        approve,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(
        approve
          ? `Transfer approved — ${r.coins ?? ""} coins credited${r.debtCoins ? `, ${r.debtCoins} still owed` : ""}.`
          : "Transfer rejected — the driver has been notified.",
      );
      setNote("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't review that payment.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card className="max-w-4xl">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ReceiptText className="size-4 text-primary" /> Transfer payments
            </CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Every driver who transferred money and uploaded a receipt. Approving
              credits their wallet immediately (outstanding balance first) and notifies
              them; rejecting tells them why.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value || dateKeyOffset(0))}
              className="h-9 w-44"
              aria-label="Payment date"
            />
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["pending", "Needs review"],
              ["approved", "Approved"],
              ["rejected", "Rejected"],
              ["all", "All"],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              size="sm"
              variant={status === value ? "default" : "outline"}
              onClick={() => setStatus(value)}
            >
              {label}
            </Button>
          ))}
        </div>

        {data === undefined ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <MiniStat label="Waiting for review" value={String(data.pendingCount)} />
              <MiniStat label="Approved today" value={String(data.approvedCount)} />
              <MiniStat
                label="Approved value"
                value={fmtAmount(data.approvedAmount, data.currency)}
              />
            </div>

            <div>
              <label className="text-xs font-medium" htmlFor="payment-review-note">
                Note on the next decision (optional)
              </label>
              <Input
                id="payment-review-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Receipt matches our account statement"
                className="mt-1 h-9"
              />
            </div>

            {data.items.length === 0 ? (
              <p className="rounded-md border border-dashed border-border/60 px-3 py-4 text-sm text-muted-foreground">
                No transfer payments for {fmtDateKey(date)} under this filter.
              </p>
            ) : (
              <ul className="space-y-2">
                {data.items.map((p) => (
                  <li
                    key={p._id}
                    className="rounded-lg border border-border/60 bg-background/40 p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium">
                          {p.userName}{" "}
                          {p.vehicleReg ? (
                            <span className="text-xs text-muted-foreground">
                              · {p.vehicleReg}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {p.userEmail ?? "no email"}
                          {p.userPhone ? ` · ${p.userPhone}` : ""}
                        </p>
                        <p className="mt-1 text-sm">
                          {fmtAmount(p.amount, p.currency)} →{" "}
                          <span className="font-semibold">{p.coins} coins</span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Ref {p.reference} · submitted{" "}
                          {new Date(p.createdAt).toLocaleString("en-NG", {
                            day: "numeric",
                            month: "short",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </p>
                        {p.note && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Driver note: {p.note}
                          </p>
                        )}
                        {p.reviewNote && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Review note: {p.reviewNote}
                          </p>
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
                        {p.status === "pending" ? "needs review" : p.status}
                      </Badge>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {p.proofUrl ? (
                        <Button size="sm" variant="outline" asChild>
                          <a href={p.proofUrl} target="_blank" rel="noreferrer">
                            <ReceiptText className="mr-1 size-3.5" />
                            View receipt
                          </a>
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          No receipt attached
                        </span>
                      )}
                      {p.status === "pending" && (
                        <>
                          <Button
                            size="sm"
                            className="gap-1"
                            onClick={() => decide(p._id, true)}
                            disabled={busyId === p._id}
                          >
                            <Check className="size-3.5" />
                            Approve &amp; credit
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="gap-1 text-destructive hover:text-destructive"
                            onClick={() => decide(p._id, false)}
                            disabled={busyId === p._id}
                          >
                            <X className="size-3.5" />
                            Reject
                          </Button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Small labelled figure used in the payments summary strip. */
function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border/60 bg-background/40 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-bold">{value}</p>
    </div>
  );
}

function UsersPanel() {
  const users = useQuery(api.adminUsers.allUsers) as AppUserRow[] | undefined;
  const trashed = useQuery(api.adminUsers.trashedUsers) as TrashedUserRow[] | undefined;
  // Admin count comes from the list already on the page, not a second
  // endpoint: one less call to fail, and the picker still guards correctly if
  // a backend deploy lags behind the front end.
  const adminCount = (users ?? []).filter((u) => u.role === "admin").length;
  const { user: me } = useAuth();
  const setRole = useMutation(api.adminUsers.setRole);
  const [roleBusyId, setRoleBusyId] = useState<string | null>(null);
  const deleteUser = useMutation(api.adminUsers.deleteUser);
  const restoreUser = useMutation(api.adminUsers.restoreUser);
  const deleteForever = useMutation(api.adminUsers.deleteForever);
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AppUserRow | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<TrashedUserRow | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<TrashedUserRow | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [deleting, setDeleting] = useState(false);

  /**
   * One call promotes and demotes: the picker sets the role the account should
   * hold. The server refuses self-changes and the last admin's demotion, so the
   * toast shows its message when a guard fires.
   */
  const changeRole = async (row: AppUserRow, nextRole: string) => {
    if (nextRole === roleOf(row.role)) return;
    setRoleBusyId(row._id);
    try {
      await setRole({ userId: row._id as Id<"users">, role: nextRole as "admin" });
      toast.success(
        nextRole === "admin"
          ? "Promoted to admin."
          : nextRole === "operator"
            ? "Now an operator."
            : `Role changed to ${ROLE_LABELS[roleOf(nextRole)]}.`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed.");
    } finally {
      setRoleBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteUser({ userId: deleteTarget._id as Id<"users"> });
      toast.success("Moved to trash — restorable for 30 days.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const confirmRestore = async () => {
    if (!restoreTarget) return;
    setDeleting(true);
    try {
      await restoreUser({ userId: restoreTarget._id as Id<"users"> });
      toast.success("User restored.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Restore failed.");
    } finally {
      setDeleting(false);
      setRestoreTarget(null);
    }
  };

  const confirmPurge = async () => {
    if (!purgeTarget) return;
    setDeleting(true);
    try {
      await deleteForever({ userId: purgeTarget._id as Id<"users">, fromTrash: true });
      toast.success("User permanently deleted.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setDeleting(false);
      setPurgeTarget(null);
    }
  };

  if (users === undefined) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Registered users</CardTitle>
        </CardHeader>
        <CardContent>
          <Skeleton className="h-40 w-full" />
        </CardContent>
      </Card>
    );
  }

  const q = search.trim().toLowerCase();
  const filtered =
    q === ""
      ? users
      : users.filter((u) =>
          [u.name, u.email, u.phone, u.vehicleReg].some((v) =>
            (v ?? "").toLowerCase().includes(q),
          ),
        );

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">
          Registered users
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {filtered.length} of {users.length}
          </span>
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Admin: everything. Operator: guns, queue, walk-ins and payment proofs.
          Member: staff driver. Driver: books and charges. Pick a role to
          promote or demote. The last admin stays an admin.
        </p>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, phone or vehicle reg…"
            className="pl-9"
          />
        </div>
      </CardHeader>
      <CardContent>
        {filtered.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No users match “{search}”.
          </p>
        ) : (
          // Horizontal scroll keeps the Actions column (with the role picker)
          // reachable on narrow screens instead of clipping it off the card.
          <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="text-right">Bookings</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((u) => (
                <TableRow key={u._id}>
                  <TableCell>
                    <p className="font-medium">{u.name ?? u.email ?? "Anonymous"}</p>
                    <p className="text-xs text-muted-foreground">{u.email ?? "—"}</p>
                    {(u.phone || u.vehicleReg) && (
                      <p className="text-xs text-muted-foreground">
                        {[u.phone, u.vehicleReg].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={u.role === "admin" ? "default" : "outline"}>
                      {ROLE_LABELS[roleOf(u.role)]}
                    </Badge>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {u._id === me?._id
                        ? "You"
                        : u.role === "admin" && adminCount <= 1
                          ? "Only admin"
                          : ""}
                    </p>
                  </TableCell>
                  <TableCell className="text-right">{u.totalBookings}</TableCell>
                  <TableCell className="text-right">
                    <Select
                      value={roleOf(u.role)}
                      onValueChange={(next) => changeRole(u, next)}
                      disabled={
                        u._id === (me?._id as string | undefined) ||
                        u.isAnonymous ||
                        roleBusyId === u._id ||
                        (roleOf(u.role) === "admin" && adminCount <= 1)
                      }
                    >
                      <SelectTrigger
                        className="ml-auto h-7 w-[8.5rem] text-xs"
                        aria-label={`Role for ${u.name ?? u.email ?? "user"}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLE_ORDER.map((r) => (
                          <SelectItem key={r} value={r} className="text-xs">
                            {ROLE_LABELS[r]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {u.role !== "admin" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-1 h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive"
                        onClick={() => setDeleteTarget(u)}
                      >
                        <Trash2 className="size-3" />
                        Delete
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
        )}
      </CardContent>

      {/* Trash — soft-deleted users, restorable for 30 days */}
      {trashed !== undefined && trashed.length > 0 && (
        <div className="border-t px-6 py-4">
          <button
            type="button"
            className="flex w-full items-center justify-between text-left"
            onClick={() => setShowTrash((s) => !s)}
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <Trash2 className="size-4 text-muted-foreground" />
              Trash
              <Badge variant="outline" className="font-normal">
                {trashed.length} restorable
              </Badge>
            </span>
            <span className="text-xs text-muted-foreground">
              {showTrash ? "Hide" : "Show"} · auto-deleted after 30 days
            </span>
          </button>
          {showTrash && (
            <div className="mt-3 space-y-2">
              {trashed.map((u) => (
                <div
                  key={u._id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/50 bg-muted/40 px-3 py-2 text-sm"
                >
                  <div>
                    <p className="font-medium">{u.name ?? u.email ?? "Anonymous"}</p>
                    <p className="text-xs text-muted-foreground">
                      {u.email ?? "—"} · trashed{" "}
                      {new Date(u.deletedAt).toLocaleDateString()} · permanently deleted{" "}
                      {u.daysLeft === 0
                        ? "imminently"
                        : `in ${u.daysLeft} day${u.daysLeft === 1 ? "" : "s"}`}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 text-xs"
                      onClick={() => setRestoreTarget(u)}
                    >
                      <Undo2 className="size-3" />
                      Restore
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive"
                      onClick={() => setPurgeTarget(u)}
                    >
                      <Trash2 className="size-3" />
                      Delete forever
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <AlertDialog
        open={deleteTarget !== null || restoreTarget !== null || purgeTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setRestoreTarget(null);
            setPurgeTarget(null);
          }
        }}
      >
        <AlertDialogContent>
          {purgeTarget ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete user forever?</AlertDialogTitle>
                <AlertDialogDescription>
                  This permanently removes{" "}
                  <span className="font-semibold text-foreground">
                    {purgeTarget.name ?? purgeTarget.email ?? "this user"}
                  </span>{" "}
                  along with all their bookings and notification history. This
                  cannot be undone — the account cannot be restored afterwards.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-white hover:bg-destructive/90"
                  disabled={deleting}
                  onClick={(e) => {
                    e.preventDefault();
                    void confirmPurge();
                  }}
                >
                  {deleting ? "Deleting…" : "Delete forever"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          ) : restoreTarget ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Restore user?</AlertDialogTitle>
                <AlertDialogDescription>
                  <span className="font-semibold text-foreground">
                    {restoreTarget.name ?? restoreTarget.email ?? "This user"}
                  </span>{" "}
                  will be returned to the active users list and can sign in and
                  book again.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  disabled={deleting}
                  onClick={(e) => {
                    e.preventDefault();
                    void confirmRestore();
                  }}
                >
                  {deleting ? "Restoring…" : "Restore user"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          ) : (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Move user to trash?</AlertDialogTitle>
                <AlertDialogDescription>
                  <span className="font-semibold text-foreground">
                    {deleteTarget?.name ?? deleteTarget?.email ?? "This user"}
                  </span>{" "}
                  will be removed from the active users list and can no longer
                  sign in. Their active bookings are cancelled and any
                  charging gun assigned to them is freed. The profile is kept in the trash
                  for 30 days, where it can be restored any time — or deleted
                  permanently sooner.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-white hover:bg-destructive/90"
                  disabled={deleting}
                  onClick={(e) => {
                    e.preventDefault();
                    void confirmDelete();
                  }}
                >
                  {deleting ? "Deleting…" : "Move to trash"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function SettingsPanel({
  initial,
  currentBays,
  stationList,
}: {
  initial: Settings;
  currentBays: number;
  stationList:
    | {
        _id: string;
        label: string;
        stationName: string;
        gun: string | null;
        location: string | null;
        status: string;
      }[]
    | undefined;
}) {
  const update = useMutation(api.settings.update);
  const [s, setS] = useState(initial);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await update({
        openingTime: s.openingTime,
        closingTime: s.closingTime,
        slotDurationMinutes: s.slotDurationMinutes,
        maxQueueSize: s.maxQueueSize,
        maxBookingDurationMinutes: s.maxBookingDurationMinutes,
        emailNotifications: s.emailNotifications,
        pushNotifications: s.pushNotifications,
        currency: s.currency,
        coinPrice: s.coinPrice,
        coinsPerKwh: s.coinsPerKwh,
        chargerPowerKw: s.chargerPowerKw,
        overtimeCoinsPerMinute: s.overtimeCoinsPerMinute,
      });
      toast.success("Settings saved.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="max-w-2xl">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarClock className="size-4 text-primary" />
          Business configuration
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Opening time (WAT)">
            <Input
              type="time"
              value={s.openingTime}
              onChange={(e) => setS({ ...s, openingTime: e.target.value })}
            />
          </Field>
          <Field label="Closing time (WAT)">
            <Input
              type="time"
              value={s.closingTime}
              onChange={(e) => setS({ ...s, closingTime: e.target.value })}
            />
          </Field>
          <Field label="Slot duration (minutes)">
            <Input
              type="number"
              min={20}
              max={240}
              value={s.slotDurationMinutes}
              onChange={(e) =>
                setS({ ...s, slotDurationMinutes: Number(e.target.value) })
              }
            />
          </Field>
          <Field label="Max queue size">
            <Input
              type="number"
              min={1}
              max={100}
              value={s.maxQueueSize}
              onChange={(e) => setS({ ...s, maxQueueSize: Number(e.target.value) })}
            />
          </Field>
          <Field label="Max booking duration (minutes)">
            <Input
              type="number"
              min={10}
              max={480}
              value={s.maxBookingDurationMinutes}
              onChange={(e) =>
                setS({ ...s, maxBookingDurationMinutes: Number(e.target.value) })
              }
            />
          </Field>
        </div>

        <div className="space-y-3 rounded-lg border border-border/60 p-3">
          <div>
            <p className="text-sm font-medium">Pay-as-you-go charging</p>
            <p className="text-xs text-muted-foreground">
              Drivers buy charge coins with mobile money, spend them per kWh and pay
              overtime if they don't move their EV when charging finishes. Changing the
              session length above changes every driver's charge time — and the coins a
              session needs.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Currency code">
              <Input
                value={s.currency}
                onChange={(e) =>
                  setS({ ...s, currency: e.target.value.toUpperCase() })
                }
                placeholder="NGN"
              />
            </Field>
            <Field label="Price of 1 coin">
              <Input
                type="number"
                min={1}
                max={100000}
                value={s.coinPrice}
                onChange={(e) =>
                  setS({ ...s, coinPrice: Number(e.target.value) })
                }
              />
            </Field>
            <Field label="Coins per kWh">
              <Input
                type="number"
                min={0.5}
                step={0.5}
                value={s.coinsPerKwh}
                onChange={(e) =>
                  setS({ ...s, coinsPerKwh: Number(e.target.value) })
                }
              />
            </Field>
            <Field label="Charger power (kW)">
              <Input
                type="number"
                min={0.5}
                step={0.1}
                value={s.chargerPowerKw}
                onChange={(e) =>
                  setS({ ...s, chargerPowerKw: Number(e.target.value) })
                }
              />
            </Field>
            <Field label="Overtime coins per minute">
              <Input
                type="number"
                min={0}
                value={s.overtimeCoinsPerMinute}
                onChange={(e) =>
                  setS({ ...s, overtimeCoinsPerMinute: Number(e.target.value) })
                }
              />
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">
            Example: {s.slotDurationMinutes} min at {s.chargerPowerKw} kW ≈{" "}
            {(
              (s.chargerPowerKw * s.slotDurationMinutes) /
              60
            ).toFixed(1)}{" "}
            kWh ≈{" "}
            {Math.ceil(
              (s.chargerPowerKw * s.slotDurationMinutes * s.coinsPerKwh) / 60,
            )}{" "}
            coins per session.
          </p>
        </div>
        <div className="flex items-center justify-between rounded-lg border border-border/60 p-3">
          <span className="text-sm">Email notifications</span>
          <Switch
            checked={s.emailNotifications}
            onCheckedChange={(v) => setS({ ...s, emailNotifications: v })}
          />
        </div>
        <div className="flex items-center justify-between rounded-lg border border-border/60 p-3">
          <span className="text-sm">Push notifications</span>
          <Switch
            checked={s.pushNotifications}
            onCheckedChange={(v) => setS({ ...s, pushNotifications: v })}
          />
        </div>
        <Button className="glow-lime-sm" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save settings"}
        </Button>

        <div className="!mt-6">
          <StationQrPanel stationList={stationList} gunCount={currentBays} />
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Operator-side wallet credit: cash at the desk, a mobile-money payment that
 * settled outside the app, or a goodwill adjustment. Positive amounts clear
 * existing debt first, exactly like a driver's own top-up.
 */
function WalletAdminCard() {
  const [email, setEmail] = useState("");
  const [coins, setCoins] = useState(20);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const credit = useMutation(api.wallet.adminCreditWallet);
  const lookupEmail = email.trim();
  const summary = useQuery(
    api.wallet.adminWalletFor,
    lookupEmail ? { email: lookupEmail } : "skip",
  );

  const submit = async () => {
    setBusy(true);
    try {
      const r = await credit({
        email: lookupEmail,
        coins,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(
        `Wallet updated — ${r.coins} coins in the balance${
          r.debtCoins > 0 ? `, ${r.debtCoins} still owed` : ""
        }.`,
      );
      setNote("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't update the wallet.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="max-w-2xl">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Wallet className="size-4 text-primary" />
          Driver wallets
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Credit a driver's charge coins after a cash payment, or fix a mobile-money
          payment that settled outside the app. Enter a negative number to remove coins.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Driver email">
            <Input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="driver@example.com"
              type="email"
            />
          </Field>
          <Field label="Coins (+ credit / − debit)">
            <Input
              type="number"
              value={coins}
              onChange={(e) => setCoins(Number(e.target.value))}
            />
          </Field>
          <Field label="Note (optional)">
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Cash payment at the desk"
            />
          </Field>
        </div>
        {lookupEmail && summary === null && (
          <p className="text-xs text-destructive">
            No driver found with that email address.
          </p>
        )}
        {summary && (
          <p className="text-xs text-muted-foreground">
            {summary.name} · {summary.coins} coins in the wallet
            {summary.debtCoins > 0 ? ` · ${summary.debtCoins} coins owed` : ""}
            {summary.momoMasked ? ` · MoMo ${summary.momoMasked}` : ""}
          </p>
        )}
        <Button
          className="glow-lime-sm"
          onClick={submit}
          disabled={busy || !lookupEmail}
        >
          {busy ? "Updating…" : "Update wallet"}
        </Button>
      </CardContent>
    </Card>
  );
}

function AdminNotificationPrefs() {
  const prefs = useQuery(api.notificationPrefs.myPrefs) as
    | { email: boolean; push: boolean; custom: boolean }
    | undefined;
  const update = useMutation(api.notificationPrefs.updateMine);
  const [saving, setSaving] = useState(false);

  const setPref = async (key: "email" | "push", value: boolean) => {
    setSaving(true);
    try {
      await update({ [key]: value });
      toast.success(value ? "Notifications on." : "Notifications off.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save preference.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="max-w-2xl">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <BellRing className="size-4 text-primary" />
          My notification preferences
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Controls how you personally receive alerts (escalations, queue events, etc.) —
          separate from the station-wide defaults below and from each user's own settings.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between rounded-lg border border-border/60 p-3">
          <div>
            <p className="text-sm font-medium">Email me</p>
            <p className="text-xs text-muted-foreground">
              Overstay escalations and operational alerts.
            </p>
          </div>
          <Switch
            checked={prefs?.email ?? false}
            onCheckedChange={(v) => setPref("email", v)}
            disabled={saving || prefs === undefined}
          />
        </div>
        <div className="flex items-center justify-between rounded-lg border border-border/60 p-3">
          <div>
            <p className="text-sm font-medium">Push me</p>
            <p className="text-xs text-muted-foreground">
              Browser push on this device (enable Web Push below first).
            </p>
          </div>
          <Switch
            checked={prefs?.push ?? false}
            onCheckedChange={(v) => setPref("push", v)}
            disabled={saving || prefs === undefined}
          />
        </div>
        {prefs && !prefs.custom && (
          <p className="text-xs text-muted-foreground">
            Currently following station-wide defaults — flip any switch to create your personal
            override.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function NotificationTemplatePanel() {
  const saveTemplate = useMutation(api.notifications.adminSaveEmailTemplate);
  const deleteTemplate = useMutation(api.notifications.adminDeleteEmailTemplate);
  const saved = useQuery(api.notifications.listEmailTemplates);
  const [type, setType] = useState<string>(DEFAULT_TEMPLATE_TYPE);
  // Pro-Code Solutions branded template (subject + full HTML body, with {{token}}
  // placeholders) for the selected type. Computed client-side from the
  // shared template module — always available, no query needed.
  const branded = useMemo(
    () => ({ subject: brandedSubject(type), body: brandedTemplate(type, "", "", {}) }),
    [type],
  );

  const [custom, setCustom] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);

  // The saved row for the currently selected type, if the admin ever saved one.
  const existing = useMemo(
    () => saved?.find((t) => t.notificationType === type),
    [saved, type],
  );

  // Switching type discards unsaved edits, so always reload the editor from the
  // saved row (or blank when there isn't one).
  useEffect(() => {
    setCustom(existing !== undefined);
    setSubject(existing?.subject ?? "");
    setBody(existing?.body ?? "");
  }, [type, existing]);

  const onChangeCustom = (v: boolean) => {
    setCustom(v);
    setSubject(v ? (existing?.subject ?? "") : "");
    setBody(v ? (existing?.body ?? "") : "");
  };

  const persist = async () => {
    const useCustom = custom && (subject.trim().length > 0 || body.trim().length > 0);
    setSaving(true);
    try {
      if (useCustom) {
        await saveTemplate({
          notificationType: type,
          subject: subject.trim(),
          body: body.trim(),
        });
        toast.success(`Custom ${type.replace(/_/g, " ")} template saved.`);
      } else {
        await deleteTemplate({ notificationType: type });
        setSubject("");
        setBody("");
        toast.success(`Reverted to the built-in ${type.replace(/_/g, " ")} template.`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (
      !window.confirm(
        `Delete the saved custom ${type.replace(/_/g, " ")} template? The built-in one will be used again.`,
      )
    ) {
      return;
    }
    setSaving(true);
    try {
      await deleteTemplate({ notificationType: type });
      setCustom(false);
      setSubject("");
      setBody("");
      toast.success("Custom template deleted.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="max-w-2xl">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Mail className="size-4 text-primary" />
          Built-in email template customization
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Override the subject and body the app sends for any notification type. Your
          values replace the built-in Pro-Code Solutions template for that type only, until you
          delete them. Emails are sent by the built-in template whenever the matching
          n8n workflow does not handle the event.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <label className="text-xs font-medium text-muted-foreground">
            Notification type
          </label>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger className="min-w-[220px]">
              <SelectValue placeholder="Select a type" />
            </SelectTrigger>
            <SelectContent>
              {NOTIFICATION_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {t.replace(/_/g, " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border/60 p-3">
          <div>
            <p className="text-sm font-medium">Use custom template</p>
            <p className="text-xs text-muted-foreground">
              {existing === undefined
                ? "Off - the built-in branded template is used for this type."
                : "On - your saved subject and body replace the built-in template."}
            </p>
          </div>
          <Switch checked={custom} onCheckedChange={onChangeCustom} />
        </div>

        {/* Pro-Code Solutions branded template insert — always visible so it's discoverable,
            even before the custom-template editor is switched on. */}
        <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
          <p className="text-sm font-medium">Pro-Code Solutions branded template</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Fills the editor with the modern Pro-Code Solutions-branded HTML email (yellow hero,
            black header, detail table, CTA button) for the selected notification
            type, with live {' {{token}} '}placeholders filled at send time. Then
            flip "Use custom template" on and save to make it the active template
            for this type — or just preview it here.
          </p>
          <Button
            size="sm"
            variant="outline"
            className="mt-2"
            onClick={() => {
              setCustom(true);
              setSubject(branded.subject);
              setBody(branded.body);
              toast.success(
                `Pro-Code Solutions branded template for ${type.replace(/_/g, " ")} inserted — review and save.`,
              );
            }}
          >
            Insert Pro-Code Solutions branded template
          </Button>
        </div>

        {custom && (
          <>
            <Field label="Subject">
              <Textarea
                className="min-h-[80px]"
                value={subject}
                onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
                  setSubject(e.target.value)
                }
                placeholder={`Built-in subject for ${type.replace(/_/g, " ")}`}
              />
            </Field>
            <Field label="Body">
              <Textarea
                className="min-h-[240px] font-mono text-xs"
                value={body}
                onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setBody(e.target.value)}
                placeholder="HTML or plain text."
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button onClick={persist} disabled={saving} className="glow-lime-sm">
                {saving ? "Saving..." : "Save custom template"}
              </Button>
              {existing !== undefined && (
                <Button variant="outline" onClick={remove} disabled={saving}>
                  Delete custom template
                </Button>
              )}
            </div>
          </>
        )}

        {existing === undefined && !custom && (
          <p className="text-xs text-muted-foreground">
            No custom template saved for this type - the built-in branded template is
            used.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function PushDeliveryPanel() {
  const status = useQuery(api.pushConfig.channelStatus);
  const ensureKeys = useAction(api.vapidAdmin.ensureKeys);
  const checkWebhooks = useAction(api.n8nHealth.checkWebhooks);
  const sendTestEmail = useAction(api.emailTest.sendTestEmail);
  const recent = useQuery(api.notifications.allHistory, { limit: 12 }) as
    | NotificationLogRow[]
    | undefined;
  const [working, setWorking] = useState(false);
  const [checking, setChecking] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<
    { ok: boolean; text: string } | null
  >(null);
  const [health, setHealth] = useState<{
    baseConfigured: boolean;
    results: {
      path: string;
      name: string;
      http: number;
      ok: boolean;
      hint: string;
    }[];
  } | null>(null);

  const runHealthCheck = async () => {
    setChecking(true);
    try {
      const res = await checkWebhooks({});
      setHealth(res);
      const bad = res.results.filter((r) => !r.ok).length;
      if (bad === 0) {
        toast.success("All workflow webhooks reachable.");
      } else {
        toast.error(`${bad} workflow path(s) not reachable — see list below.`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Health check failed.");
    } finally {
      setChecking(false);
    }
  };

  const runTestEmail = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await sendTestEmail({});
      setTestResult(
        res.status === "sent"
          ? {
              ok: true,
              text: `Delivered via ${res.channel ?? "unknown provider"} to ${res.to}${
                res.messageId ? ` (id ${res.messageId})` : ""
              }.`,
            }
          : {
              ok: false,
              text: res.error ?? "The provider rejected the test email.",
            },
      );
    } catch (e) {
      setTestResult({
        ok: false,
        text: e instanceof Error ? e.message : "Test send failed.",
      });
    } finally {
      setTesting(false);
    }
  };

  const provision = async () => {
    setWorking(true);
    try {
      const res = await ensureKeys({});
      toast.success(
        res.source === "env"
          ? "Push keys are provided by environment variables."
          : "Push keys generated and saved — push notifications are live.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Key generation failed.");
    } finally {
      setWorking(false);
    }
  };

  const channels = [
    {
      key: "email",
      label: "Email",
      hint:
        status?.emailProvider === "sendbyte"
          ? "Branded transactional email via SendByte"
          : status?.emailProvider === "brevo"
            ? "Branded transactional email via Brevo"
            : status?.emailProvider === "vly-gateway"
              ? "VLY gateway only — testing mode delivers to whitelisted test addresses; set SENDBYTE_API_KEY + SENDBYTE_SENDER_EMAIL for real inboxes"
              : "No email provider configured — set SENDBYTE_API_KEY + SENDBYTE_SENDER_EMAIL",
      ok: status?.email ?? false,
    },
    {
      key: "push",
      label: "Web Push",
      hint: "Browser push to subscribed drivers",
      ok: status?.push ?? false,
    },
    {
      key: "n8n",
      label: "n8n webhooks",
      hint: "Optional automation workflows",
      ok: status?.n8n ?? false,
    },
  ] as const;

  const deliveryOf = (p: unknown): DeliveryDetail[] => {
    if (typeof p !== "object" || p === null) return [];
    const d = (p as { delivery?: unknown }).delivery;
    return Array.isArray(d) ? (d as DeliveryDetail[]) : [];
  };

  return (
    <Card className="max-w-2xl">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <BellRing className="size-4 text-primary" />
          Notification delivery
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {channels.map((c) => (
          <div
            key={c.key}
            className="flex items-center justify-between rounded-lg border border-border/60 p-3"
          >
            <div>
              <p className="text-sm font-medium">{c.label}</p>
              <p className="text-xs text-muted-foreground">{c.hint}</p>
            </div>
            <Badge
              variant={c.ok ? "default" : "outline"}
              className={c.ok ? "" : "text-muted-foreground"}
            >
              {c.ok ? "Active" : "Not configured"}
            </Badge>
          </div>
        ))}
        {status?.email && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border/60 p-3">
            <div>
              <p className="text-sm font-medium">Test email delivery</p>
              <p className="text-xs text-muted-foreground">
                Sends a real email through the configured provider and reports
                exactly what it answered.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={testing}
              onClick={runTestEmail}
            >
              {testing ? "Sending…" : "Send test"}
            </Button>
          </div>
        )}
        {testResult && (
          <p
            className={
              testResult.ok ? "text-xs text-emerald-400" : "text-xs text-destructive"
            }
          >
            {testResult.text}
          </p>
        )}
        {!status?.push && (
          <Button onClick={provision} disabled={working} className="glow-lime-sm">
            {working ? "Generating…" : "Enable Web Push (generate keys)"}
          </Button>
        )}
        {status?.push && status?.n8n === false && (
          <p className="text-xs text-muted-foreground">
            Tip: set N8N_WEBHOOK_BASE_URL in the Keys tab to route events into
            automation workflows.
          </p>
        )}

        {/* One-click n8n workflow health check */}
        <div className="border-t border-border/60 pt-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Workflow health check</p>
              <p className="text-xs text-muted-foreground">
                Pings all 12 webhook paths · 200 = active, 404 = not
                imported / inactive / path mismatch.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={checking}
              onClick={runHealthCheck}
            >
              {checking ? "Checking…" : "Check now"}
            </Button>
          </div>
          {health && !health.baseConfigured && (
            <p className="mt-2 text-xs text-destructive">
              N8N_WEBHOOK_BASE_URL is not set in the Keys tab — no event can
              reach n8n.
            </p>
          )}
          {health?.baseConfigured && (
            <ul className="mt-3 space-y-1.5">
              {health.results.map((r) => (
                <li
                  key={r.path}
                  className="flex items-start justify-between gap-3 rounded-md border border-border/50 bg-background/40 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{r.name}</p>
                    <p className="text-muted-foreground">
                      /{r.path} · {r.hint}
                    </p>
                  </div>
                  <Badge
                    variant="outline"
                    className={
                      r.ok
                        ? "shrink-0 border-emerald-500/40 text-emerald-400"
                        : "shrink-0 border-destructive/40 text-destructive"
                    }
                  >
                    {r.http === 0 ? "ERR" : r.http}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Per-event delivery diagnostics */}
        <div className="border-t border-border/60 pt-3">
          <p className="text-xs font-semibold text-muted-foreground">
            Recent deliveries
          </p>
          {recent === undefined ? (
            <Skeleton className="mt-2 h-16 w-full" />
          ) : recent.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">
              No notifications sent yet.
            </p>
          ) : (
            <div className="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {recent.map((n) => {
                const delivery = deliveryOf(n.payload);
                const emailRow = delivery.find((d) => d.channel === "email");
                // "skipped (handled by n8n workflow)" is intentional, not a failure.
                const emailFailed =
                  emailRow &&
                  emailRow.status !== "sent" &&
                  !(emailRow.error ?? "").includes("handled by n8n");
                return (
                  <div
                    key={n._id}
                    className="rounded-md border border-border/50 bg-background/40 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">
                        {n.notificationType.replace(/_/g, " ")}
                      </span>
                      <Badge
                        variant="outline"
                        className={
                          n.status === "sent"
                            ? "shrink-0 border-emerald-500/40 text-emerald-400"
                            : n.status === "failed"
                              ? "shrink-0 border-destructive/40 text-destructive"
                              : "shrink-0 text-muted-foreground"
                        }
                      >
                        {n.status}
                      </Badge>
                    </div>
                    {delivery.length > 0 && (
                      <p className="mt-1 text-muted-foreground">
                        {delivery
                          .map(
                            (d) =>
                              `${d.channel}: ${d.status}${
                                d.channel === "email" && d.via ? ` via ${d.via}` : ""
                              }${
                                d.status !== "sent" && d.error
                                  ? ` (${d.error})`
                                  : ""
                              }${d.channel === "email" && d.to ? ` → ${d.to}` : ""}`,
                          )
                          .join(" · ")}
                      </p>
                    )}
                    {emailFailed && (
                      <p className="mt-1 text-destructive">
                        Email failed — check the error above (commonly no
                        SENDBYTE/BREVO key, an unverified sender domain, or no
                        email address on the account).
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <Card className="border-border/60">
      <CardContent className="p-4">
        <p className={`text-2xl font-bold ${tone ?? "text-primary"}`}>{value}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}

/**
 * Slot-capacity monitor: at any moment shows how many of today's bookable
 * slot places are used vs. still left, plus full windows, live queue size,
 * and a filled-vs-free progress bar. Updates in real time via reactive
 * queries as drivers book, cancel and start charging.
 */
function SlotsMonitor({
  capacity,
}: {
  capacity:
    | { used: number; left: number; total: number; fullWindows: number; waiting: number }
    | undefined;
}) {
  const pct =
    capacity && capacity.total > 0
      ? Math.min(100, Math.round((capacity.used / capacity.total) * 100))
      : 0;
  return (
    <Card className="border-border/60">
      <CardContent className="space-y-3 p-4">
        {capacity === undefined ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <>
            <p className="text-xs font-semibold text-muted-foreground">
              Slots today · right now
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <p className="text-2xl font-bold">{capacity.used}</p>
                <p className="text-xs text-muted-foreground">slots used</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-primary">{capacity.left}</p>
                <p className="text-xs text-muted-foreground">slots left</p>
              </div>
              <div>
                <p className="text-2xl font-bold">{capacity.fullWindows}</p>
                <p className="text-xs text-muted-foreground">full windows</p>
              </div>
              <div>
                <p className="text-2xl font-bold">{capacity.waiting}</p>
                <p className="text-xs text-muted-foreground">waiting in queue</p>
              </div>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${pct}%` }}
                aria-hidden="true"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {capacity.used} of {capacity.total} slot places booked across
              {' '}
              today's remaining charging windows
              {capacity.total === 0
                ? " — no bookable windows left today."
                : ` (${pct}% full).`}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** The exact https URL a printed QR code carries — always show it so the
 * printed code can be verified (and typed manually) if a camera balks. */
function qrUrl(origin: string, stationId: string): string {
  try {
    return new URL(`/station/${stationId}`, origin || window.location.origin).toString();
  } catch {
    return `/station/${stationId}`;
  }
}

/**
 * Printable QR codes for every charging gun. Stick each code at its gun:
 * scanning it opens the walk-in check-in page for that exact gun, which is
 * how a driver plugs in without an admin physically present.
 */
function StationQrPanel({
  stationList,
  gunCount,
}: {
  stationList:
    | {
        _id: string;
        label: string;
        stationName: string;
        gun: string | null;
        location: string | null;
        status: string;
      }[]
    | undefined;
  gunCount: number;
}) {
  const [showQr, setShowQr] = useState(false);
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <Card className="w-full">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Zap className="size-4 text-primary" />
          Walk-in check-in codes ({gunCount} charging guns)
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Print and stick one code at each gun. A driver scanning it while
          plugging in claims that gun as their session — no admin required.
          Each code encodes a full https:// link (shown under it) — print in
          black on white; the code already carries its own quiet border.
        </p>
        <Button size="sm" onClick={() => setShowQr((v) => !v)}>
          {showQr ? "Hide" : "Show printable QR codes"}
        </Button>
        {showQr && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 print:bg-white">
            {(stationList ?? []).map((st) => (
              <div
                key={st._id}
                className="rounded-lg border border-border/60 p-3 text-center print:border-black"
              >
                {/* Canvas, not SVG: renders as a pixel bitmap with a built-in
                    quiet zone, which phone cameras read far more reliably —
                    the SVG default had zero quiet border and scans landed in
                    the camera's dead zone. */}
                <QRCodeCanvas
                  value={qrUrl(origin, st._id)}
                  size={168}
                  marginSize={3}
                  fgColor="#000000"
                  bgColor="#ffffff"
                  className="mx-auto"
                />
                <p className="mt-2 font-semibold">{st.label}</p>
                <p className="text-xs text-muted-foreground">{st.location}</p>
                <p className="mt-1 break-all text-[10px] text-muted-foreground">
                  {qrUrl(origin, st._id)}
                </p>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
