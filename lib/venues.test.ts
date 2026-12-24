import { describe, expect, it } from 'vitest';
import {
  KIND_LABELS,
  VENUE_KINDS,
  SERVICE_POINT_KINDS,
  checkServicePointUsable,
  generateQrToken,
  isWellFormedQrToken,
  nextLabel,
  servicePointUrl,
  validateServicePoint,
  validateVenue,
  venuePageUrl,
  venueQrUrl,
  venueSlugFromName,
} from './venues';

/**
 * Venue slugs (FR-009a).
 *
 * A venue slug is a URL segment and is generated from the venue name when the owner leaves
 * it blank, so "Main Restaurant" must become "main-restaurant" without a stray leading or
 * trailing hyphen, and a name that is all punctuation must still produce something usable.
 */
describe('venue slugs', () => {
  it('derives a slug from the venue name', () => {
    expect(venueSlugFromName('Main Restaurant')).toBe('main-restaurant');
    expect(venueSlugFromName('  Roof Top  ')).toBe('roof-top');
  });

  it('never produces a leading or trailing hyphen', () => {
    expect(venueSlugFromName('---Bar---')).toBe('bar');
  });

  it('falls back to a usable slug when the name has no letters', () => {
    expect(venueSlugFromName('!!!')).toBe('venue');
    expect(venueSlugFromName('')).toBe('venue');
  });

  it('keeps a valid slug the owner typed', () => {
    const result = validateVenue({ name: 'Main Restaurant', kind: 'restaurant', slug: 'grill' });
    expect(result.valid).toBe(true);
    expect(result.slug).toBe('grill');
  });

  it('rejects a slug with capitals or spaces', () => {
    expect(validateVenue({ name: 'Bar', kind: 'bar', slug: 'Main Bar' }).errors['slug']).toBeTruthy();
    expect(validateVenue({ name: 'Bar', kind: 'bar', slug: 'MAIN' }).errors['slug']).toBeTruthy();
  });

  it('rejects a slug that is too short', () => {
    expect(validateVenue({ name: 'Bar', kind: 'bar', slug: 'ab' }).errors['slug']).toBeTruthy();
  });

  it('accepts a cover photo as https or root-relative only', () => {
    const ok = validateVenue({
      name: 'Bar',
      kind: 'bar',
      coverImageUrl: 'https://example.com/bar.jpg',
    });
    expect(ok.valid, JSON.stringify(ok.errors)).toBe(true);
    expect(ok.coverImageUrl).toBe('https://example.com/bar.jpg');

    const bad = validateVenue({
      name: 'Bar',
      kind: 'bar',
      coverImageUrl: 'javascript:alert(1)',
    });
    expect(bad.valid).toBe(false);
    expect(bad.errors['coverImageUrl']).toBeTruthy();
  });

  it('truncates an over-long description instead of failing', () => {
    const result = validateVenue({ name: 'Bar', kind: 'bar', description: 'x'.repeat(400) });
    expect(result.valid).toBe(true);
    expect(result.description.length).toBe(280);
  });

  it('builds the venue page URL under /v/', () => {
    expect(venuePageUrl('zema', 'main-restaurant')).toBe('/zema/v/main-restaurant');
  });
});

/**
 * QR tokens are physical. A sticker that encodes the wrong URL, or a token that can be
 * guessed, is not fixable by a deploy — somebody has to walk the floor replacing
 * stickers. That is why these rules are tested precisely.
 */

describe('QR tokens', () => {
  it('generates a 32-character hex token', () => {
    const token = generateQrToken();
    expect(token).toMatch(/^[0-9a-f]{32}$/);
  });

  it('never repeats', () => {
    const seen = new Set<string>();
    for (let index = 0; index < 300; index += 1) seen.add(generateQrToken());
    // A duplicate here means the generator is not random, and two tables share a QR.
    expect(seen.size).toBe(300);
  });

  it('uses hex only, so a token can be read off a sticker without ambiguity', () => {
    for (let index = 0; index < 50; index += 1) {
      const token = generateQrToken();
      expect(token).toBe(token.toLowerCase());
      expect(/[g-z]/i.test(token)).toBe(false);
    }
  });

  it('accepts a well-formed token and rejects malformed ones', () => {
    expect(isWellFormedQrToken(generateQrToken())).toBe(true);
    for (const bad of ['', 'abc', 'ZZZ', '0'.repeat(31), '0'.repeat(33), 'has-dashes-here']) {
      expect(isWellFormedQrToken(bad), bad).toBe(false);
    }
  });
});

describe('venue QR URL (client decision 2026-12-24)', () => {
  it('encodes the canonical path form with the venue token as the last segment', () => {
    const url = venueQrUrl('zema', 'abc123', 'https://order.vhm.ng');
    expect(url).toBe('https://order.vhm.ng/zema/t/abc123');
  });

  it('never encodes a subdomain, because a printed QR must survive a domain change', () => {
    const url = venueQrUrl('zema', 'abc123', 'https://order.vhm.ng');
    expect(url).not.toContain('zema.order.vhm.ng');
  });

  it('does not double a trailing slash on the base URL', () => {
    expect(venueQrUrl('zema', 'tok', 'https://order.vhm.ng/')).toBe(
      'https://order.vhm.ng/zema/t/tok',
    );
  });

  it('matches the legacy per-table shape so no new URL form is invented', () => {
    // One route, one shape: the venue QR uses the same `/<slug>/t/<token>` path the
    // scanner already serves, so a sticker printed before this change keeps working.
    expect(venueQrUrl('zema', 'abc123', 'https://order.vhm.ng')).toBe(
      servicePointUrl('zema', 'abc123', 'https://order.vhm.ng'),
    );
  });
});

