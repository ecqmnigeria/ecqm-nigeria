import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import {
  ArrowRight,
  BatteryCharging,
  CheckCircle2,
  MapPin,
  TriangleAlert,
  Zap,
} from "lucide-react";

/**
 * Walk-in check-in — what a driver sees after scanning the QR code at a
 * charging gun. It proves which gun they're standing at and turns their
 * physical plug-in into a real session: without this record the unattended
 * gun could be double-assigned and the driver would never get the
 * fully-charged / move-your-EV notifications.
 */
export default function StationCheckIn() {
  const { stationId } = useParams<{ stationId: string }>();
  const info = useQuery(
    api.walkIns.stationInfo,
    stationId ? { stationId: stationId as Id<"chargingStations"> } : "skip",
  );
  const allStations = useQuery(api.walkIns.stations, {});
  const checkIn = useMutation(api.walkIns.checkIn);
  const [starting, setStarting] = useState(false);
  // Friendly in-app explanation when the wallet can't cover a walk-in session
  // — the driver never sees the raw server message.
  const [coinShort, setCoinShort] = useState<{
    needed: number | null;
    balance: number | null;
  } | null>(null);

  if (!stationId || (info === null && allStations !== undefined)) {
    // Unknown gun id (typo'd QR code) — back to the dashboard's gun list.
    return <Navigate to="/dashboard" replace />;
  }

  const start = async () => {
    if (!stationId) return;
    setStarting(true);
    try {
      await checkIn({ stationId: stationId as Id<"chargingStations"> });
      toast.success("Session started — you're charging!");
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (/charge coins and you have/i.test(message)) {
        const nums = message.match(/needs (\d+) charge coins and you have (\d+)/);
        setCoinShort({
          needed: nums ? Number(nums[1]) : null,
          balance: nums ? Number(nums[2]) : null,
        });
        return;
      }
      toast.error(message || "Check-in failed. Please try again.");
    } finally {
      setStarting(false);
    }
  };

  return (
    <DashboardShell
      title="Station check-in"
      subtitle="Plug in, then claim this charging gun so your session is tracked"
    >
      <Card className="mx-auto max-w-xl">
        <CardContent className="space-y-5 p-6">
          {info === undefined ? (
            <Skeleton className="h-48 w-full" />
          ) : info === null ? (
            <p className="text-sm text-muted-foreground">
              This charging gun doesn't exist. Pick your gun below.
            </p>
          ) : (
            <>
              <div>
                <div className="flex items-center gap-2">
                  <BatteryCharging className="size-5 text-primary" />
                  <h2 className="text-xl font-bold">
                    {info.name}
                    {info.gun ? ` · Gun ${info.gun}` : ""}
                  </h2>
                </div>
                {info.location && (
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                    <MapPin className="size-4" /> {info.location}
                  </p>
                )}
              </div>

              <Badge
                variant="outline"
                className={
                  info.status === "available" && info.adminOpen
                    ? "border-primary/50 text-primary"
                    : info.status === "occupied"
                      ? "border-amber-500/50 text-amber-400"
                      : info.status === "maintenance"
                        ? "border-destructive/40 text-destructive"
                        : "border-amber-500/50 text-amber-400"
                }
              >
                {info.status === "available"
                  ? info.adminOpen
                    ? "Free"
                    : "Unavailable"
                  : info.status === "occupied"
                    ? "In use"
                    : "Maintenance"}
              </Badge>

              {info.status === "available" && !info.adminOpen && (
                <p className="flex items-start gap-2 text-sm">
                  <TriangleAlert className="mt-0.5 size-4 text-amber-400" />
                  The operator has marked this gun unavailable right now — use
                  another open gun below or join the queue on your dashboard.
                </p>
              )}

              {info.status === "maintenance" && (
                <p className="flex items-start gap-2 text-sm">
                  <TriangleAlert className="mt-0.5 size-4 text-destructive" />
                  This gun is under maintenance. Use another free gun below.
                </p>
              )}

              {info.status === "occupied" && info.occupant && (
                <p className="flex items-start gap-2 text-sm">
                  <TriangleAlert className="mt-0.5 size-4 text-amber-400" />
                  Another driver started here
                  {info.occupant.slotEndTime
                    ? ` (ends around ${new Date(info.occupant.slotEndTime).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })})`
                    : ""}
                  . Pick another free gun or join the queue on your dashboard.
                </p>
              )}

              {info.myActiveBooking && (
                <p className="flex items-start gap-2 text-sm">
                  <TriangleAlert className="mt-0.5 size-4 text-amber-400" />
                  You already have an active booking or session today. Open{" "}
                  <Link to="/dashboard" className="text-primary underline">
                    your dashboard
                  </Link>{" "}
                  to use it.
                </p>
              )}

              {coinShort && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-400" />
                  <p className="text-sm text-amber-400">
                    {coinShort.needed !== null && coinShort.balance !== null
                      ? `Your wallet holds ${coinShort.balance} charge coins and this session needs ${coinShort.needed}. `
                      : "Your wallet doesn't have enough charge coins for a session yet. "}
                    Top up in the Charge wallet card on{" "}
                    <Link to="/dashboard" className="underline">
                      your dashboard
                    </Link>
                    , then scan this gun again to start charging.
                  </p>
                </div>
              )}

              {info.status === "available" && info.adminOpen && !info.myActiveBooking && (
                <div className="space-y-3">
                  <ol className="list-inside list-decimal text-sm text-muted-foreground">
                    <li>Plug your EV into this gun.</li>
                    <li>Tap the button below to start your session.</li>
                    <li>
                      You'll be notified when it's fully charged — move your EV
                      soon after.
                    </li>
                  </ol>
                  <Button
                    size="lg"
                    className="glow-lime-sm w-full gap-2"
                    disabled={starting}
                    onClick={start}
                  >
                    <Zap className="size-5" />
                    {starting
                      ? "Starting…"
                      : "I've plugged in — start my session"}
                  </Button>
                </div>
              )}

              {allStations && allStations.filter((s) => s._id !== info._id).length > 0 && (
                <div className="border-t border-border/60 pt-4">
                  <p className="mb-2 text-sm font-semibold">Other guns</p>
                  <div className="space-y-1.5">
                    {allStations
                      .filter((s) => s._id !== info._id)
                      .map((s) => (
                        <Link
                          key={s._id}
                          to={`/station/${s._id}`}
                          className="flex items-center justify-between rounded-md border border-border/60 px-3 py-2 text-sm transition-colors hover:bg-accent/40"
                        >
                          <span>
                            {s.label}
                            <span className="ml-2 text-muted-foreground">
                              {s.location}
                            </span>
                          </span>
                          <span
                            className={
                              s.status === "available"
                                ? "flex items-center gap-1 text-primary"
                                : "text-muted-foreground"
                            }
                          >
                            {s.status === "available" ? (
                              <>
                                Free <ArrowRight className="size-3.5" />
                              </>
                            ) : (
                              s.status
                            )}
                          </span>
                        </Link>
                      ))}
                  </div>
                </div>
              )}

              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <CheckCircle2 className="size-3.5 text-primary" />
                Charging without checking in means your EV isn't tracked and
                your fully-charged alerts can't reach you.
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </DashboardShell>
  );
}
