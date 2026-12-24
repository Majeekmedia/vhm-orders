import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_SIGNIN_ERROR,
  UNVERIFIED_NOTICE,
  isPlausibleEmail,
  normaliseName,
  normalisePhone,
  validateCustomerSignin,
  validateCustomerSignup,
  verificationStatus,
} from './customer-auth';

describe('customer signup validation', () => {
  it('accepts a complete signup', () => {
    const result = validateCustomerSignup({
      name: 'Ada Lovelace',
      phone: '+2348012345678',
      email: 'Ada@Example.com',
    });
    expect(result.valid).toBe(true);
  });

  it('requires name, phone and email (owner decision)', () => {
    const result = validateCustomerSignup({ name: '', phone: '', email: '' });
    expect(result.valid).toBe(false);
    expect(Object.keys(result.errors).sort()).toEqual(['email', 'name', 'phone']);
  });

  it('refuses a phone that is not digits', () => {
    const result = validateCustomerSignup({ name: 'Ada', phone: 'call me', email: 'a@b.co' });
    expect(result.errors['phone']).toBeDefined();
  });

  it('refuses an implausible email', () => {
    expect(validateCustomerSignup({ name: 'Ada', phone: '08012345678', email: 'ada' }).errors['email']).toBeDefined();
  });

  it('normalises name whitespace and phone separators', () => {
    expect(normaliseName('  Ada   Lovelace  ')).toBe('Ada Lovelace');
    expect(normalisePhone('+234 801-234-5678')).toBe('+2348012345678');
  });
});

describe('customer sign-in validation', () => {
  it('requires both fields', () => {
    const result = validateCustomerSignin({ email: '', password: '' });
    expect(result.valid).toBe(false);
    expect(result.errors['email']).toBeDefined();
    expect(result.errors['password']).toBeDefined();
  });

  it('has one generic failure message so it never confirms an account exists', () => {
    expect(CUSTOMER_SIGNIN_ERROR).toBe('Email or password is incorrect.');
  });
});

describe('verification status', () => {
  it('is unverified until confirmed_at is set', () => {
    expect(verificationStatus(null)).toBe('unverified');
    expect(verificationStatus(undefined)).toBe('unverified');
    expect(verificationStatus('')).toBe('unverified');
  });

  it('is verified once confirmed_at is present', () => {
    expect(verificationStatus('2026-12-24T19:00:00.000Z')).toBe('verified');
  });

  it('the notice tells the customer what to do', () => {
    expect(UNVERIFIED_NOTICE.toLowerCase()).toContain('not verified');
  });
});

describe('isPlausibleEmail', () => {
  it('accepts ordinary addresses and rejects obvious junk', () => {
    expect(isPlausibleEmail('name@example.com')).toBe(true);
    expect(isPlausibleEmail('no-at-sign')).toBe(false);
    expect(isPlausibleEmail('a@b')).toBe(false);
  });
});
