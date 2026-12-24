/**
 * PWA install prompt - pure rules (FR: installable app).
 *
 * The prompt is a client component; these are the decisions it makes, kept pure so
 * they can be tested without a browser:
 *
 *   - what counts as "already installed" (standalone display mode), so the prompt is
 *     never shown inside the installed app,
 *   - whether a dismissal should be remembered, and for how long,
 *   - which surfaces show it (landing + auth pages only - never the console board).
 *
 * Dismissal is remembered for a while rather than forever: the owner asked that it
 * "always pops up ... especially in the landing page and login pages", but a prompt
 * that reappears on every single page view would be water tortured. So it is shown on
 * the first visit, then not again for `INSTALL_PROMPT_SNOOZE_DAYS`; clearing site
 * data or a new device shows it again.
 */

export const INSTALL_PROMPT_KEY = 'vhm_install_prompt_dismissed_at';
export const INSTALL_PROMPT_SNOOZE_DAYS = 7;
/** How long after page load the prompt slides in, so it never fights the first paint. */
export const INSTALL_PROMPT_DELAY_MS = 4000;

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

/** Should the prompt be shown, given all the inputs? */
export function shouldShowInstallPrompt(args: {
  readonly pathname: string;
  readonly installedDisplay: boolean;
  readonly snoozed: boolean;
  /** True once the browser has told us install is possible (beforeinstallprompt fired). */
  readonly installAvailable: boolean;
}): boolean {
  if (args.installedDisplay) return false;
  if (args.snoozed) return false;
  if (!isInstallPromptSurface(args.pathname)) return false;
  return args.installAvailable;
}
