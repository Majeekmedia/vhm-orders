'use client';

/**
 * PWA install prompt.
 *
 * The manifest, icons and service worker make the app installable, but nothing asked
 * the visitor to install it. This shows a small prompt on the public surfaces (the
 * marketing landing, the login/signup pages, the customer pages) and asks the browser
 * to install the app.
 *
 * ## Two paths
 *
 *   - **Native**: when Chromium fires `beforeinstallprompt` we hold it and call
 *     `prompt()` when the visitor taps Install - the browser shows its own dialog.
 *   - **Manual steps**: `beforeinstallprompt` is gated by the browser on engagement
 *     heuristics it can withhold indefinitely, so the prompt is shown regardless and
 *     the Install button falls back to this platform's manual steps (Share -> Add to
 *     Home Screen on iOS, menu -> Install on Android/desktop).
 *
 * ## When it appears
 *
 * On every public visit after a short delay, unless the app is already installed or
 * the visitor dismissed it within `INSTALL_PROMPT_SNOOZE_DAYS`. Rules live in
 * `lib/install-prompt.ts` and are unit-tested.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  INSTALL_PROMPT_DELAY_MS,
  INSTALL_PROMPT_KEY,
  detectInstallPlatform,
  installInstructions,
  isInstalledDisplay,
  isPromptSnoozed,
  shouldShowInstallPrompt,
} from '@/lib/install-prompt';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: readonly string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

type Mode = 'hidden' | 'prompt' | 'manual';

export function InstallPrompt() {
  const pathname = usePathname() ?? '/';
  const [mode, setMode] = useState<Mode>('hidden');
  const deferredEvent = useRef<BeforeInstallPromptEvent | null>(null);
  const pathnameRef = useRef(pathname);
  const platform = useMemo(
    () => (typeof navigator === 'undefined' ? 'desktop' : detectInstallPlatform(navigator.userAgent)),
    [],
  );

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    // Register the service worker so the browser treats the app as installable.
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }

    if (isInstalledDisplay()) return;

    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(INSTALL_PROMPT_KEY);
    } catch {
      // Storage blocked: treat as not dismissed.
    }

    const showOnSurface = () =>
      shouldShowInstallPrompt({
        pathname: pathnameRef.current,
        installedDisplay: isInstalledDisplay(),
        snoozed: isPromptSnoozed(stored),
      });

    let timer: number | undefined;

    // Always show the prompt on a public surface after the delay - no native event
    // needed. If Chromium has offered its dialog by then, the Install button uses it;
    // otherwise it shows manual steps.
    if (showOnSurface()) {
      timer = window.setTimeout(() => {
        setMode(deferredEvent.current ? 'prompt' : 'manual');
      }, INSTALL_PROMPT_DELAY_MS);
    }

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      deferredEvent.current = event as BeforeInstallPromptEvent;
      // If the prompt is already visible in manual mode, upgrade it to the native path.
      setMode((current) => (current === 'manual' ? 'prompt' : current));
    };

    const onInstalled = () => {
      setMode('hidden');
      try {
        window.localStorage.setItem(INSTALL_PROMPT_KEY, String(Date.now()));
      } catch {
        // ignore
      }
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const dismiss = useCallback(() => {
    try {
      window.localStorage.setItem(INSTALL_PROMPT_KEY, String(Date.now()));
    } catch {
      // Storage blocked: the prompt simply shows again next visit.
    }
    setMode('hidden');
  }, []);

  const install = useCallback(async () => {
    const event = deferredEvent.current;
    if (!event) {
      // No native dialog offered: show the manual steps instead.
      setMode('manual');
      return;
    }
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === 'accepted') {
      setMode('hidden');
    } else {
      dismiss();
    }
    deferredEvent.current = null;
  }, [dismiss]);

  if (mode === 'hidden') return null;

  return (
    <div
      role="region"
      aria-label="Install the app"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
        transform: 'translateX(-50%)',
        width: 'min(24rem, calc(100vw - 2rem))',
        zIndex: 80,
        background: '#0e1925',
        color: '#ffffff',
        border: '1px solid rgba(232,207,122,0.55)',
        borderRadius: 14,
        boxShadow: '0 18px 40px rgba(14,25,37,0.32)',
        padding: '0.875rem 1rem',
        display: 'grid',
        gap: '0.625rem',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <img
          src="/icon-192.png"
          alt=""
          width={36}
          height={36}
          style={{ width: '2.25rem', height: '2.25rem', borderRadius: 8, display: 'block' }}
        />
        <div style={{ minWidth: 0 }}>
          <p style={{ margin: 0, fontWeight: 700, fontSize: '0.9375rem', lineHeight: 1.2 }}>
            Install Village Headmaster Orders
          </p>
          <p style={{ margin: '0.125rem 0 0', fontSize: '0.75rem', color: '#cfdfe7' }}>
            Add it to your home screen - opens like an app.
          </p>
        </div>
      </div>

      {mode === 'manual' ? (
        <>
          <p style={{ margin: 0, fontSize: '0.8125rem', color: '#e8cf7a', lineHeight: 1.5 }}>
            {installInstructions(platform)}
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={dismiss}
              className="focus-ring"
              style={{
                padding: '0.5rem 0.875rem',
                background: 'transparent',
                color: '#cfdfe7',
                border: '1px solid rgba(255,255,255,0.28)',
                borderRadius: 8,
                fontSize: '0.8125rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Got it
            </button>
          </div>
        </>
      ) : (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void install()}
            className="focus-ring"
            style={{
              padding: '0.5rem 0.875rem',
              background: '#2f9e6a',
              color: '#ffffff',
              border: 'none',
              borderRadius: 8,
              fontSize: '0.8125rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Install app
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="focus-ring"
            style={{
              padding: '0.5rem 0.875rem',
              background: 'transparent',
              color: '#cfdfe7',
              border: '1px solid rgba(255,255,255,0.28)',
              borderRadius: 8,
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Not now
          </button>
        </div>
      )}
    </div>
  );
}
