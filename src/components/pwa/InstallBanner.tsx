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

/** Runs in an iframe/embed (e.g. the Freebuff preview)? Blockable, so try. */
function isEmbedded(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true; // cross-origin access failure ⇒ definitely framed
  }
}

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
 *
 * In an embedded preview (iframe, most likely the Freebuff preview env) no
 * browser can offer the prompt API, so the banner keeps the REAL install
 * button visible there (clearly annotated as preview) — tap falls back to an
 * explanatory toast — so the button looks the same on desktop and mobile
 * previews.
 */
export function InstallBanner({ compact = false }: { compact?: boolean }) {
  const [installable, setInstallable] = useState(canInstallDirectly());
  const standalone = isStandalone();
  const ios = isIOSSafari();
  const embedded = isEmbedded();
  const [dismissed, setDismissed] = useState(() => {
    try {
      // v2: explicit-close only. The old v1 key recorded 7-day dismissals
      // when users merely CANCELLED the native dialog — those stale entries
      // wrongly hid the button, so v1 is ignored and removed.
      localStorage.removeItem("ecqm-install-dismissed");
      const until = Number(localStorage.getItem("ecqm-install-dismissed-v2") ?? 0);
      return Number.isFinite(until) && Date.now() < until;
    } catch {
      return false;
    }
  });

  useEffect(() => onInstallAvailability(setInstallable), []);

  if (standalone || dismissed) return null;
  // The Chromium install button only exists where a tap can install; the
  // iOS informational banner shows on iOS regardless of captured prompts;
  // in an embed the PREVIEW note keeps the surface visible.
  if (!installable && !ios && !embedded) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      // Only ever written by the explicit X close — never by cancelling the
      // native install dialog.
      localStorage.setItem(
        "ecqm-install-dismissed-v2",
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
      toast.success("Installing Pro-Code Solutions — check your home screen.");
      dismiss();
    } else if (result === "dismissed") {
      // User cancelled the native dialog. Deliberately NOT recording a
      // dismissal: a moment of hesitation shouldn't hide the button for a
      // week. The banner simply stays; Chrome re-fires `beforeinstallprompt`
      // on the next page load, restoring one-tap install.
      toast.info("No worries — you can install anytime from this button.");
    } else {
      // "unavailable": either the prompt event hasn't fired yet (embedded
      // preview iframe — browsers never fire it there), or the captured
      // prompt was consumed by a previous tap (e.g. user cancelled; Chrome
      // re-fires on the next visit). Say which, instead of silently
      // doing nothing.
      toast.info(
        embedded
          ? "Install works on the live Pro-Code Solutions domain — this preview runs in an embedded frame, where browsers never offer the native install dialog."
          : "Install isn't ready right now — refresh the page, it will be available again in a moment.",
      );
    }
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

  // Embedded preview: browsers can't offer the prompt API inside an iframe,
  // but the surface deliberately keeps the REAL button visible (with a
  // "preview" annotation) so it still looks and feels like the live banner.
  // Tap here: if no native dialog appears, a toast explains why.
  if (embedded && !ios) {
    return (
      <Card className="border-dashed border-primary/30 bg-primary/5">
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
            <p className="text-sm font-semibold">Get the Pro-Code Solutions app</p>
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
            <p className="mt-2 text-[11px] text-muted-foreground/70">
              Preview — the native install dialog only opens on your live
              domain, outside this embedded preview. This is how the button
              will look there.
            </p>
          </div>
          {onClose}
        </CardContent>
      </Card>
    );
  }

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
            <p className="text-sm font-semibold">Want Pro-Code Solutions as an iPhone app?</p>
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
          <p className="text-sm font-semibold">Get the Pro-Code Solutions app</p>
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