describe('service point URL (legacy per-table sticker)', () => {
  it('uses the canonical path form with the token as the last segment', () => {
    const url = servicePointUrl('zema', 'abc123', 'https://order.vhm.ng');
    expect(url).toBe('https://order.vhm.ng/zema/t/abc123');
  });

  it('never encodes a subdomain, because a printed QR must survive a domain change', () => {
    const url = servicePointUrl('zema', 'abc123', 'https://order.vhm.ng');
    expect(url).not.toContain('zema.order.vhm.ng');
  });

  it('does not double a trailing slash on the base URL', () => {
    // The token here is 'tok', not 't' — `t` is the literal path segment separator, so
    // using it as the token produced `/zema/t/t` and made this look like a code bug.
    expect(servicePointUrl('zema', 'tok', 'https://order.vhm.ng/')).toBe(
      'https://order.vhm.ng/zema/t/tok',
    );
  });
});

describe('venue validation', () => {
  it('accepts a valid venue', () => {
    const result = validateVenue({ name: 'Main Restaurant', kind: 'restaurant' });
    expect(result.valid).toBe(true);
    expect(result.name).toBe('Main Restaurant');
  });

  it('requires a name', () => {
    expect(validateVenue({ name: '  ', kind: 'bar' }).errors['name']).toBeTruthy();
  });

  it('rejects an unknown kind', () => {
    expect(validateVenue({ name: 'Rooftop', kind: 'rooftop' }).errors['kind']).toBeTruthy();
  });

  it('offers exactly the kinds the database enum allows', () => {
    // A mismatch here means the form offers an option the insert will refuse.
    for (const kind of VENUE_KINDS) {
      expect(validateVenue({ name: 'x', kind }).valid, kind).toBe(true);
    }
  });
});

describe('service point validation', () => {
  it('accepts a valid point', () => {
    const result = validateServicePoint({ label: 'Table 4', kind: 'table', capacity: 4 });
    expect(result.valid).toBe(true);
  });

  it('requires a label, because it is what the guest looks for', () => {
    expect(validateServicePoint({ label: '', kind: 'table' }).errors['label']).toBeTruthy();
  });

  it('rejects an unknown kind', () => {
    expect(validateServicePoint({ label: 'T1', kind: 'sofa' }).errors['kind']).toBeTruthy();
  });

  it('accepts every allowed kind', () => {
    for (const kind of SERVICE_POINT_KINDS) {
      expect(validateServicePoint({ label: 'X1', kind }).valid, kind).toBe(true);
    }
  });

  it('rejects a negative or absurd capacity', () => {
    expect(validateServicePoint({ label: 'T1', kind: 'table', capacity: -1 }).errors['capacity']).toBeTruthy();
    expect(validateServicePoint({ label: 'T1', kind: 'table', capacity: 500 }).errors['capacity']).toBeTruthy();
    expect(validateServicePoint({ label: 'T1', kind: 'table', capacity: 2.5 }).errors['capacity']).toBeTruthy();
  });

  it('capacity is optional', () => {
    expect(validateServicePoint({ label: 'T1', kind: 'table' }).valid).toBe(true);
  });

  it('has a human label for every kind, so the UI never prints a raw enum', () => {
    for (const kind of SERVICE_POINT_KINDS) {
      expect(KIND_LABELS[kind]).toBeTruthy();
      expect(KIND_LABELS[kind]).not.toBe(kind);
    }
  });
});

describe('activation (FR-016)', () => {
  it('an inactive point cannot start a session', () => {
    expect(checkServicePointUsable({ status: 'inactive' }, { isActive: true })).toEqual({
      active: false,
      reason: 'inactive',
    });
  });

  it('an active point in an active venue can start a session', () => {
    expect(checkServicePointUsable({ status: 'active' }, { isActive: true })).toEqual({ active: true });
  });

  it('a point in a closed venue cannot start a session, even if the point is active', () => {
    // Closing the bar for the night must stop its tables, not just hide them.
    expect(checkServicePointUsable({ status: 'active' }, { isActive: false })).toEqual({
      active: false,
      reason: 'venue_inactive',
    });
  });

  it('an unknown status is treated as inactive, failing closed', () => {
    expect(checkServicePointUsable({ status: 'weird' }, { isActive: true }).active).toBe(false);
  });
});

describe('nextLabel', () => {
  it('increments a trailing number', () => {
    expect(nextLabel('Table 4')).toBe('Table 5');
    expect(nextLabel('Table 9')).toBe('Table 10');
  });

  it('preserves zero padding', () => {
    expect(nextLabel('Room 08')).toBe('Room 09');
  });

  it('returns null when there is no number to increment', () => {
    // Guessing would produce "Terrace1", which is nobody's label.
    expect(nextLabel('Terrace')).toBeNull();
    expect(nextLabel('')).toBeNull();
  });

  it('handles a bare number', () => {
    expect(nextLabel('7')).toBe('8');
  });
});
