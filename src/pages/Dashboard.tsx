import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useSearchParams } from "react-router";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { UserDashboard } from "@/components/dashboard/UserDashboard";
import { AdminDashboard } from "@/components/dashboard/AdminDashboard";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Loader2 } from "lucide-react";

const VALID_TABS = new Set([
  "charge",
  "bookings",
  "wallet",
  "profile",
  "live",
  "analytics",
  "users",
  "payments",
  "settings",
]);

/**
 * Deep links like /dashboard?tab=users (from email CTA buttons) open the
 * dashboard directly on that tab. Defaults to "charge" for unknown/missing
 * values — the user dashboard's primary view.
 */
function initialTabFromUrl(): string {
  const requested = new URLSearchParams(window.location.search).get("tab");
  return requested && VALID_TABS.has(requested) ? requested : "charge";
}

const USER_TABS = new Set(["charge", "bookings", "wallet", "profile"]);
const ADMIN_TABS = new Set([
  "live",
  "analytics",
  "users",
  "payments",
  "settings",
]);

/**
 * Resolve a requested tab to one the current dashboard actually renders.
 * Email CTAs deep-link to ?tab=charge (the driver booking screen) — for an
 * admin that tab doesn't exist, so land on Live ops instead of a blank panel
 * (and vice versa for admin-only tabs opened by a regular user).
 */
function resolveTab(tab: string, isAdmin: boolean): string {
  return isAdmin
    ? ADMIN_TABS.has(tab)
      ? tab
      : "live"
    : USER_TABS.has(tab)
      ? tab
      : "charge";
}

export default function Dashboard() {
  const { user, isLoading } = useAuth();
  const [tab, setTab] = useState(initialTabFromUrl);
  const [, setSearchParams] = useSearchParams();
  const claimFirstAdmin = useMutation(api.roleBootstrap.claimFirstAdmin);
  const ensureBootstrap = useMutation(api.roleBootstrap.ensureBootstrap);

  // Bootstrap: first signed-in non-anonymous user becomes the operator/admin;
  // settings row + default charging guns are provisioned on first load.
  useEffect(() => {
    if (!isLoading && user && !user.isAnonymous) {
      claimFirstAdmin({}).catch(() => undefined);
      ensureBootstrap({}).catch(() => undefined);
    }
  }, [isLoading, user, claimFirstAdmin, ensureBootstrap]);

  const role = user?.role;
  const isAdmin = role === "admin";
  const effectiveTab = resolveTab(tab, isAdmin);
  // First-run provisioning is in flight; show it as a badge but never block
  // the dashboards on it. If the bootstrap mutation errors (caught below), a
  // role-less user just sees the user dashboard with a "member" badge instead
  // of hanging on "Preparing your workspace…" forever.
  const bootstrapPending =
    !isLoading && user && !user.isAnonymous && role === undefined;
  const displayName = user?.name?.trim() || user?.email || "";

  const handleTabChange = (id: string) => {
    setTab(id);
    // Keep the URL in sync so a refreshed tab or a shared link reopens it.
    setSearchParams(id === "charge" ? {} : { tab: id }, { replace: true });
  };

  return (
    <DashboardShell
      title={isAdmin ? "Pro-Code Solutions · Station control" : "Pro-Code Solutions · Charge booking"}
      subtitle={
        isAdmin
          ? displayName
            ? `${displayName} · Live guns, queue and analytics`
            : "Live guns, queue and analytics"
          : displayName
            ? `Welcome back, ${displayName}`
            : "Reserve a slot or hold your place in line"
      }
      actions={
        bootstrapPending ? (
          <Badge variant="outline" className="gap-1.5">
            <Loader2 className="size-3 animate-spin" /> Setting up…
          </Badge>
        ) : (
          <Badge variant={isAdmin ? "default" : "outline"} className="capitalize">
            {role ?? "member"}
          </Badge>
        )
      }
      activeTab={effectiveTab}
      onTabChange={handleTabChange}
      isAdmin={isAdmin}
    >
      {!user ? (
        <div className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : isAdmin ? (
        <AdminDashboard tab={effectiveTab} onTabChange={handleTabChange} />
      ) : (
        <UserDashboard tab={effectiveTab} onTabChange={handleTabChange} />
      )}
    </DashboardShell>
  );
}
