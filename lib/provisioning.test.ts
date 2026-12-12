import { describe, expect, it } from 'vitest';
import { planProvisioning, validateProvisionInput, type ProvisionBusinessInput } from './provisioning';
import { PRESET_ROLES, REQUIRED_BUSINESS_PERMISSION } from './permissions';

const base: ProvisionBusinessInput = {
  name: 'Zema Global',
  ownerEmail: 'owner@zema.ng',
  ownerName: 'Zema Owner',
  actorId: 'admin-1',
};

describe('validateProvisionInput', () => {
  it('accepts a complete request', () => {
    const result = validateProvisionInput(base);
    expect(result.valid).toBe(true);
    expect(result.slug).toBe('zema-global');
  });

  it('derives a slug from the name when none is given', () => {
    expect(validateProvisionInput({ ...base, name: "Joe's Bar" }).slug).toBe('joes-bar');
  });

  it('uses an explicit slug when provided', () => {
    expect(validateProvisionInput({ ...base, slug: 'village-bar' }).slug).toBe('village-bar');
  });

  it('rejects a reserved slug', () => {
    const result = validateProvisionInput({ ...base, slug: 'admin' });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/reserved/i);
  });

  it('rejects an invalid email', () => {
    const result = validateProvisionInput({ ...base, ownerEmail: 'not-an-email' });
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/email/i);
  });

  it('reports every problem at once rather than stopping at the first', () => {
    const result = validateProvisionInput({
      name: '',
      ownerEmail: 'bad',
      ownerName: '',
      actorId: 'a',
    });
    expect(result.errors.length).toBeGreaterThanOrEqual(3);
  });

  it('rejects a name that cannot produce a valid slug', () => {
    const result = validateProvisionInput({ ...base, name: '###' });
    expect(result.valid).toBe(false);
  });

  it('trims whitespace and lowercases the email', () => {
    const plan = planProvisioning({ ...base, ownerEmail: '  OWNER@ZEMA.NG  ', name: '  Zema  ' });
    const membership = plan.steps.find((s) => s.kind === 'insert_owner_membership');
    expect(membership).toBeDefined();
    if (membership?.kind === 'insert_owner_membership') {
      expect(membership.data.ownerEmail).toBe('owner@zema.ng');
    }
    const business = plan.steps.find((s) => s.kind === 'insert_business');
    if (business?.kind === 'insert_business') {
      expect(business.data.name).toBe('Zema');
    }
  });
});

describe('planProvisioning', () => {
  it('throws rather than returning a partial plan for invalid input', () => {
    expect(() => planProvisioning({ ...base, slug: 'admin' })).toThrow(/Cannot provision/);
  });

  it('emits steps in dependency order: business, roles, permissions, owner, audit', () => {
    const plan = planProvisioning(base);
    expect(plan.steps.map((s) => s.kind)).toEqual([
      'insert_business',
      'insert_roles',
      'insert_role_permissions',
      'insert_owner_membership',
      'audit',
    ]);
  });

  it('creates every preset role', () => {
    const plan = planProvisioning(base);
    const roles = plan.steps.find((s) => s.kind === 'insert_roles');
    expect(roles?.kind).toBe('insert_roles');
    if (roles?.kind === 'insert_roles') {
      expect(roles.roles).toHaveLength(PRESET_ROLES.length);
      expect(roles.roles.map((r) => r.name)).toEqual(PRESET_ROLES.map((r) => r.name));
      expect(roles.roles.every((r) => r.isPreset)).toBe(true);
    }
  });

  it('creates a business in pending status with a path canonical URL', () => {
    const plan = planProvisioning(base);
    const business = plan.steps.find((s) => s.kind === 'insert_business');
    if (business?.kind !== 'insert_business') throw new Error('missing business step');
    expect(business.data.status).toBe('pending');
    expect(business.data.canonical_kind).toBe('path');
    expect(business.data.canonical_host).toBeNull();
    expect(business.data.slug).toBe('zema-global');
  });

  it('defaults timezone and currency but allows overrides', () => {
    const defaulted = planProvisioning(base);
    const override = planProvisioning({ ...base, timezone: 'Europe/London', currency: 'GBP' });
    const get = (p: typeof defaulted) => {
      const s = p.steps.find((x) => x.kind === 'insert_business');
      return s?.kind === 'insert_business' ? s.data : {};
    };
    expect(get(defaulted).timezone).toBe('Africa/Lagos');
    expect(get(defaulted).currency).toBe('NGN');
    expect(get(override).timezone).toBe('Europe/London');
    expect(get(override).currency).toBe('GBP');
  });

  it('includes at least one role holding business.manage', () => {
    // Without this the business cannot be administered at all.
    const plan = planProvisioning(base);
    const perms = plan.steps.find((s) => s.kind === 'insert_role_permissions');
    if (perms?.kind !== 'insert_role_permissions') throw new Error('missing permissions step');
    const holders = Object.values(perms.byRoleName).filter((list) =>
      list.includes(REQUIRED_BUSINESS_PERMISSION),
    );
    expect(holders.length).toBeGreaterThan(0);
  });

  it('copies preset permissions exactly, so the plan cannot drift from the source', () => {
    const plan = planProvisioning(base);
    const perms = plan.steps.find((s) => s.kind === 'insert_role_permissions');
    if (perms?.kind !== 'insert_role_permissions') throw new Error('missing permissions step');
    for (const preset of PRESET_ROLES) {
      expect(perms.byRoleName[preset.name]).toEqual([...preset.permissions]);
    }
  });

  it('records an audit step naming the provisioning action', () => {
    const plan = planProvisioning(base);
    const audit = plan.steps.find((s) => s.kind === 'audit');
    if (audit?.kind !== 'audit') throw new Error('missing audit step');
    expect(audit.action).toBe('business.provisioned');
    expect(audit.detail.slug).toBe('zema-global');
  });
});
