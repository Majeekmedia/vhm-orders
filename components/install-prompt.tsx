'use client';

/**
 * PWA install prompt.
 *
 * The manifest, icons and service worker already make the app installable, but nothing
 * asked the visitor to install it. This shows a dismissible prompt on the public
 * surfaces (the marketing landing, the login/signup pages, the customer pages) and asks
 * the browser's own install dialog when the visitor accepts.
 *
 * ## Two browsers, two paths
 *
 *   - **Chromium / Android**: the browser fires `beforeinstallprompt` when the app is
 *     installable. We hold that event and call `prompt()` when the visitor taps Install.
 *   - **iOS Safari**: it never fires that event. There is no install dialog to invoke,
 *     so the prompt shows the manual steps (Share -> Add to Home Screen) instead. That
 *     still satisfies "tell the visitor they can install it".
 *
 * ## When it appears
 *
 * After a short delay (so it never fights the first paint), only on public pages
 * (`isInstallPromptSurface`), never inside the installed app, and not again for
 * `INSTALL_PROMPT_SNOOZE_DAYS` after the visitor dismisses it. The rules are in
 * `lib/install-prompt.ts` and unit-tested there.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  INSTALL_PROMPT_DELAY_MS,
  INSTALL_PROMPT_KEY,
  isInstallPromptSurface,
  isInstalledDisplay,
  isPromptSnoozed,
  shouldShowInstallPrompt,
} from '@/lib/install-prompt';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: readonly string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

type Mode = 'hidden' | 'prompt' | 'ios-instructions';

export function InstallPrompt() {
  const pathname = usePathname() ?? '/';
  const [mode, setMode] = useState<Mode>('hidden');
  const deferredEvent = useRef<BeforeInstallPromptEvent | null>(null);
  const surfaceRef = useRef(isInstallPromptSurface(pathname));

  useEffect(() => {
    surfaceRef.current = isInstallPromptSurface(pathname);
    if (!surfaceRef.current) setMode('hidden');
  }, [pathname]);

  useEffect(() => {
    // 1. Register the service worker so the browser considers the app installable.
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
    if (isPromptSnoozed(stored)) return;

    // iOS Safari never fires beforeinstallprompt, so detect it and show instructions.
    const isIos =
      /iphone|ipad|ipod/i.test(window.navigator.userAgent) &&
      !/crios|fxios/i.test(window.navigator.userAgent);
    const iosStandalone = isInstalledDisplay();

    let timer: number | undefined;

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      deferredEvent.current = event as BeforeInstallPromptEvent;
      if (
        shouldShowInstallPrompt({
          pathname: window.location.pathname,
          installedDisplay: isInstalledDisplay(),
          snoozed: false,
          installAvailable: true,
        })
      ) {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setMode('prompt'), INSTALL_PROMPT_DELAY_MS);
      }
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

    if (isIos && !iosStandalone && surfaceRef.current) {
      timer = window.setTimeout(() => setMode('ios-instructions'), INSTALL_PROMPT_DELAY_MS);
    }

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
    if (!event) return;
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
            {mode === 'ios-instructions'
              ? 'Add it to your home screen for fast one-tap ordering.'
              : 'Add it to your home screen - opens like an app.'}
          </p>
        </div>
      </div>

      {mode === 'ios-instructions' ? (
        <p style={{ margin: 0, fontSize: '0.8125rem', color: '#e8cf7a', lineHeight: 1.5 }}>
          Tap the <strong>Share</strong> button, then <strong>Add to Home Screen</strong>.
        </p>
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

      {mode === 'ios-instructions' && (
        <button
          type="button"
          onClick={dismiss}
          className="focus-ring"
          style={{
            justifySelf: 'start',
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
      )}
    </div>
  );
}
