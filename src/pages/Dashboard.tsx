import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { UserDashboard } from "@/components/dashboard/UserDashboard";
import { AdminDashboard } from "@/components/dashboard/AdminDashboard";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Loader2 } from "lucide-react";

export default function Dashboard() {
  const { user, isLoading } = useAuth();
  const [tab, setTab] = useState("charge");
  const claimFirstAdmin = useMutation(api.roleBootstrap.claimFirstAdmin);
  const ensureBootstrap = useMutation(api.roleBootstrap.ensureBootstrap);

  // Bootstrap: first signed-in non-anonymous user becomes the operator/admin;
  // settings row + default bays are provisioned on first load.
  useEffect(() => {
    if (!isLoading && user && !user.isAnonymous) {
      claimFirstAdmin({}).catch(() => undefined);
      ensureBootstrap({}).catch(() => undefined);
    }
  }, [isLoading, user, claimFirstAdmin, ensureBootstrap]);

  const role = user?.role;
  const isAdmin = role === "admin";
  // First-run provisioning is in flight; show it as a badge but never block
  // the dashboards on it. If the bootstrap mutation errors (caught below), a
  // role-less user just sees the user dashboard with a "member" badge instead
  // of hanging on "Preparing your workspace…" forever.
  const bootstrapPending =
    !isLoading && user && !user.isAnonymous && role === undefined;
  const displayName = user?.name?.trim() || user?.email || "";

  const handleTabChange = (id: string) => setTab(id);

  return (
    <DashboardShell
      title={isAdmin ? "Voltline · Station control" : "Voltline · Charge booking"}
      subtitle={
        isAdmin
          ? displayName
            ? `${displayName} · Live bays, queue and analytics`
            : "Live bays, queue and analytics"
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
      activeTab={tab}
      onTabChange={handleTabChange}
      isAdmin={isAdmin}
    >
      {!user ? (
        <div className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : isAdmin ? (
        <AdminDashboard tab={tab} onTabChange={handleTabChange} />
      ) : (
        <UserDashboard tab={tab} onTabChange={handleTabChange} />
      )}
    </DashboardShell>
  );
}
