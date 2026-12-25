import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_SIGNIN_ERROR,
  UNVERIFIED_NOTICE,
  firstNonEmpty,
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
  it('is unverified until the server-side flag is set', () => {
    expect(verificationStatus(false)).toBe('unverified');
  });

  it('is verified once the flag is true', () => {
    expect(verificationStatus(true)).toBe('verified');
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

describe('firstNonEmpty (the blank-phone bug found in the AC-3 browser test)', () => {
  it('skips null, undefined, empty and whitespace-only values', () => {
    expect(firstNonEmpty(null, undefined, '', '  ', '08012345678')).toBe('08012345678');
  });

  it('returns the first real value (the signup phone wins over a blank row)', () => {
    expect(firstNonEmpty('', null, '08012345678', '08099999999')).toBe('08012345678');
  });

  it('returns null when nothing is usable, so the caller can show a dash', () => {
    expect(firstNonEmpty(null, undefined, '', '   ')).toBeNull();
  });

  it('the display name falls back from a blank business record to the signup name', () => {
    expect(firstNonEmpty('', 'Third Customer') ?? '\u2014').toBe('Third Customer');
    expect(firstNonEmpty('', null) ?? '\u2014').toBe('\u2014');
  });
});
