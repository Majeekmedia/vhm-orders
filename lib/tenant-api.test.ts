import { describe, expect, it } from 'vitest';
import { resolvePath } from './tenant';

/**
 * API routes must be a surface of their own.
 *
 * `api` is reserved so no tenant can claim it, which means path resolution would
 * otherwise return `unknown` and 404 every handler. That is not a cosmetic bug:
 * `/api/health` is how a deploy is verified, and the Paystack webhook will live
 * under the same prefix — a webhook that 404s is a payment that never confirms.
 *
 * Found in production by a test that could not reach `/api/health`.
 */
describe('api surface routing', () => {
  it('routes /api as the api surface, never a tenant', () => {
    const result = resolvePath('/api/health');
    expect(result.kind).toBe('api');
    expect(result.slug).toBeUndefined();
  });

  it('preserves the api sub-path', () => {
    expect(resolvePath('/api/health').rest).toBe('/health');
    expect(resolvePath('/api/webhooks/paystack').rest).toBe('/webhooks/paystack');
  });

  it('does not resolve a tenant from an api path', () => {
    // An API handler must read the tenant from the session. A caller choosing the
    // tenant by choosing a URL would be a cross-tenant hole.
    expect(resolvePath('/api/zema').slug).toBeUndefined();
  });

  it('still refuses a business slug that merely contains "api"', () => {
    expect(resolvePath('/apiary-bar').kind).toBe('tenant');
    expect(resolvePath('/apiary-bar').slug).toBe('apiary-bar');
  });

  it('routes /api even without a sub-path', () => {
    expect(resolvePath('/api').kind).toBe('api');
  });
});
