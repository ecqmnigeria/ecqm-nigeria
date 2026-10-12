import { useEffect, useState } from "react";
import { Smartphone, Share2, Download, X } from "lucide-react";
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

/**
 * "Install the app" awareness banner.
 *
 * Shown only when it makes sense:
 *  - hidden entirely when the app already runs standalone (installed), or
 *    when the visitor is on a non-mobile platform without a captured
 *    prompt (desktop users can still install via the browser chrome, and
 *    the banner avoids nagging them mid-task);
 *  - Android/desktop Chromium: one tap opens the native install dialog;
 *  - iOS Safari (no native prompt): step-by-step Add to Home Screen hint.
 *
 * Dismissal is remembered for 7 days so it doesn't nag on every visit.
 */
export function InstallBanner({ compact = false }: { compact?: boolean }) {
  const [installable, setInstallable] = useState(canPromptInstall());
  const standalone = isStandalone();
  const ios = isIOSSafari();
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
  // Wait for a captured prompt on desktop; iOS gets instructions regardless.
  if (!ios && !installable) return null;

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
      toast.info(iosInstallHint());
    }
  };

  return (
    <Card className="border-primary/30 bg-primary/5">
      <CardContent className={compact ? "flex items-start gap-3 p-3" : "flex items-start gap-4 p-4"}>
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/15">
          <Smartphone className="size-5 text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Install MTN ECQM as an app</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {ios
              ? "Add MTN ECQM to your iPhone's home screen for one-tap access and notifications."
              : "Add MTN ECQM to your home screen for one-tap access, offline shell and notifications."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {ios ? (
              <span className="inline-flex items-center gap-2 rounded-md border border-border bg-background/60 px-3 py-1.5 text-xs">
                <Share2 className="size-3.5" />
                Tap Share → “Add to Home Screen”
              </span>
            ) : (
              <Button size="sm" className="glow-lime-sm gap-2" onClick={handleInstall}>
                <Download className="size-3.5" />
                Install app
              </Button>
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
