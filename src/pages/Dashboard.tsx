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
import {
  PERMISSIONS,
  ROLE_LABELS,
  isStaffRole,
  permissionsFor,
  roleOf,
} from "@/convex/rbac";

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

/** Which permission opens each control-dashboard tab (see convex/rbac.ts). */
const ADMIN_TAB_PERMISSIONS: Record<string, string> = {
  live: PERMISSIONS.BOOKINGS_MANAGE,
  analytics: PERMISSIONS.REPORTS_VIEW,
  users: PERMISSIONS.USERS_MANAGE,
  payments: PERMISSIONS.PAYMENTS_MANAGE,
  settings: PERMISSIONS.SETTINGS_MANAGE,
};

/** Tabs this role may open, in display order. */
function allowedAdminTabs(permissions: string[]): string[] {
  return Object.keys(ADMIN_TAB_PERMISSIONS).filter((tab) =>
    permissions.includes(ADMIN_TAB_PERMISSIONS[tab]),
  );
}

/**
 * Resolve a requested tab to one the current dashboard actually renders.
 * Email CTAs deep-link to ?tab=charge (the driver booking screen) — for staff
 * that tab doesn't exist, so land on the first tab the role may open (and vice
 * versa for control tabs opened by a driver).
 */
function resolveTab(tab: string, isStaff: boolean, tabs: string[]): string {
  if (!isStaff) return USER_TABS.has(tab) ? tab : "charge";
  return tabs.includes(tab) ? tab : (tabs[0] ?? "live");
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

  const role = roleOf(user?.role);
  const permissions = permissionsFor(role);
  const isStaff = isStaffRole(role);
  const staffTabs = allowedAdminTabs(permissions);
  const effectiveTab = resolveTab(tab, isStaff, staffTabs);
  // First-run provisioning is in flight; show it as a badge but never block
  // the dashboards on it. If the bootstrap mutation errors (caught below), a
  // role-less user just sees the user dashboard with a "member" badge instead
  // of hanging on "Preparing your workspace…" forever.
  const bootstrapPending =
    !isLoading && user && !user.isAnonymous && user.role === undefined;
  const displayName = user?.name?.trim() || user?.email || "";

  const handleTabChange = (id: string) => {
    setTab(id);
    // Keep the URL in sync so a refreshed tab or a shared link reopens it.
    setSearchParams(id === "charge" ? {} : { tab: id }, { replace: true });
  };

  return (
    <DashboardShell
      title={isStaff ? "Pro-Code Solutions · Station control" : "Pro-Code Solutions · Charge booking"}
      subtitle={
        isStaff
          ? displayName
            ? `${displayName} · ${ROLE_LABELS[role]} · Live guns, queue and analytics`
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
          <Badge variant={isStaff ? "default" : "outline"}>
            {ROLE_LABELS[role]}
          </Badge>
        )
      }
      activeTab={effectiveTab}
      onTabChange={handleTabChange}
      isAdmin={isStaff}
      visibleAdminTabs={staffTabs}
    >
      {!user ? (
        <div className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : isStaff ? (
        <AdminDashboard
          tab={effectiveTab}
          onTabChange={handleTabChange}
          permissions={permissions}
        />
      ) : (
        <UserDashboard tab={effectiveTab} onTabChange={handleTabChange} />
      )}
    </DashboardShell>
  );
}
