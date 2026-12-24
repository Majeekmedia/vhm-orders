import { describe, expect, it } from 'vitest';
import {
  BUSINESS_TYPES,
  checkSignupDecidable,
  validateRejectionReason,
  validateSignupRequest,
} from './signup';

const base = {
  businessName: 'Zema Bistro',
  contactName: 'Ada Obi',
  email: 'Ada@Zema.ng',
  phone: '0803 123 4567',
  businessType: 'restaurant',
  venueTypes: ['restaurant'],
  venueCount: '2',
  message: '',
};

describe('validateSignupRequest (FR-005)', () => {
  it('accepts a complete request and normalises the email', () => {
    const result = validateSignupRequest(base);
    expect(result.valid).toBe(true);
    expect(result.fieldErrors).toEqual({});
    expect(result.values.email).toBe('ada@zema.ng');
    expect(result.values.venueCount).toBe(2);
    expect(result.values.message).toBeNull();
  });

  it('accepts every listed business type', () => {
    for (const type of BUSINESS_TYPES) {
      expect(validateSignupRequest({ ...base, businessType: type }).valid, type).toBe(true);
    }
  });

  it('allows the venue count to be left blank', () => {
    const result = validateSignupRequest({ ...base, venueCount: '' });
    expect(result.valid).toBe(true);
    expect(result.values.venueCount).toBeNull();
  });

  it('reports every missing field at once', () => {
    const result = validateSignupRequest({
      businessName: '',
      contactName: '',
      email: '',
      phone: '',
      businessType: '',
      venueTypes: [],
      venueCount: '',
    });
    expect(result.valid).toBe(false);
    for (const field of ['businessName', 'contactName', 'email', 'phone', 'businessType', 'venueTypes']) {
      expect(result.fieldErrors[field], field).toBeTruthy();
    }
  });

  it('accepts several venue types at once (a compound business)', () => {
    const result = validateSignupRequest({
      ...base,
      venueTypes: ['restaurant', 'bar', 'court', 'hotel'],
    });
    expect(result.valid).toBe(true);
    expect(result.values.venueTypes).toEqual(['restaurant', 'bar', 'hotel', 'court']);
  });

  it('requires at least one venue type to be ticked', () => {
    expect(validateSignupRequest({ ...base, venueTypes: [] }).fieldErrors['venueTypes']).toBeTruthy();
  });

  it('drops unknown venue types instead of failing the whole request', () => {
    const result = validateSignupRequest({ ...base, venueTypes: ['restaurant', 'nightclub'] });
    expect(result.valid).toBe(true);
    expect(result.values.venueTypes).toEqual(['restaurant']);
  });

  it('rejects a malformed email', () => {
    expect(validateSignupRequest({ ...base, email: 'not-an-email' }).fieldErrors['email']).toBeTruthy();
  });

  it('rejects a phone number that is too short or not a number', () => {
    expect(validateSignupRequest({ ...base, phone: '12345' }).fieldErrors['phone']).toBeTruthy();
    expect(validateSignupRequest({ ...base, phone: 'call me' }).fieldErrors['phone']).toBeTruthy();
  });

  it('accepts international phone formats', () => {
    expect(validateSignupRequest({ ...base, phone: '+234 803 123 4567' }).valid).toBe(true);
    expect(validateSignupRequest({ ...base, phone: '(0803) 123-4567' }).valid).toBe(true);
  });

  it('rejects an unknown business type', () => {
    expect(validateSignupRequest({ ...base, businessType: 'nightclub' }).fieldErrors['businessType']).toBeTruthy();
  });

  it('rejects a zero, negative or non-numeric venue count', () => {
    expect(validateSignupRequest({ ...base, venueCount: '0' }).fieldErrors['venueCount']).toBeTruthy();
    expect(validateSignupRequest({ ...base, venueCount: '-3' }).fieldErrors['venueCount']).toBeTruthy();
    expect(validateSignupRequest({ ...base, venueCount: 'two' }).fieldErrors['venueCount']).toBeTruthy();
    expect(validateSignupRequest({ ...base, venueCount: '1.5' }).fieldErrors['venueCount']).toBeTruthy();
  });

  it('rejects an implausibly high venue count', () => {
    expect(validateSignupRequest({ ...base, venueCount: '1001' }).fieldErrors['venueCount']).toBeTruthy();
  });

  it('rejects an over-long message but accepts a blank one', () => {
    expect(validateSignupRequest({ ...base, message: 'x'.repeat(1001) }).fieldErrors['message']).toBeTruthy();
    expect(validateSignupRequest({ ...base, message: '   ' }).valid).toBe(true);
  });
});

describe('signup decisions (FR-006)', () => {
  it('allows a decision only while the request is pending', () => {
    expect(checkSignupDecidable('pending').decidable).toBe(true);
    expect(checkSignupDecidable('approved').decidable).toBe(false);
    expect(checkSignupDecidable('rejected').decidable).toBe(false);
  });

  it('explains why a decided request cannot be decided again', () => {
    expect(checkSignupDecidable('approved').message).toMatch(/already been approved/i);
    expect(checkSignupDecidable('rejected').message).toMatch(/already been rejected/i);
  });

  it('requires a rejection reason of a few characters and trims it', () => {
    expect(validateRejectionReason('').valid).toBe(false);
    expect(validateRejectionReason('   ').valid).toBe(false);
    expect(validateRejectionReason('no').valid).toBe(false);
    const ok = validateRejectionReason('  Not in our service area yet  ');
    expect(ok.valid).toBe(true);
    expect(ok.reason).toBe('Not in our service area yet');
  });

  it('caps the rejection reason length', () => {
    expect(validateRejectionReason('x'.repeat(501)).valid).toBe(false);
  });
});
