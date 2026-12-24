/**
 * Outbound SMTP transport.
 *
 * Mirrors the working setup on community.vhm.ng so both platforms send from the same
 * Zoho mailbox (order@vhm.ng). Two deliberate differences from that reference:
 *
 *   1. **No password in source.** The reference file contains a literal fallback
 *      password. Here SMTP_PASS comes only from the environment; if it is missing the
 *      send fails loudly instead of quietly trying a hardcoded credential.
 *   2. **No hardcoded sender identity.** The From address is whatever the environment
 *      says. A wrong default is worse than a missing one: mail would leave from an
 *      address the platform does not own.
 *
 * `nodemailer` is server-only. Nothing here may be imported from a client component
 * (the password would end up in the bundle and scripts/check-client-secrets.mjs would
 * fail the build, which is the intended safety net).
 */

import nodemailer, { type Transporter } from 'nodemailer';

export interface SmtpConfig {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly pass: string;
  readonly fromName: string;
  readonly fromEmail: string;
}

/** What a caller supplies. HTML and text are both required so no mail is HTML-only. */
export interface OutboundEmail {
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

export interface SendResult {
  readonly sent: boolean;
  /** A sentence safe to show an operator; never includes credentials. */
  readonly error?: string;
}

const DEFAULT_HOST = 'smtp.zoho.com';
const DEFAULT_PORT = 465;

/**
 * Read the SMTP settings from the environment.
 *
 * Returns null when the transport is not configured, so callers can distinguish
 * "not set up yet" from "the server rejected us". Every value is trimmed: a trailing
 * newline pasted into a dashboard is the most common cause of an authentication error.
 */
export function readSmtpConfig(source: NodeJS.ProcessEnv = process.env): SmtpConfig | null {
  const host = (source['SMTP_HOST'] ?? DEFAULT_HOST).trim();
  const portRaw = (source['SMTP_PORT'] ?? String(DEFAULT_PORT)).trim();
  const user = (source['SMTP_USER'] ?? '').trim();
  const pass = (source['SMTP_PASS'] ?? '').trim();
  const fromEmail = (source['SMTP_FROM_EMAIL'] ?? user).trim();
  const fromName = (source['SMTP_FROM_NAME'] ?? 'Village Headmaster').trim();

  if (user === '' || pass === '' || fromEmail === '') return null;

  const port = Number.parseInt(portRaw, 10);
  if (!Number.isFinite(port) || port <= 0 || port > 65535) return null;

  return { host, port, user, pass, fromName, fromEmail };
}

let cachedTransporter: Transporter | null = null;
let cachedKey = '';

function transporterFor(config: SmtpConfig): Transporter {
  const key = `${config.host}:${config.port}:${config.user}`;
  if (cachedTransporter !== null && cachedKey === key) return cachedTransporter;

  cachedTransporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    // 465 is implicit TLS; 587 upgrades with STARTTLS.
    secure: config.port === 465,
    auth: { user: config.user, pass: config.pass },
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  cachedKey = key;
  return cachedTransporter;
}

/** Drop the pooled connection. Called after a failure so the next send starts clean. */
export function resetTransport(): void {
  cachedTransporter = null;
  cachedKey = '';
}

/** Whether outbound mail is configured at all (used by /api/health and the UI copy). */
export function isEmailConfigured(source: NodeJS.ProcessEnv = process.env): boolean {
  return readSmtpConfig(source) !== null;
}

/**
 * Send one email.
 *
 * Never throws. Every caller of this function is a server action whose primary job was
 * already done (an invitation row exists, a signup was decided): a mail failure must be
 * reported, not allowed to undo the decision or crash the request.
 */
export async function sendEmail(message: OutboundEmail): Promise<SendResult> {
  const config = readSmtpConfig();
  if (config === null) {
    return {
      sent: false,
      error: 'Email is not configured (SMTP_USER and SMTP_PASS must be set).',
    };
  }

  try {
    const transporter = transporterFor(config);
    await transporter.sendMail({
      from: `"${config.fromName}" <${config.fromEmail}>`,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      replyTo: config.fromEmail,
      headers: {
        'Auto-Submitted': 'auto-generated',
        'X-Mailer': 'Village Headmaster Orders',
      },
    });
    return { sent: true };
  } catch (error) {
    // A stale pool is a common cause of "connection closed"; clearing it means one
    // failed send does not poison every later one in this process.
    resetTransport();
    // Log the provider's message only - it never contains the password.
    console.error('[email] send failed', {
      message: error instanceof Error ? error.message : 'unknown error',
    });
    return { sent: false, error: 'Could not send the email.' };
  }
}
