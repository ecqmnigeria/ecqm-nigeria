import {
  Bell,
  CalendarClock,
  Cog,
  LogOut,
  ReceiptText,
  User,
  Wallet,
  Zap,
} from "lucide-react";
import { useNavigate } from "react-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import type { ReactNode } from "react";

/** Mobile tab bar entries mirror the in-page tab ids of both dashboards. */
const USER_TABS = [
  { id: "charge", label: "Charge", icon: Zap },
  { id: "bookings", label: "Activity", icon: CalendarClock },
  { id: "wallet", label: "Wallet", icon: Wallet },
  { id: "profile", label: "Profile", icon: User },
] as const;

const ADMIN_TABS = [
  { id: "live", label: "Live", icon: Zap },
  { id: "analytics", label: "Stats", icon: CalendarClock },
  { id: "users", label: "People", icon: User },
  { id: "payments", label: "Payments", icon: ReceiptText },
  { id: "settings", label: "Setup", icon: Cog },
] as const;

export function DashboardShell({
  title,
  subtitle,
  actions,
  children,
  activeTab,
  onTabChange,
  isAdmin = false,
  visibleAdminTabs,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  activeTab?: string;
  onTabChange?: (id: string) => void;
  isAdmin?: boolean;
  /** Control tabs this role may open. Omitted = all of them. */
  visibleAdminTabs?: string[];
}) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const unread = useQuery(api.notifications.unreadCount) ?? 0;
  const adminTabs = visibleAdminTabs
    ? ADMIN_TABS.filter((t) => visibleAdminTabs.includes(t.id))
    : ADMIN_TABS;
  const tabs = isAdmin ? adminTabs : USER_TABS;

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground glow-lime-sm">
              <Zap className="size-4" strokeWidth={2.5} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold leading-tight">{title}</p>
              {subtitle && (
                <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {actions}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
                  <Bell className="size-4" />
                  {unread > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
                      {unread > 9 ? "9+" : unread}
                    </span>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 p-2">
                <NotificationMenu />
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={handleSignOut}
            >
              <LogOut className="size-4" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">{children}</main>
      <footer className="pb-20 text-center text-xs text-muted-foreground sm:pb-6">
        Signed in{user?.email ? ` as ${user.email}` : ""}
      </footer>

      {/* App-style bottom tab bar (mobile only) */}
      {onTabChange && (
        <nav
          aria-label="Primary"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border/60 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md sm:hidden"
        >
          <div
            className="grid"
            style={{
              gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`,
            }}
          >
            {tabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => onTabChange(t.id)}
                  className={`flex min-h-[56px] flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium transition-colors ${
                    active ? "text-primary" : "text-muted-foreground"
                  }`}
                >
                  <t.icon className="size-5" strokeWidth={active ? 2.5 : 2} />
                  {t.label}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}

interface NotificationRow {
  _id: string;
  notificationType: string;
  readAt: number | undefined;
  payload: unknown;
}

function NotificationMenu() {
  const history = useQuery(api.notifications.myHistory, { limit: 10 });
  const markRead = useMutation(api.notifications.markRead);
  const rows = (history ?? []) as NotificationRow[];

  const titleOf = (p: unknown) =>
    typeof (p as { title?: unknown })?.title === "string"
      ? ((p as { title: string }).title as string)
      : "Notification";
  const bodyOf = (p: unknown) =>
    typeof (p as { message?: unknown })?.message === "string"
      ? ((p as { message: string }).message as string)
      : "";

  return (
    <div>
      <div className="mb-2 flex items-center justify-between px-1">
        <p className="text-xs font-semibold text-muted-foreground">Notifications</p>
        {rows.some((r) => !r.readAt) && (
          <button
            className="text-xs font-medium text-primary hover:underline"
            onClick={() => markRead({ ids: rows.map((r) => r._id as never) })}
          >
            Mark all read
          </button>
        )}
      </div>
      {history === undefined ? (
        <p className="px-1 py-3 text-xs text-muted-foreground">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="px-1 py-3 text-xs text-muted-foreground">
          No notifications yet. Booking updates will show up here.
        </p>
      ) : (
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {rows.map((n) => (
            <div
              key={n._id}
              className={`rounded-md px-2 py-2 ${n.readAt ? "opacity-60" : "bg-primary/5"}`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-semibold">{titleOf(n.payload)}</p>
                <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px]">
                  {n.notificationType.replace(/_/g, " ")}
                </Badge>
              </div>
              <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                {bodyOf(n.payload)}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
