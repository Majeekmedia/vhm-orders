/**
 * PWA install prompt - pure rules (FR: installable app).
 *
 * The prompt is a client component; these are the decisions it makes, kept pure so
 * they can be tested without a browser:
 *
 *   - when the prompt should be shown (every public visit, unless the app is already
 *     installed or the visitor dismissed it recently),
 *   - what install instructions to show when the browser will not offer a native
 *     install dialog.
 *
 * ## Why "always", not only when `beforeinstallprompt` fires
 *
 * The browser's `beforeinstallprompt` event (which lets a page trigger the native
 * install dialog) is gated on engagement heuristics a site cannot control - it can be
 * withheld indefinitely. The owner asked that the prompt "always pops up ... especially
 * in the landing page and login pages". So the prompt is shown on every public visit
 * regardless; where the native dialog is offered the button installs directly, and
 * where it is not the prompt gives that platform's manual steps.
 *
 * ## When it is NOT shown
 *
 *   - Inside the installed app (display-mode: standalone).
 *   - After the visitor dismisses it, for `INSTALL_PROMPT_SNOOZE_DAYS` - a prompt that
 *     reappears on every page view would be water-torture. Clearing site data or a new
 *     device shows it again.
 *   - On the console, admin and API surfaces.
 */

export const INSTALL_PROMPT_KEY = 'vhm_install_prompt_dismissed_at';
export const INSTALL_PROMPT_SNOOZE_DAYS = 7;
/** How long after page load the prompt slides in, so it never fights the first paint. */
export const INSTALL_PROMPT_DELAY_MS = 3500;

export type InstallPlatform = 'ios' | 'android' | 'desktop';

/** Is the app already running as an installed app (standalone display mode)? */
export function isInstalledDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const standalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  // iOS Safari uses a non-standard property on navigator when launched from the home screen.
  const iosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return standalone || iosStandalone;
}

/** Is this a page where the prompt is allowed? Landing and auth only, never /console. */
export function isInstallPromptSurface(pathname: string): boolean {
  if (pathname.startsWith('/console') || pathname.startsWith('/admin') || pathname.startsWith('/api')) {
    return false;
  }
  return true;
}

/**
 * Has the visitor dismissed the prompt recently?
 *
 * A missing or unparseable value means "not dismissed". A timestamp in the future (clock
 * change) is also treated as not dismissed rather than snoozing for ever.
 */
export function isPromptSnoozed(storedValue: string | null, now: Date = new Date()): boolean {
  if (storedValue === null || storedValue.trim() === '') return false;
  const dismissedAt = new Date(Number(storedValue));
  if (Number.isNaN(dismissedAt.getTime())) return false;
  if (dismissedAt.getTime() > now.getTime()) return false;
  const elapsedMs = now.getTime() - dismissedAt.getTime();
  return elapsedMs < INSTALL_PROMPT_SNOOZE_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * Should the prompt be shown?
 *
 * Deliberately does NOT require a native install event: the prompt appears on every
 * public visit unless the app is already installed or the visitor dismissed it.
 */
export function shouldShowInstallPrompt(args: {
  readonly pathname: string;
  readonly installedDisplay: boolean;
  readonly snoozed: boolean;
}): boolean {
  if (args.installedDisplay) return false;
  if (args.snoozed) return false;
  return isInstallPromptSurface(args.pathname);
}

/** Which platform's manual install steps to show when there is no native dialog. */
export function detectInstallPlatform(userAgent: string): InstallPlatform {
  if (/iphone|ipad|ipod/i.test(userAgent)) return 'ios';
  if (/android/i.test(userAgent)) return 'android';
  return 'desktop';
}

/** The manual steps for a platform, shown when the browser did not offer the dialog. */
export function installInstructions(platform: InstallPlatform): string {
  if (platform === 'ios') {
    return 'Tap the Share button (the square with an arrow), then choose "Add to Home Screen".';
  }
  if (platform === 'android') {
    return 'Open the browser menu (three dots) and choose "Install app" or "Add to Home screen".';
  }
  return 'Click the install icon in the address bar, or open the browser menu and choose "Install".';
}
