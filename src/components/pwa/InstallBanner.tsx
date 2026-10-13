import { useEffect, useState } from "react";
import {
  Download,
  MoreVertical,
  Monitor,
  Share2,
  Smartphone,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  canPromptInstall,
  isIOSSafari,
  isStandalone,
  onInstallAvailability,
  promptInstall,
} from "@/lib/pwaInstall";

/** Android UA (Chrome, Samsung Internet, Firefox, Edge — all A2HS-capable). */
function isAndroid(): boolean {
  return typeof navigator !== "undefined" && /Android/.test(navigator.userAgent);
}

/**
 * "Install the app" banner with a real install button for every platform.
 *
 * The button is always an actionable install CTA — never a passive hint:
 *  - Chrome/Edge with the prompt captured → opens the native install dialog
 *    (one tap, no instructions needed);
 *  - every other platform (iOS Safari, Firefox, Samsung Internet, desktop
 *    Safari, in-app browsers) → opens a compact step-by-step dialog whose
 *    2–3 taps complete the install natively.
 *
 * Hidden when the app already runs standalone (installed) or after being
 * dismissed (remembered 7 days).
 */
export function InstallBanner({ compact = false }: { compact?: boolean }) {
  const [installable, setInstallable] = useState(canPromptInstall());
  const [showSteps, setShowSteps] = useState(false);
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

  /** Every tap on "Install app" proceeds as far as the platform allows. */
  const handleInstall = async () => {
    const result = await promptInstall();
    if (result === "accepted") {
      toast.success("Installing MTN ECQM — check your home screen.");
    } else if (result === "dismissed") {
      dismiss();
    } else {
      // Native prompt unavailable here (iOS, other browsers, embeds) —
      // walk the user through the few taps that finish the install.
      setShowSteps(true);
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

  const stepIntro = ios
    ? "iOS doesn't allow apps to open the install dialog themselves — finish with these taps:"
    : android
      ? "Finish the install from your browser's menu — it takes three taps:"
      : "Install from the browser toolbar — it takes three clicks:";

  const steps = ios
    ? [
        "Tap the Share button (square with an arrow) at the bottom of Safari.",
        "Scroll and tap “Add to Home Screen”.",
        "Tap Add — MTN ECQM now opens like a native app.",
      ]
    : android
      ? [
          "Open your browser's menu (⋮ at the top right).",
          "Tap “Add to Home screen” or “Install app”.",
          "Tap Install — MTN ECQM is added to your home screen.",
        ]
      : [
          "Look for the install icon in the address bar — a screen with a down-arrow, just right of the URL. If you don't see it, open your browser's menu instead.",
          "Click “Install MTN ECQM”.",
          "Click Install — it runs in its own window from your taskbar or dock.",
        ];

  return (
    <>
      <Card className="border-primary/30 bg-primary/5">
        <CardContent
          className={compact ? "flex items-start gap-3 p-3" : "flex items-start gap-4 p-4"}
        >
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
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button size="sm" className="glow-lime-sm gap-2" onClick={handleInstall}>
                <Download className="size-3.5" />
                Install app
              </Button>
              {!installable && (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  {ios ? (
                    <Share2 className="size-3.5" />
                  ) : android ? (
                    <MoreVertical className="size-3.5" />
                  ) : null}
                  {ios
                    ? "finish with Share → Add to Home Screen"
                    : android
                      ? "finish via the browser menu"
                      : "finish via the address-bar install icon"}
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

      {/* Platform-guided install dialog: the "button path" for platforms
          without a programmatic install prompt. */}
      <Dialog open={showSteps} onOpenChange={setShowSteps}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {ios || android ? (
                <Smartphone className="size-4 text-primary" />
              ) : (
                <Download className="size-4 text-primary" />
              )}
              Two more taps to install
            </DialogTitle>
            <DialogDescription>{stepIntro}</DialogDescription>
          </DialogHeader>
          <ol className="space-y-2.5 text-sm">
            {steps.map((s, i) => (
              <li key={i} className="flex items-start gap-2.5">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[11px] font-bold text-primary">
                  {i + 1}
                </span>
                <span className="text-muted-foreground">{s}</span>
              </li>
            ))}
          </ol>
          {ios && (
            <p className="text-xs text-muted-foreground">
              Tip: once added, launch MTN ECQM from your home screen — it runs
              full-screen and can send push notifications.
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
