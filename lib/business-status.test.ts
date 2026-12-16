import { describe, expect, it } from 'vitest';
import {
  isAllowedStatusTransition,
  nextStatusAction,
  statusTransitionAction,
  storefrontBlockReason,
  type BusinessStatus,
} from './business-status';

describe('business lifecycle (FR-003, FR-001)', () => {
  it('each status offers exactly one action', () => {
    expect(nextStatusAction('pending')).toBe('active');
    expect(nextStatusAction('active')).toBe('suspended');
    expect(nextStatusAction('suspended')).toBe('active');
  });

  it('allows activate and reactivate but never returns to pending', () => {
    expect(isAllowedStatusTransition('pending', 'active')).toBe(true);
    expect(isAllowedStatusTransition('suspended', 'active')).toBe(true);
    for (const from of ['pending', 'active', 'suspended'] as BusinessStatus[]) {
      expect(isAllowedStatusTransition(from, 'pending' as never)).toBe(false);
    }
  });

  it('refuses to suspend a business that was never live', () => {
    expect(isAllowedStatusTransition('pending', 'suspended')).toBe(false);
    expect(isAllowedStatusTransition('active', 'suspended')).toBe(true);
  });

  it('names the audit action for each transition', () => {
    expect(statusTransitionAction('pending', 'active')).toBe('business.activate');
    expect(statusTransitionAction('active', 'suspended')).toBe('business.suspend');
    expect(statusTransitionAction('suspended', 'active')).toBe('business.reactivate');
  });

  it('only an active business serves a storefront (FR-003)', () => {
    expect(storefrontBlockReason('active')).toBeNull();
    expect(storefrontBlockReason('suspended')).toBe('suspended');
    expect(storefrontBlockReason('pending')).toBe('pending');
  });
});
