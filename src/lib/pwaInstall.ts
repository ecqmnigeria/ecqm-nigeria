/**
 * PWA install support for Pro-Code Solutions.
 *
 * - Android/desktop Chrome & Edge (and Samsung Internet) show the native
 *   install prompt via `beforeinstallprompt`; we capture it so a button can
 *   trigger it. Chromium 143+ also exposes the experimental Web Install API
 *   (`navigator.install()`), which installs directly without a captured
 *   event; we try it opportunistically.
 * - iOS Safari and Firefox have NO programmatic install API (researched,
 *   current as of 2026) — the install CTA simply is not shown there.
 * - If the app is already running standalone, install UI is not relevant.
 */

interface DeferredPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferredPrompt: DeferredPromptEvent | null = null;
const listeners = new Set<(available: boolean) => void>();

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e as DeferredPromptEvent;
    listeners.forEach((fn) => fn(true));
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    listeners.forEach((fn) => fn(false));
  });
}

/** Is the app currently running as an installed app (no install UI needed)? */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

/**
 * Is this iOS/iPadOS Safari (or another iOS browser without an install
 * API)? Used to show the iOS informational banner — never an install
 * button, since no programmatic install exists on iOS.
 */
export function isIOSSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const iOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && "ontouchend" in document);
  return iOS && !isStandalone();
}

/** Chromium Android/desktop; also Samsung Internet. iOS/Firefox: never. */
export function canPromptInstall(): boolean {
  return deferredPrompt !== null;
}

/** Does this browser support the direct Web Install API (origin trial)? */
export function hasWebInstall(): boolean {
  if (typeof window === "undefined") return false;
  return (
    typeof (window.navigator as Navigator & { install?: unknown }).install ===
    "function"
  );
}

/** Can this browser be made to install directly from a button tap? */
export function canInstallDirectly(): boolean {
  return canPromptInstall() || hasWebInstall();
}

export function onInstallAvailability(fn: (available: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Trigger the install directly — either the captured native dialog or the
 * Web Install API. Returns "accepted" | "dismissed" | "unavailable".
 * (iOS Safari / Firefox: "unavailable" — no install API exists.)
 */
export async function promptInstall(): Promise<
  "accepted" | "dismissed" | "unavailable"
> {
  if (deferredPrompt) {
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    deferredPrompt = null;
    return choice.outcome === "accepted" ? "accepted" : "dismissed";
  }
  const nav = window.navigator as Navigator & { install?: () => Promise<void> };
  if (typeof nav.install === "function") {
    try {
      await nav.install();
      return "accepted";
    } catch {
      return "unavailable";
    }
  }
  return "unavailable";
}
