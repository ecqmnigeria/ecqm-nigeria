import { useEffect, useState } from "react";
import { Download, Monitor, Share2, Smartphone, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  canInstallDirectly,
  isIOSSafari,
  isStandalone,
  onInstallAvailability,
  promptInstall,
} from "@/lib/pwaInstall";

/** Mobile Chromium (Chrome, Samsung Internet) — WebAPK-style install. */
function isAndroid(): boolean {
  return typeof navigator !== "undefined" && /Android/.test(navigator.userAgent);
}
const mobile = isAndroid();

/**
 * "Install the app" banner — a pure install button, never instructions.
 *
 * It renders ONLY on browsers where a tap can genuinely trigger the native
 * install dialog (Chromium-based: Chrome, Edge, Samsung Internet on Android
 * and desktop, including the experimental Web Install API). When tapped it
 * opens the real install dialog — no instructions, no fallback dialog.
 *
 * On browsers without a programmatic install API — iOS Safari (no Apple
 * install API), Firefox — the Chromium install button is hidden. iOS Safari
 * instead gets a clearly INFORMATIONAL banner (no button, nothing that
 * pretends to install) pointing at Apple's only path: Share → Add to Home
 * Screen.
 *
 * Hidden when the app already runs standalone or after being dismissed.
 */
export function InstallBanner({ compact = false }: { compact?: boolean }) {
  const [installable, setInstallable] = useState(canInstallDirectly());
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
  // The Chromium install button only exists where a tap can install; the
  // iOS informational banner shows on iOS regardless of captured prompts.
  if (!installable && !ios) return null;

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

  /** Tap = real native install dialog. Nothing else. */
  const handleInstall = async () => {
    const result = await promptInstall();
    if (result === "accepted") {
      toast.success("Installing MTN ECQM — check your home screen.");
      dismiss();
    } else if (result === "dismissed") {
      // User cancelled the native dialog — stop showing the banner (the
      // browser will re-fire the prompt event on a future visit if it
      // still considers the app installable).
      dismiss();
    }
    // "unavailable": event not captured yet — nothing to do; React state
    // updates via onInstallAvailability when/if Chrome fires it.
  };

  const onClose = (
    <button
      type="button"
      onClick={dismiss}
      aria-label="Dismiss install banner"
      className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground cursor-pointer"
    >
      <X className="size-4" />
    </button>
  );

  // iOS: no programmatic install API exists — show an explicitly
  // INFORMATIONAL banner (no install button, nothing that pretends to
  // install) with the one Share-menu path Apple provides.
  if (ios) {
    return (
      <Card className="border-border/60 bg-muted/30">
        <CardContent
          className={compact ? "flex items-start gap-3 p-3" : "flex items-start gap-4 p-4"}
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
            <Smartphone className="size-5 text-foreground/70" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Want MTN ECQM as an iPhone app?</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              In Safari, tap <Share2 className="inline size-3" /> <b>Share</b>
              → <b>Add to Home Screen</b>. It then opens full-screen and can
              send you notifications.
            </p>
          </div>
          {onClose}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-primary/30 bg-primary/5">
      <CardContent
        className={compact ? "flex items-start gap-3 p-3" : "flex items-start gap-4 p-4"}
      >
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/15">
          {mobile ? (
            <Smartphone className="size-5 text-primary" />
          ) : (
            <Monitor className="size-5 text-primary" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Get the MTN ECQM app</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            One tap to install — full-screen app with push notifications.
          </p>
          <Button
            size="sm"
            className="glow-lime-sm mt-3 gap-2"
            onClick={handleInstall}
          >
            <Download className="size-3.5" />
            Install app
          </Button>
        </div>
        {onClose}
      </CardContent>
    </Card>
  );
}
