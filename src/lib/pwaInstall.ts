/**
 * PWA install support for MTN ECQM.
 *
 * - Android/desktop Chrome shows the native install prompt via
 *   `beforeinstallprompt`; we capture it so a button can trigger it.
 * - iOS Safari never fires that event — users must use Share →
 *   "Add to Home Screen", so we surface step-by-step instructions instead.
 * - If the app is already running standalone, UI is hidden entirely.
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

/** iOS (Safari) has no programmatic install — show A2HS instructions. */
export function isIOSSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const iOS = /iPad|iPhone|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && "ontouchend" in document);
  return iOS && !isStandalone();
}

/** Chrome/Edge desktop or Android: the native prompt can be triggered. */
export function canPromptInstall(): boolean {
  return deferredPrompt !== null;
}

export function onInstallAvailability(fn: (available: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Trigger the native install dialog. Returns "accepted" | "dismissed" |
 * "unavailable" (event not captured — e.g. iOS, already installed, or
 * opened inside an embed that suppresses the prompt).
 */
export async function promptInstall(): Promise<
  "accepted" | "dismissed" | "unavailable"
> {
  if (!deferredPrompt) return "unavailable";
  await deferredPrompt.prompt();
  const choice = await deferredPrompt.userChoice;
  deferredPrompt = null;
  return choice.outcome === "accepted" ? "accepted" : "dismissed";
}

/** Short, platform-specific guidance string for iOS users. */
export function iosInstallHint(): string {
  return "Tap the Share button, then choose \"Add to Home Screen\" to install MTN ECQM as an app.";
}
