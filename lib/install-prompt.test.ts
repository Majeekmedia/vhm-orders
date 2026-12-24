import { describe, expect, it } from 'vitest';
import {
  INSTALL_PROMPT_SNOOZE_DAYS,
  isInstallPromptSurface,
  isPromptSnoozed,
  shouldShowInstallPrompt,
} from './install-prompt';

const NOW = new Date('2026-12-24T12:00:00.000Z');

describe('install prompt surface', () => {
  it('is allowed on landing and auth pages', () => {
    expect(isInstallPromptSurface('/')).toBe(true);
    expect(isInstallPromptSurface('/login')).toBe(true);
    expect(isInstallPromptSurface('/signup')).toBe(true);
    expect(isInstallPromptSurface('/account/signin')).toBe(true);
    expect(isInstallPromptSurface('/zema')).toBe(true);
  });

  it('is not shown inside the console, admin or api surfaces', () => {
    expect(isInstallPromptSurface('/console')).toBe(false);
    expect(isInstallPromptSurface('/console/orders')).toBe(false);
    expect(isInstallPromptSurface('/admin')).toBe(false);
    expect(isInstallPromptSurface('/api/health')).toBe(false);
  });
});

describe('snooze', () => {
  it('is not snoozed with no stored value or junk', () => {
    expect(isPromptSnoozed(null, NOW)).toBe(false);
    expect(isPromptSnoozed('', NOW)).toBe(false);
    expect(isPromptSnoozed('not-a-number', NOW)).toBe(false);
  });

  it('is snoozed for the configured days after a dismissal', () => {
    const oneDayAgo = String(NOW.getTime() - 24 * 60 * 60 * 1000);
    expect(isPromptSnoozed(oneDayAgo, NOW)).toBe(true);
    const justOver = String(NOW.getTime() - (INSTALL_PROMPT_SNOOZE_DAYS * 24 * 60 * 60 * 1000 + 1));
    expect(isPromptSnoozed(justOver, NOW)).toBe(false);
  });

  it('treats a future timestamp as not snoozed (clock change)', () => {
    expect(isPromptSnoozed(String(NOW.getTime() + 60_000), NOW)).toBe(false);
  });
});

describe('shouldShowInstallPrompt', () => {
  const base = {
    pathname: '/',
    installedDisplay: false,
    snoozed: false,
    installAvailable: true,
  };

  it('shows on the landing page when install is available and not dismissed', () => {
    expect(shouldShowInstallPrompt(base)).toBe(true);
  });

  it('never shows when the app is already installed', () => {
    expect(shouldShowInstallPrompt({ ...base, installedDisplay: true })).toBe(false);
  });

  it('does not show before the browser says install is possible', () => {
    expect(shouldShowInstallPrompt({ ...base, installAvailable: false })).toBe(false);
  });

  it('does not show when snoozed', () => {
    expect(shouldShowInstallPrompt({ ...base, snoozed: true })).toBe(false);
  });

  it('does not show on the console', () => {
    expect(shouldShowInstallPrompt({ ...base, pathname: '/console/orders' })).toBe(false);
  });
});
