import { describe, expect, it } from 'vitest';
import { normaliseHost, resolveHost, tenantUrl } from './tenant';

const BASE = 'order.vhm.ng';
const opts = { baseDomain: BASE };

describe('normaliseHost', () => {
  it('lowercases', () => {
    expect(normaliseHost('ZEMA.Order.VHM.NG')).toBe('zema.order.vhm.ng');
  });

  it('strips a port', () => {
    expect(normaliseHost('zema.order.vhm.ng:3000')).toBe('zema.order.vhm.ng');
  });

  it('strips a trailing root dot', () => {
    expect(normaliseHost('zema.order.vhm.ng.')).toBe('zema.order.vhm.ng');
  });

  it('handles an IPv6 literal without mangling it', () => {
    expect(normaliseHost('[::1]:3000')).toBe('[::1]');
  });

  it('returns empty string for null or undefined', () => {
    expect(normaliseHost(null)).toBe('');
    expect(normaliseHost(undefined)).toBe('');
  });
});

describe('resolveHost — tenant resolution', () => {
  it('resolves a valid tenant slug', () => {
    const result = resolveHost('zema.order.vhm.ng', opts);
    expect(result.kind).toBe('tenant');
    expect(result.slug).toBe('zema');
  });

  it('resolves a hyphenated slug', () => {
    expect(resolveHost('joes-bar.order.vhm.ng', opts)).toMatchObject({
      kind: 'tenant',
      slug: 'joes-bar',
    });
  });

  it('resolves a slug containing digits', () => {
    expect(resolveHost('bar21.order.vhm.ng', opts).slug).toBe('bar21');
  });

  it('is case-insensitive', () => {
    expect(resolveHost('ZEMA.ORDER.VHM.NG', opts)).toMatchObject({
      kind: 'tenant',
      slug: 'zema',
    });
  });

  it('ignores a port', () => {
    expect(resolveHost('zema.order.vhm.ng:443', opts).slug).toBe('zema');
  });

  it('resolves the platform console', () => {
    expect(resolveHost('admin.order.vhm.ng', opts).kind).toBe('platform');
  });

  it('resolves marketing hosts', () => {
    expect(resolveHost('villageheadmaster.ng', opts).kind).toBe('marketing');
    expect(resolveHost('www.villageheadmaster.ng', opts).kind).toBe('marketing');
  });

  it('resolves the orders namespace root as marketing, not as unknown', () => {
    // `order.vhm.ng` is this platform's own landing page.
    expect(resolveHost('order.vhm.ng', opts).kind).toBe('marketing');
    expect(resolveHost('www.order.vhm.ng', opts).kind).toBe('marketing');
  });

  it('does NOT claim the company apex domain', () => {
    // `vhm.ng` and `www.vhm.ng` belong to the company landing page, which is live
    // on a different deployment. This app must not serve them, and must not treat
    // them as tenants either.
    expect(resolveHost('vhm.ng', opts).kind).toBe('unknown');
    expect(resolveHost('www.vhm.ng', opts).kind).toBe('unknown');
  });

  it('resolves localhost as marketing so the app is usable without DNS', () => {
    expect(resolveHost('localhost:3000', opts).kind).toBe('marketing');
    expect(resolveHost('127.0.0.1', opts).kind).toBe('marketing');
  });
});

