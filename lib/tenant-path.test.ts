import { describe, expect, it } from 'vitest';
import {
  RESERVED_PATHS,
  resolvePath,
  tenantPathUrl,
} from '@/lib/tenant';

describe('resolvePath — tenant resolution', () => {
  it('resolves a tenant slug', () => {
    expect(resolvePath('/zema')).toMatchObject({ kind: 'tenant', slug: 'zema', rest: '/' });
  });

  it('resolves a hyphenated slug', () => {
    expect(resolvePath('/joes-bar').slug).toBe('joes-bar');
  });

  it('is case-insensitive', () => {
    expect(resolvePath('/ZEMA').slug).toBe('zema');
  });

  it('ignores a trailing slash', () => {
    expect(resolvePath('/zema/').slug).toBe('zema');
  });

  it('collapses duplicate slashes', () => {
    expect(resolvePath('//zema//t//abc').slug).toBe('zema');
  });

  it('returns the remainder of the path', () => {
    expect(resolvePath('/zema/t/abc123').rest).toBe('/t/abc123');
    expect(resolvePath('/zema/menu/drinks').rest).toBe('/menu/drinks');
  });

  it('resolves the root as marketing', () => {
    expect(resolvePath('/').kind).toBe('marketing');
    expect(resolvePath('').kind).toBe('marketing');
    expect(resolvePath(null).kind).toBe('marketing');
    expect(resolvePath(undefined).kind).toBe('marketing');
  });

  it('resolves /admin as the platform console', () => {
    expect(resolvePath('/admin').kind).toBe('platform');
    expect(resolvePath('/admin/businesses').rest).toBe('/businesses');
  });

  it('rejects a numeric-first-segment slug the same way provisioning does', () => {
    expect(resolvePath('/123').kind).toBe('unknown');
    expect(resolvePath('/24-7').kind).toBe('tenant');
  });
});

describe('resolvePath — the attacks that must fail', () => {
  it('never allows a reserved platform path to become a tenant', () => {
    for (const reserved of RESERVED_PATHS) {
      const result = resolvePath(`/${reserved}`);
      expect(result.kind, `/${reserved} must not be a tenant`).not.toBe('tenant');
      expect(result.slug, `/${reserved} must not yield a slug`).toBeUndefined();
    }
  });

  it('never allows a VHM reserved slug to become a tenant', () => {
    for (const reserved of ['community', 'villageheadmaster', 'vhm', 'orders', 'www']) {
      expect(resolvePath(`/${reserved}`).kind, `/${reserved}`).toBe('unknown');
    }
  });

  it('does not resolve a prefix of a valid slug', () => {
    // The classic prefix-match bug: `/zema-extra` must not resolve to `zema`.
    const result = resolvePath('/zema-extra');
    expect(result.slug).not.toBe('zema');
    expect(result.slug).toBe('zema-extra');
  });

  it('rejects URL-encoded reserved names rather than letting them through', () => {
    // `%61dmin` decodes to `admin`. If validation ran before decoding, this would
    // reach the platform route under a tenant's identity.
    expect(resolvePath('/%61dmin').kind).not.toBe('tenant');
    expect(resolvePath('/%2e%2e/admin').kind).toBe('unknown');
    expect(resolvePath('/ze%6Da').slug).toBe('zema');
  });

  it('rejects path traversal outright', () => {
    expect(resolvePath('/../etc/passwd').kind).toBe('unknown');
    expect(resolvePath('/zema/../../admin').kind).toBe('unknown');
    expect(resolvePath('/zema\\..\\admin').kind).toBe('unknown');
  });

  it('rejects structurally invalid slugs', () => {
    for (const bad of ['/ab', '/-zema', '/zema-', '/ze--ma', '/Zema_Bar', '/zema.bar']) {
      const result = resolvePath(bad);
      expect(result.kind, `${bad}`).not.toBe('tenant');
    }
  });

  it('strips a query string before resolving', () => {
    expect(resolvePath('/zema?utm=twitter').slug).toBe('zema');
  });

  it('strips a hash before resolving', () => {
    expect(resolvePath('/zema#menu').slug).toBe('zema');
  });

  it('does not resolve an over-long segment', () => {
    expect(resolvePath(`/${'a'.repeat(41)}`).kind).toBe('unknown');
  });
});

describe('tenantPathUrl', () => {
  it('builds the canonical path URL', () => {
    expect(tenantPathUrl('zema', 'order.vhm.ng')).toBe('https://order.vhm.ng/zema');
  });

  it('appends a rest path', () => {
    expect(tenantPathUrl('zema', 'order.vhm.ng', '/t/abc')).toBe(
      'https://order.vhm.ng/zema/t/abc',
    );
  });

  it('round-trips with resolvePath', () => {
    const url = tenantPathUrl('joes-bar', 'order.vhm.ng', '/t/tok123');
    const pathname = new URL(url).pathname;
    expect(resolvePath(pathname)).toMatchObject({
      kind: 'tenant',
      slug: 'joes-bar',
      rest: '/t/tok123',
    });
  });
});
