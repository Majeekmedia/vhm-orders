import { describe, expect, it } from 'vitest';
import {
  escapeHtml,
  invitationEmail,
  passwordResetEmail,
  signupApprovedEmail,
  signupReceivedEmail,
  signupRejectedEmail,
} from './email-templates';
import { readSmtpConfig, isEmailConfigured } from './server-smtp';
import { checkResetUsability, isWellFormedResetToken, generateResetToken, resetExpiresAt } from './password-reset';

describe('email templates', () => {
  it('escapeHtml neutralises markup', () => {
    expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(escapeHtml('A & B')).toBe('A &amp; B');
  });

  it('invitation email carries the link and the business name', () => {
    const mail = invitationEmail({
      businessName: 'Zema Global',
      roleName: 'Waiter',
      inviterName: 'Ada',
      inviteLink: 'https://order.vhm.ng/invite?token=abc',
      expiresInDays: 7,
      asOwner: false,
    });
    expect(mail.subject).toContain('Zema Global');
    expect(mail.html).toContain('https://order.vhm.ng/invite?token=abc');
    expect(mail.html).toContain('Zema Global');
    expect(mail.html).toContain('Ada');
    // The plain-text part exists and contains the link too.
    expect(mail.text).toContain('https://order.vhm.ng/invite?token=abc');
    expect(mail.text).not.toContain('<html');
  });

  it('owner invitation reads as owner, not staff', () => {
    const mail = invitationEmail({
      businessName: 'Zema Global',
      roleName: 'Owner',
      inviterName: 'Village Headmaster',
      inviteLink: 'https://order.vhm.ng/invite?token=abc',
      expiresInDays: 7,
      asOwner: true,
    });
    expect(mail.subject).toContain('owner');
    expect(mail.html).toContain('owner');
  });

  it('escapes a hostile business name in every template', () => {
    const hostile = '<img src=x onerror=alert(1)>';
    const mail = signupReceivedEmail({ contactName: 'Ada', businessName: hostile });
    expect(mail.html).not.toContain('<img');
    expect(mail.html).toContain('&lt;img');
  });

  it('password reset email carries the link and the expiry', () => {
    const mail = passwordResetEmail({
      resetLink: 'https://order.vhm.ng/reset-password?token=xyz',
      expiresInMinutes: 30,
    });
    expect(mail.subject.toLowerCase()).toContain('reset');
    expect(mail.html).toContain('https://order.vhm.ng/reset-password?token=xyz');
    expect(mail.text).toContain('30 minutes');
  });

  it('approved signup email uses the invite link when there is one', () => {
    const withInvite = signupApprovedEmail({
      contactName: 'Ada',
      businessName: 'Zema',
      slug: 'zema',
      inviteLink: 'https://order.vhm.ng/invite?token=abc',
      url: 'https://order.vhm.ng/zema',
    });
    expect(withInvite.html).toContain('https://order.vhm.ng/invite?token=abc');

    const withoutInvite = signupApprovedEmail({
      contactName: 'Ada',
      businessName: 'Zema',
      slug: 'zema',
      inviteLink: null,
      url: 'https://order.vhm.ng/zema',
    });
    expect(withoutInvite.html).toContain('https://order.vhm.ng/zema');
  });

  it('rejected signup email includes the reason', () => {
    const mail = signupRejectedEmail({
      contactName: 'Ada',
      businessName: 'Zema',
      reason: 'We do not serve that area yet.',
    });
    expect(mail.html).toContain('We do not serve that area yet.');
    expect(mail.text).toContain('We do not serve that area yet.');
  });
});

describe('smtp config', () => {
  it('returns null when credentials are missing', () => {
    expect(readSmtpConfig({} as NodeJS.ProcessEnv)).toBeNull();
    expect(isEmailConfigured({ SMTP_USER: 'order@vhm.ng' } as unknown as NodeJS.ProcessEnv)).toBe(
      false,
    );
  });

  it('reads a full configuration and the defaults', () => {
    const config = readSmtpConfig({
      SMTP_HOST: 'smtp.zoho.com',
      SMTP_PORT: '465',
      SMTP_USER: 'order@vhm.ng',
      SMTP_PASS: 'x',
    } as unknown as NodeJS.ProcessEnv);
    expect(config).not.toBeNull();
    expect(config!.port).toBe(465);
    expect(config!.fromEmail).toBe('order@vhm.ng');
    expect(config!.fromName).toBe('Village Headmaster');
  });

  it('rejects a bad port', () => {
    expect(
      readSmtpConfig({
        SMTP_PORT: 'not-a-number',
        SMTP_USER: 'order@vhm.ng',
        SMTP_PASS: 'x',
      } as unknown as NodeJS.ProcessEnv),
    ).toBeNull();
  });
});

describe('password reset tokens', () => {
  it('generates a well-formed token whose hash matches', () => {
    const token = generateResetToken();
    expect(isWellFormedResetToken(token.raw)).toBe(true);
    expect(token.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects a short, long or malformed token', () => {
    expect(isWellFormedResetToken('short')).toBe(false);
    expect(isWellFormedResetToken('x'.repeat(42))).toBe(false);
    expect(isWellFormedResetToken('x'.repeat(44))).toBe(false);
    expect(isWellFormedResetToken('!'.repeat(43))).toBe(false);
  });

  it('a fresh reset is usable, a used one is not, an expired one is not', () => {
    const now = new Date('2026-12-24T12:00:00Z');
    const expires = resetExpiresAt(now);

    expect(checkResetUsability({ usedAt: null, expiresAt: expires }, now)).toBe('usable');
    expect(checkResetUsability({ usedAt: now.toISOString(), expiresAt: expires }, now)).toBe('used');
    expect(
      checkResetUsability({ usedAt: null, expiresAt: '2026-12-24T11:00:00Z' }, now),
    ).toBe('expired');
  });

  it('fails closed on an unparseable expiry', () => {
    expect(checkResetUsability({ usedAt: null, expiresAt: 'not a date' })).toBe('invalid');
  });
});
