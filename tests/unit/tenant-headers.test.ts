import { describe, expect, it } from 'vitest';
import { SURFACE_HEADER, TENANT_HEADER, applyTenantHeaders, readTenantSlug } from '@/lib/tenant-headers';

describe('applyTenantHeaders — strips client-supplied tenant headers', () => {
  it('replaces an inbound tenant header the client forged', () => {
    const inbound = new Headers({ [TENANT_HEADER]: 'some-other-business' });
    const out = applyTenantHeaders(inbound, { slug: 'zema', surface: 'tenant' });
    expect(out.get(TENANT_HEADER)).toBe('zema');
  });

  it('removes an inbound tenant header entirely when the surface has no tenant', () => {
    const inbound = new Headers({ [TENANT_HEADER]: 'some-other-business' });
    const out = applyTenantHeaders(inbound, { surface: 'marketing' });
    expect(out.get(TENANT_HEADER)).toBeNull();
  });

  it('removes an inbound surface header the client forged', () => {
    const inbound = new Headers({ [SURFACE_HEADER]: 'platform' });
    const out = applyTenantHeaders(inbound, { slug: 'zema', surface: 'tenant' });
    expect(out.get(SURFACE_HEADER)).toBe('tenant');
  });

  it('sets the tenant header when a slug is resolved', () => {
    const out = applyTenantHeaders(new Headers(), { slug: 'zema', surface: 'tenant' });
    expect(out.get(TENANT_HEADER)).toBe('zema');
  });

  it('treats an empty slug as no tenant rather than setting an empty header', () => {
    const out = applyTenantHeaders(new Headers(), { slug: '', surface: 'tenant' });
    expect(out.get(TENANT_HEADER)).toBeNull();
  });

  it('preserves unrelated headers', () => {
    const inbound = new Headers({ 'user-agent': 'test-agent', cookie: 'a=b' });
    const out = applyTenantHeaders(inbound, { slug: 'zema', surface: 'tenant' });
    expect(out.get('user-agent')).toBe('test-agent');
    expect(out.get('cookie')).toBe('a=b');
  });

  it('does not mutate the caller-supplied Headers object', () => {
    const inbound = new Headers({ [TENANT_HEADER]: 'forged' });
    applyTenantHeaders(inbound, { slug: 'zema', surface: 'tenant' });
    expect(inbound.get(TENANT_HEADER)).toBe('forged');
  });
});

describe('readTenantSlug', () => {
  it('reads a resolved slug', () => {
    expect(readTenantSlug(new Headers({ [TENANT_HEADER]: 'zema' }))).toBe('zema');
  });

  it('returns null when the header is absent, never a default', () => {
    expect(readTenantSlug(new Headers())).toBeNull();
  });

  it('returns null for an empty header', () => {
    expect(readTenantSlug(new Headers({ [TENANT_HEADER]: '' }))).toBeNull();
  });
});
