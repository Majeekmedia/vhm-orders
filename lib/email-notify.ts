/**
 * The one place an outbound notification email is built and sent.
 *
 * Every server action calls a function here rather than touching the transport
 * directly, so there is a single answer to "what does the owner invitation email
 * say" and a single place where a send failure is reported. All of these are
 * best-effort: the caller's real work (creating the invitation row, approving the
 * signup) has already succeeded and must not be undone because mail is down.
 */

import { sendEmail, type SendResult } from './server-smtp';
import {
  invitationEmail,
  passwordResetEmail,
  signupApprovedEmail,
  signupReceivedEmail,
  signupRejectedEmail,
  verifyEmailEmail,
} from './email-templates';

export interface NotifyResult {
  readonly sent: boolean;
  readonly error?: string;
}

async function deliver(to: string, rendered: { subject: string; html: string; text: string }): Promise<NotifyResult> {
  const result: SendResult = await sendEmail({
    to,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
  });
  return result.error === undefined
    ? { sent: result.sent }
    : { sent: result.sent, error: result.error };
}

// An email address from a form is only ever used as the `to` header. Reject anything
// with whitespace, angle brackets or a newline so it cannot inject a second header.
const SAFE_ADDRESS = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;

function isSendableAddress(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length >= 3 && trimmed.length <= 254 && SAFE_ADDRESS.test(trimmed);
}

export interface InvitationNotifyArgs {
  readonly to: string;
  readonly businessName: string;
  readonly roleName: string;
  readonly inviterName: string;
  readonly inviteLink: string;
  readonly expiresInDays: number;
  readonly asOwner: boolean;
}

/** Email an invitation to the invitee. The copy link in the UI still works if this fails. */
export async function notifyInvitation(args: InvitationNotifyArgs): Promise<NotifyResult> {
  if (!isSendableAddress(args.to)) {
    return { sent: false, error: 'That email address could not be sent to.' };
  }
  return deliver(args.to, invitationEmail(args));
}

export interface PasswordResetNotifyArgs {
  readonly to: string;
  readonly resetLink: string;
  readonly expiresInMinutes: number;
}

export async function notifyPasswordReset(args: PasswordResetNotifyArgs): Promise<NotifyResult> {
  if (!isSendableAddress(args.to)) {
    return { sent: false, error: 'That email address could not be sent to.' };
  }
  return deliver(args.to, passwordResetEmail(args));
}

export interface VerifyEmailNotifyArgs {
  readonly to: string;
  readonly verifyLink: string;
  readonly expiresInHours: number;
}

export async function notifyVerifyEmail(args: VerifyEmailNotifyArgs): Promise<NotifyResult> {
  if (!isSendableAddress(args.to)) {
    return { sent: false, error: 'That email address could not be sent to.' };
  }
  return deliver(args.to, verifyEmailEmail(args));
}

export async function notifySignupReceived(args: {
  readonly to: string;
  readonly contactName: string;
  readonly businessName: string;
}): Promise<NotifyResult> {
  if (!isSendableAddress(args.to)) return { sent: false };
  return deliver(args.to, signupReceivedEmail(args));
}

export async function notifySignupApproved(args: {
  readonly to: string;
  readonly contactName: string;
  readonly businessName: string;
  readonly slug: string;
  readonly inviteLink: string | null;
  readonly url: string;
}): Promise<NotifyResult> {
  if (!isSendableAddress(args.to)) return { sent: false };
  return deliver(args.to, signupApprovedEmail(args));
}

export async function notifySignupRejected(args: {
  readonly to: string;
  readonly contactName: string;
  readonly businessName: string;
  readonly reason: string;
}): Promise<NotifyResult> {
  if (!isSendableAddress(args.to)) return { sent: false };
  return deliver(args.to, signupRejectedEmail(args));
}
