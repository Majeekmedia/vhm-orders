import { describe, expect, it } from 'vitest';
import {
  CONSOLE_LEGACY_PATHS,
  CONSOLE_PATHS,
  RESERVED_PATHS,
  resolvePath,
} from './tenant';

describe('console surface routing', () => {
  it('routes /console as the owner console, not a tenant', () => {
    const result = resolvePath('/console');
    expect(result.kind).toBe('console');
    expect(result.slug).toBeUndefined();
  });

  it('preserves the console sub-path', () => {
    expect(resolvePath('/console/menu').rest).toBe('/menu');
    expect(resolvePath('/console/staff').rest).toBe('/staff');
    expect(resolvePath('/console/wallet').rest).toBe('/wallet');
  });

  it('keeps /admin as the PLATFORM console, separate from /console', () => {
    // These must never merge: /admin is cross-tenant for VHM staff, /console is
    // tenant-scoped for a business. A shared route is one guard away from a breach.
    expect(resolvePath('/admin').kind).toBe('platform');
    expect(resolvePath('/console').kind).toBe('console');
    expect(resolvePath('/admin').kind).not.toBe(resolvePath('/console').kind);
  });

  it('does not let a tenant claim any console path', () => {
    for (const path of CONSOLE_PATHS) {
      expect(resolvePath(`/${path}`).kind, `/${path}`).not.toBe('tenant');
      expect(RESERVED_PATHS, `/${path} must be reserved`).toContain(path);
    }
  });

  it('does not let a tenant claim a legacy console path', () => {
    for (const path of CONSOLE_LEGACY_PATHS) {
      expect(resolvePath(`/${path}`).kind, `/${path}`).not.toBe('tenant');
      expect(RESERVED_PATHS, `/${path} must be reserved`).toContain(path);
    }
  });

  it('reserves every console path', () => {
    for (const path of CONSOLE_PATHS) {
      expect(RESERVED_PATHS).toContain(path);
    }
  });

  it('still resolves a business whose slug merely CONTAINS "console"', () => {
    // `consoles-r-us` is a legitimate business name; only the exact segment is
    // reserved. Prefix matching here would be a bug that blocks a real customer.
    expect(resolvePath('/consoles-r-us').kind).toBe('tenant');
    expect(resolvePath('/console-plus').slug).toBe('console-plus');
  });
});
