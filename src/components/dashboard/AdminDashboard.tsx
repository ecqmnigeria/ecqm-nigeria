import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import {
  Activity,
  BarChart3,
  BellRing,
  CalendarClock,
  Cog,
  Forward,
  Play,
  Search,
  Trash2,
  Undo2,
  Users,
  Zap,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";import { Switch } from "@/components/ui/switch";import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";import { Mail } from "lucide-react";import {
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

type StationView = {
  _id: string;
  name: string;
  status: string;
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
  graceDeadline?: number | null;
  releasedAt?: number | null;
  overdue?: boolean;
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


const NOTIFICATION_TYPES = [
  "welcome",
  "booking_confirmed",
  "cancelled",
  "your_turn",
  "charging_started",
  "almost_done",
  "fully_charged",
  "admin_escalation",
  "queue_update",
  "turn_soon",
  "booking_confirmation_reminder",
  "charging_pause_reminder",
  "payment_received",
  "booking_cancellation",
  "login_code",
  "phone_number_verified",
  "reset_password",
  "email_verified",
  "turn_soon_reminder",
  "charging_time_up",
  "session_ended",
  "admin_overdue",
  "escalation",
  "reservation_confirmed",
  "reservation_updated",
  "queue_position",
  "session_started",
  "session_ended",
  "email_welcome",
  "email_habituation",
  "password_reset",
  "subscription",
  "charge",
  "checkout",
  "push",
  "bug",
  "app_update",
  "analytics",
  "invite",
  "jury_invitation",
  "user_created",
  "user_updated",
  "user_deleted",
  "administration",
  "app_name",
  "plugin",
  "alert",
  "message",
]
 as const;

type DeliveryDetail = {
  channel: string;
  status: string;
  error?: string;
};function SettingsPanel({ initial, currentBays }: { initial: Settings; currentBays: number }) {
  const update = useMutation(api.settings.update);
  const [s, setS] = useState(initial);
  const [stationCount, setStationCount] = useState(currentBays);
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
        stationCount: stationCount !== currentBays ? stationCount : undefined,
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
              min={10}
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
          <Field label="Number of bays">
            <Input
              type="number"
              min={1}
              max={20}
              value={stationCount}
              onChange={(e) => setStationCount(Number(e.target.value))}
            />
          </Field>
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
          {saving ? "Saving..." : "Save settings"}
        </Button>
      </CardContent>
    </Card>
  );
}

function NotificationTemplatePanel() {
  const save = useMutation(api.notifications.saveEmailTemplate);
  const del = useMutation(api.notifications.deleteEmailTemplate);
  const load = useQuery(api.notifications.loadEmailTemplate, undefined) as
    | { subject: string; body: string }
    | undefined;
  const [custom, setCustom] = useState(false);
  const [subject, setSubject] = useState(load?.subject ?? "");
  const [body, setBody] = useState(load?.body ?? "");
  const [saving, setSaving] = useState(false);

  const onChangeCustom = (v: boolean) => {
    setCustom(v);
    setSubject(v ? (load?.subject ?? "") : "");
    setBody(v ? (load?.body ?? "") : "");
  };

  const persist = async () => {
    setSaving(true);
    try {
      const useCustom = custom && (subject.trim().length > 0 || body.trim().length > 0);
      await save({
        type: "booking_confirmed",
        subject: useCustom ? subject : "",
        body: useCustom ? body : "",
      });
      toast.success(useCustom ? "Custom template saved." : "Reverted to built-in template.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("Delete the saved custom template? The built-in fallback will be used again.")) {
      return;
    }
    try {
      await del();
      toast.success("Custom template deleted.");
      setCustom(false);
      setSubject("");
      setBody("");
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
          Override the subject and body for any notification type. Your custom
          values replace the built-in template per type until you delete them.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <label className="text-xs font-medium text-muted-foreground">
            Notification type
          </label>
          <Select value="booking_confirmed" onValueChange={(v) => undefined}>
            <SelectTrigger className="min-w-[180px]">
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
              When off, the built-in branded template is used.
            </p>
          </div>
          <Switch
            checked={custom}
            onCheckedChange={onChangeCustom}
          />
        </div>
        {custom && (
          <>
            <div className="space-y-1.5">
              <Field label="Subject">
                <Textarea
                  className="min-h-[80px]"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </Field>
            </div>
            <div className="space-y-1.5">
              <Field label="Body">
                <Textarea
                  className="min-h-[240px]"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="HTML or plain text"
                />
              </Field>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={remove}>
                Delete custom template
              </Button>
              <Button onClick={persist}>Save custom template</Button>
            </div>
          </>
        )}
        {load && !custom && (
          <p className="text-xs text-muted-foreground">
            No custom template saved — using the built-in branded template.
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
  const recent = useQuery(api.notifications.allHistory, { limit: 12 }) as
    | NotificationLogRow[]
    | undefined;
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
            checked={status?.email ?? false}
            onCheckedChange={(v) => setPref("email", v)}
            disabled={saving || status === undefined}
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
            checked={status?.push ?? false}
            onCheckedChange={(v) => setPref("push", v)}
            disabled={saving || status === undefined}
          />
        </div>
        {status && (
          <p className="text-xs text-muted-foreground">
            {status.email && status.push
              ? "Email and push notifications are on."
              : status.email
                ? "Email notifications are on."
                : "Push notifications are on."}
          </p>
        )}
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

function StatCard({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <Card className="border-border/60">
      <CardContent className="p-4">
        <p className={`text-2xl font-bold ${tone ?? "text-primary"}`}>{value}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}

