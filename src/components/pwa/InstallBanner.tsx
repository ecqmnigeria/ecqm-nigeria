import { useEffect, useState } from "react";
import { Smartphone, Share2, Download, X, MoreVertical, Monitor } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  canPromptInstall,
  isIOSSafari,
  isStandalone,
  iosInstallHint,
  onInstallAvailability,
  promptInstall,
} from "@/lib/pwaInstall";

/** Android UA (Chrome, Samsung Internet, Firefox, Edge — all A2HS-capable). */
function isAndroid(): boolean {
  return typeof navigator !== "undefined" && /Android/.test(navigator.userAgent);
}

/** Desktop browser: address-bar/menu install instead of a native prompt chip. */
function isDesktop(): boolean {
  return !isIOSSafari() && !isAndroid();
}

/**
 * "Install the app" awareness banner.
 *
 * Default state is VISIBLE (awareness is the goal): it hides only when the
 * app already runs standalone (installed) or the user dismissed it. What it
 * renders adapts to the platform:
 *  - Chrome/Edge (desktop or Android) with the prompt captured → one-tap
 *    native install dialog;
 *  - other Android browsers → "⋮ menu → Add to Home screen" guidance;
 *  - iOS Safari → Share → "Add to Home Screen" steps (iOS has no prompt);
 *  - desktop without a captured prompt (embeds, Firefox, Safari) →
 *    browser address-bar install icon hint.
 *
 * Dismissal is remembered for 7 days so it doesn't nag on every visit.
 */
export function InstallBanner({ compact = false }: { compact?: boolean }) {
  const [installable, setInstallable] = useState(canPromptInstall());
  const standalone = isStandalone();
  const ios = isIOSSafari();
  const android = isAndroid();
  const [dismissed, setDismissed] = useState(() => {
    try {
      const until = Number(localStorage.getItem("ecqm-install-dismissed") ?? 0);
      return Number.isFinite(until) && Date.now() < until;
    } catch {
      return false;
    }
  });

  useEffect(() => onInstallAvailability(setInstallable), []);

  if (standalone || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(
        "ecqm-install-dismissed",
        String(Date.now() + 7 * 86_400_000),
      );
    } catch {
      // private mode — banner just reappears next visit
    }
  };

  const handleInstall = async () => {
    const result = await promptInstall();
    if (result === "accepted") {
      toast.success("Installing MTN ECQM — check your home screen.");
    } else if (result === "dismissed") {
      dismiss();
    } else {
      // Prompt unavailable (iframe embed, engagement heuristics, etc.) —
      // give the manual path instead of doing nothing.
      toast.info(
        ios
          ? iosInstallHint()
          : "Use your browser's menu (⋮) or the install icon in the address bar to install MTN ECQM.",
      );
    }
  };

  const platformCopy = ios
    ? {
        title: "Install MTN ECQM on your iPhone",
        body: "Add it to your home screen for one-tap access and notifications.",
      }
    : android
      ? {
          title: "Install MTN ECQM as an app",
          body: "Add it to your home screen for one-tap access and notifications.",
        }
      : {
          title: "Install MTN ECQM on this computer",
          body: "Runs in its own window from your taskbar or dock — just like a desktop app.",
        };

  return (
    <Card className="border-primary/30 bg-primary/5">
      <CardContent className={compact ? "flex items-start gap-3 p-3" : "flex items-start gap-4 p-4"}>
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/15">
          {ios || android ? (
            <Smartphone className="size-5 text-primary" />
          ) : (
            <Monitor className="size-5 text-primary" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{platformCopy.title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{platformCopy.body}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {ios ? (
              <span className="inline-flex items-center gap-2 rounded-md border border-border bg-background/60 px-3 py-1.5 text-xs">
                <Share2 className="size-3.5" />
                Tap Share → “Add to Home Screen”
              </span>
            ) : installable ? (
              <Button size="sm" className="glow-lime-sm gap-2" onClick={handleInstall}>
                <Download className="size-3.5" />
                Install app
              </Button>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-md border border-border bg-background/60 px-3 py-1.5 text-xs">
                {android ? (
                  <>
                    <MoreVertical className="size-3.5" />
                    Browser menu (⋮) → “Add to Home screen”
                  </>
                ) : (
                  <>
                    <Download className="size-3.5" />
                    Install icon in your browser's address bar
                  </>
                )}
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss install banner"
          className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <X className="size-4" />
        </button>
      </CardContent>
    </Card>
  );
}