describe('resolveHost — the attacks that must fail', () => {
  it('does NOT resolve a bare base domain to a tenant', () => {
    // `order.vhm.ng` is the platform's own landing page, so it is marketing. The
    // security property under test is that it is never a *tenant* — an empty slug
    // must not resolve to a business.
    const result = resolveHost('order.vhm.ng', opts);
    expect(result.kind).not.toBe('tenant');
    expect(result.slug).toBeUndefined();
    expect(result.kind).toBe('marketing');
  });

  it('does NOT resolve an unrelated domain', () => {
    expect(resolveHost('evil.com', opts).kind).toBe('unknown');
    expect(resolveHost('zema.evil.com', opts).kind).toBe('unknown');
  });

  it('does NOT match a domain that merely ENDS with the base name', () => {
    // The classic suffix-match bug: "evilorder.vhm.ng" contains "order.vhm.ng".
    expect(resolveHost('evilorder.vhm.ng', opts).kind).toBe('unknown');
    expect(resolveHost('notorder.vhm.ng', opts).kind).toBe('unknown');
  });

  it('does NOT resolve a nested subdomain to the outer slug', () => {
    // Must not resolve to "zema" — that would let anyone reach a tenant by
    // prepending a label they control.
    expect(resolveHost('a.zema.order.vhm.ng', opts).kind).toBe('unknown');
    expect(resolveHost('evil.zema.order.vhm.ng', opts).kind).toBe('unknown');
  });

  it('does NOT resolve a reserved infrastructure label as a tenant', () => {
    // Each of these must never be a tenant. `www.order.vhm.ng` is the marketing
    // host's own alias; the rest are unknown. Asserting "not a tenant" rather
    // than a specific kind keeps the test about the security property instead of
    // an implementation detail.
    const hosts = [
      'www.order.vhm.ng', 'api.order.vhm.ng', 'mail.order.vhm.ng',
      'community.order.vhm.ng', 'vhm.order.vhm.ng',
    ];
    for (const h of hosts) {
      const result = resolveHost(h, opts);
      expect(result.kind, `${h} must not be a tenant`).not.toBe('tenant');
      expect(result.slug, `${h} must not yield a slug`).toBeUndefined();
    }
  });

  it('does NOT resolve a structurally invalid slug', () => {
    expect(resolveHost('Zema_Bar.order.vhm.ng', opts).kind).toBe('unknown');
    expect(resolveHost('-zema.order.vhm.ng', opts).kind).toBe('unknown');
    expect(resolveHost('zema-.order.vhm.ng', opts).kind).toBe('unknown');
    expect(resolveHost('ze--ma.order.vhm.ng', opts).kind).toBe('unknown');
    expect(resolveHost('ab.order.vhm.ng', opts).kind).toBe('unknown'); // too short
    expect(resolveHost('123.order.vhm.ng', opts).kind).toBe('unknown'); // numeric only
  });

  it('does NOT resolve an empty or missing host', () => {
    expect(resolveHost('', opts).kind).toBe('unknown');
    expect(resolveHost(null, opts).kind).toBe('unknown');
    expect(resolveHost(undefined, opts).kind).toBe('unknown');
  });

  it('does NOT resolve when no base domain is configured', () => {
    // A misconfigured deployment must fail closed, never guess.
    expect(resolveHost('zema.order.vhm.ng', { baseDomain: '' }).kind).toBe('unknown');
  });

  it('does NOT treat an over-long label as a tenant', () => {
    expect(resolveHost(`${'a'.repeat(41)}.order.vhm.ng`, opts).kind).toBe('unknown');
  });

  it('does not resolve a host with a control character spliced in', () => {
    expect(resolveHost('zema\u0000.order.vhm.ng', opts).kind).toBe('unknown');
  });
});

describe('resolveHost — custom configuration', () => {
  it('honours a custom platform label', () => {
    const custom = { baseDomain: BASE, platformLabel: 'control' };
    expect(resolveHost('control.order.vhm.ng', custom).kind).toBe('platform');
    // "admin" is still reserved as a slug, so it is not a tenant either.
    expect(resolveHost('admin.order.vhm.ng', custom).kind).toBe('unknown');
  });

  it('honours extra marketing hosts', () => {
    const custom = { baseDomain: BASE, marketingHosts: ['vhmorder.com'] };
    expect(resolveHost('vhmorder.com', custom).kind).toBe('marketing');
    // The defaults are replaced, not merged, so vhm.ng no longer matches.
    expect(resolveHost('vhm.ng', custom).kind).toBe('unknown');
  });
});

describe('tenantUrl', () => {
  it('builds a canonical https URL', () => {
    expect(tenantUrl('zema', BASE)).toBe('https://zema.order.vhm.ng/');
  });

  it('appends a path', () => {
    expect(tenantUrl('zema', BASE, 't/abc123')).toBe('https://zema.order.vhm.ng/t/abc123');
  });

  it('does not double the slash', () => {
    expect(tenantUrl('zema', BASE, '/t/abc123')).toBe('https://zema.order.vhm.ng/t/abc123');
  });
});
