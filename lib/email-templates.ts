/**
 * Designed email templates.
 *
 * Same visual language as community.vhm.ng so mail from both products reads as one
 * brand: a 650px white card on a slate canvas, a 3px solid black border with an
 * offset hard shadow, an emerald header strip, and the VHM yellow for the call to
 * action. Everything is inline-styled because that is what survives in Gmail, Outlook
 * and Apple Mail - a stylesheet is stripped by most of them.
 *
 * Each function returns `{ subject, html, text }`. The plain-text version is not an
 * afterthought: it is what a spam filter scores, and what a screen reader or a
 * text-only client shows.
 */

const BRAND = {
  emerald: '#1F7A63',
  yellow: '#FFD93D',
  canvas: '#F8FAFC',
  cream: '#FFFDF5',
  ink: '#0F172A',
  muted: '#64748B',
  border: '#000000',
} as const;

const PLATFORM_NAME = 'Village Headmaster';

/** Escape anything that came from a user or the database before it goes in HTML. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface LayoutOptions {
  readonly preheader: string;
  readonly badge: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly contentHtml: string;
  readonly ctaText?: string;
  readonly ctaUrl?: string;
  readonly noteHtml?: string;
}

/**
 * The shared shell. Kept in one place so every email has the same frame and the same
 * footer; a per-template copy is how one email ends up looking unlike the others.
 */
function renderLayout(options: LayoutOptions): string {
  const year = new Date().getFullYear();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light only" />
  <meta name="supported-color-schemes" content="light only" />
  <title>${escapeHtml(options.title)}</title>
</head>
<body style="margin:0;padding:20px 8px;background-color:${BRAND.canvas};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${BRAND.ink};-webkit-font-smoothing:antialiased;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">
    ${escapeHtml(options.preheader)}
  </div>

  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
    <tr>
      <td align="center">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width:650px;width:100%;background-color:#ffffff;border:3px solid ${BRAND.border};box-shadow:4px 4px 0 0 ${BRAND.border};">

          <tr>
            <td style="background-color:${BRAND.emerald};border-bottom:3px solid ${BRAND.border};padding:18px 24px;">
              <span style="display:block;font-size:15px;font-weight:900;letter-spacing:1px;text-transform:uppercase;color:#ffffff;line-height:18px;">
                ${PLATFORM_NAME}
              </span>
              <span style="display:block;font-size:9px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;color:#C9E8DF;margin-top:2px;">
                ORDERS &amp; QR MENUS
              </span>
            </td>
          </tr>

          <tr>
            <td style="padding:32px 28px;background-color:#ffffff;">
              <div style="margin-bottom:16px;">
                <span style="display:inline-block;background-color:${BRAND.yellow};color:#000000;font-size:11px;font-weight:900;letter-spacing:1.5px;text-transform:uppercase;padding:5px 12px;border:2px solid ${BRAND.border};box-shadow:3px 3px 0 0 ${BRAND.border};">
                  ${escapeHtml(options.badge)}
                </span>
              </div>

              <h1 style="margin:0 0 10px 0;font-size:24px;line-height:30px;font-weight:900;text-transform:uppercase;letter-spacing:-0.5px;color:#000000;">
                ${escapeHtml(options.title)}
              </h1>

              ${options.subtitle === undefined ? '' : `<p style="margin:0 0 20px 0;font-size:13px;line-height:18px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.5px;">${escapeHtml(options.subtitle)}</p>`}

              <div style="font-size:15px;line-height:25px;color:#1E293B;margin-top:18px;">
                ${options.contentHtml}
              </div>

              ${
                options.ctaText !== undefined && options.ctaUrl !== undefined
                  ? `<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="width:100%;max-width:320px;margin:26px 0;">
                <tr>
                  <td align="center" bgcolor="${BRAND.yellow}" style="background-color:${BRAND.yellow};border:3px solid ${BRAND.border};box-shadow:4px 4px 0 0 ${BRAND.border};">
                    <a href="${escapeHtml(options.ctaUrl)}" target="_blank" style="display:block;width:100%;padding:15px 18px;color:#000000;font-size:13px;font-weight:900;letter-spacing:1px;text-transform:uppercase;text-decoration:none;text-align:center;box-sizing:border-box;">
                      ${escapeHtml(options.ctaText)} &rarr;
                    </a>
                  </td>
                </tr>
              </table>
              <div style="margin-top:24px;padding:12px 14px;border-left:3px solid ${BRAND.border};background-color:${BRAND.canvas};margin-bottom:24px;">
                <p style="margin:0 0 4px 0;font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:1px;color:${BRAND.muted};">
                  Direct link
                </p>
                <a href="${escapeHtml(options.ctaUrl)}" style="font-size:12px;font-family:monospace;color:#000000;word-break:break-all;text-decoration:underline;">${escapeHtml(options.ctaUrl)}</a>
              </div>`
                  : ''
              }

              ${options.noteHtml === undefined ? '' : `<div style="border-top:2px dashed #CBD5E1;padding-top:16px;margin-top:24px;"><p style="margin:0;font-size:12px;line-height:18px;color:${BRAND.muted};">${options.noteHtml}</p></div>`}
            </td>
          </tr>

          <tr>
            <td style="background-color:${BRAND.canvas};border-top:3px solid ${BRAND.border};padding:22px 32px;">
              <p style="margin:0 0 4px 0;font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:1px;color:#000000;">
                ${PLATFORM_NAME} &bull; Orders &amp; QR Menus
              </p>
              <p style="margin:12px 0 0 0;font-size:10px;color:#94A3B8;">
                &copy; ${year} ${PLATFORM_NAME}. You received this email because someone added your address to a business on this platform.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/** A key/value block used by the invitation emails. */
function detailsTable(rows: readonly (readonly [string, string])[]): string {
  const body = rows
    .map(
      ([label, value]) =>
        `<tr>
          <td style="padding:5px 0;font-size:13px;font-weight:700;color:${BRAND.muted};">${escapeHtml(label)}</td>
          <td style="padding:5px 0;font-size:13px;font-weight:900;color:#000000;text-align:right;">${escapeHtml(value)}</td>
        </tr>`,
    )
    .join('');

  return `<div style="background-color:${BRAND.canvas};border:2px solid ${BRAND.border};padding:18px 22px;margin:22px 0;">
    <p style="margin:0 0 10px 0;font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:1px;color:#000000;border-bottom:2px solid ${BRAND.border};padding-bottom:6px;">
      Summary
    </p>
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">${body}</table>
  </div>`;
}

/** Strip tags for the plain-text part. Simple, and the markup is all our own. */
function toPlainText(html: string): string {
  return html
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>/gi, ' $1 ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|tr|h1|h2|div)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface RenderedEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

function finish(subject: string, html: string): RenderedEmail {
  return { subject, html, text: toPlainText(html) };
}

// --- Template 1: staff (or anyone) is invited to a business -------------------

export interface InvitationEmailArgs {
  readonly businessName: string;
  readonly roleName: string;
  readonly inviterName: string;
  readonly inviteLink: string;
  readonly expiresInDays: number;
  /** True for the owner invitation: changes the wording so it does not read as staff. */
  readonly asOwner: boolean;
}

export function invitationEmail(args: InvitationEmailArgs): RenderedEmail {
  const opener = args.asOwner
    ? `You have been set up as the <strong>owner</strong> of <strong>${escapeHtml(args.businessName)}</strong> on ${PLATFORM_NAME} Orders.`
    : `<strong>${escapeHtml(args.inviterName)}</strong> has invited you to join <strong>${escapeHtml(args.businessName)}</strong> as <strong>${escapeHtml(args.roleName)}</strong>.`;

  const contentHtml = `<p style="margin:0 0 14px 0;font-size:15px;font-weight:600;">Hello,</p>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">${opener}</p>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">Open the link below, choose a password, and your account will be ready. You do not need to wait for anything else.</p>
    ${detailsTable([
      ['Business', args.businessName],
      ['Your role', args.asOwner ? 'Owner' : args.roleName],
      ['Invited by', args.inviterName],
      ['Link expires', `in ${args.expiresInDays} days`],
    ])}
    <p style="margin:16px 0 0 0;font-size:14px;line-height:22px;font-weight:700;color:${BRAND.ink};">Click the button below to set your password and open your console:</p>`;

  const html = renderLayout({
    preheader: args.asOwner
      ? `Set your password and start running ${args.businessName}.`
      : `${args.inviterName} invited you to join ${args.businessName} as ${args.roleName}.`,
    badge: args.asOwner ? 'Owner invitation' : 'Staff invitation',
    title: args.asOwner ? 'Your business is ready' : "You're invited",
    subtitle: args.businessName,
    contentHtml,
    ctaText: 'Set your password',
    ctaUrl: args.inviteLink,
    noteHtml: `This link works once and expires in ${args.expiresInDays} days. If you were not expecting it, you can ignore this email - no account is created until the link is opened.`,
  });

  const subject = args.asOwner
    ? `You're the owner of ${args.businessName} - set your password`
    : `${args.inviterName} invited you to join ${args.businessName}`;

  return finish(subject, html);
}

// --- Template 2: password reset -------------------------------------------------

export interface PasswordResetEmailArgs {
  readonly resetLink: string;
  readonly expiresInMinutes: number;
}

export function passwordResetEmail(args: PasswordResetEmailArgs): RenderedEmail {
  const contentHtml = `<p style="margin:0 0 14px 0;font-size:15px;font-weight:600;">Hello,</p>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">We received a request to reset the password for your ${PLATFORM_NAME} Orders account.</p>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">Click the button below to choose a new password. The link is valid for ${args.expiresInMinutes} minutes and can be used once.</p>
    <p style="margin:16px 0 0 0;font-size:14px;line-height:22px;font-weight:700;color:${BRAND.ink};">Choose a new password:</p>`;

  const html = renderLayout({
    preheader: 'Reset your Village Headmaster Orders password.',
    badge: 'Password reset',
    title: 'Reset your password',
    contentHtml,
    ctaText: 'Choose a new password',
    ctaUrl: args.resetLink,
    noteHtml: 'If you did not ask for a password reset, you can ignore this email. Your password will not change until the link is opened.',
  });

  return finish('Reset your Village Headmaster Orders password', html);
}

// --- Template 2b: customer email verification ------------------------------------

export interface VerifyEmailArgs {
  readonly verifyLink: string;
  readonly expiresInHours: number;
}

export function verifyEmailEmail(args: VerifyEmailArgs): RenderedEmail {
  const contentHtml = `<p style="margin:0 0 14px 0;font-size:15px;font-weight:600;">Hello,</p>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">Please confirm this is your email address for your ${PLATFORM_NAME} Orders account.</p>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">Click the button below to verify. The link is valid for ${args.expiresInHours} hours and can be used once.</p>
    <p style="margin:16px 0 0 0;font-size:14px;line-height:22px;font-weight:700;color:${BRAND.ink};">Verify your email:</p>`;

  const html = renderLayout({
    preheader: 'Verify your email for Village Headmaster Orders.',
    badge: 'Verify email',
    title: 'Verify your email',
    contentHtml,
    ctaText: 'Verify my email',
    ctaUrl: args.verifyLink,
    noteHtml: 'If you did not create an account, you can ignore this email. Your account works already; verifying only helps receipts and recovery reach you.',
  });

  return finish('Verify your Village Headmaster Orders email', html);
}

// --- Template 3: signup request received ---------------------------------------

export interface SignupReceivedEmailArgs {
  readonly contactName: string;
  readonly businessName: string;
}

export function signupReceivedEmail(args: SignupReceivedEmailArgs): RenderedEmail {
  const contentHtml = `<p style="margin:0 0 14px 0;font-size:15px;font-weight:600;">Hello ${escapeHtml(args.contactName)},</p>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">Thank you for asking to put <strong>${escapeHtml(args.businessName)}</strong> on ${PLATFORM_NAME} Orders.</p>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">We have your request and will review it shortly. We will email you again as soon as there is a decision - you do not need to do anything in the meantime.</p>`;

  const html = renderLayout({
    preheader: `We received the request for ${args.businessName}.`,
    badge: 'Request received',
    title: 'We have your request',
    subtitle: args.businessName,
    contentHtml,
    noteHtml: 'No account has been created yet. If you did not send this request, you can ignore this email.',
  });

  return finish(`We received your request for ${args.businessName}`, html);
}

// --- Template 4: signup approved -------------------------------------------------

export interface SignupApprovedEmailArgs {
  readonly contactName: string;
  readonly businessName: string;
  readonly slug: string;
  readonly inviteLink: string | null;
  readonly url: string;
}

export function signupApprovedEmail(args: SignupApprovedEmailArgs): RenderedEmail {
  const inviteLine =
    args.inviteLink === null
      ? `<p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">You already have an account with us, so sign in with your existing password to open the console.</p>`
      : `<p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">Click the button below to choose your password. That link is what makes you the owner of the business.</p>`;

  const contentHtml = `<p style="margin:0 0 14px 0;font-size:15px;font-weight:600;">Hello ${escapeHtml(args.contactName)},</p>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">Good news - <strong>${escapeHtml(args.businessName)}</strong> has been approved and its customer site is live.</p>
    ${detailsTable([
      ['Business', args.businessName],
      ['Your address', args.url],
      ['Status', 'Approved'],
    ])}
    ${inviteLine}
    <p style="margin:16px 0 0 0;font-size:14px;line-height:22px;font-weight:700;color:${BRAND.ink};">Get started:</p>`;

  const html = renderLayout({
    preheader: `${args.businessName} is approved - set your password and open your console.`,
    badge: 'Approved',
    title: "Your site is ready",
    subtitle: args.businessName,
    contentHtml,
    ctaText: args.inviteLink === null ? 'Sign in' : 'Set your password',
    ctaUrl: args.inviteLink ?? args.url,
    noteHtml: `Your customer page is ${escapeHtml(args.url)}. Print the QR code from your console so guests can scan it at the table.`,
  });

  return finish(`${args.businessName} is approved - your site is ready`, html);
}

// --- Template 5: signup rejected --------------------------------------------------

export interface SignupRejectedEmailArgs {
  readonly contactName: string;
  readonly businessName: string;
  readonly reason: string;
}

export function signupRejectedEmail(args: SignupRejectedEmailArgs): RenderedEmail {
  const contentHtml = `<p style="margin:0 0 14px 0;font-size:15px;font-weight:600;">Hello ${escapeHtml(args.contactName)},</p>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">Thank you for your interest in ${PLATFORM_NAME} Orders for <strong>${escapeHtml(args.businessName)}</strong>.</p>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">We are not able to set this up at the moment. The reason we recorded is:</p>
    <div style="margin:18px 0;padding:16px 18px;background-color:${BRAND.cream};border-left:3px solid ${BRAND.border};">
      <p style="margin:0;font-size:14px;line-height:22px;font-weight:600;color:#1E293B;">${escapeHtml(args.reason)}</p>
    </div>
    <p style="margin:0 0 14px 0;font-size:15px;line-height:24px;">You are welcome to send a new request when that changes.</p>`;

  const html = renderLayout({
    preheader: `About your Village Headmaster Orders request for ${args.businessName}.`,
    badge: 'Request declined',
    title: 'About your request',
    subtitle: args.businessName,
    contentHtml,
    noteHtml: 'If you think this was a mistake, reply to this email and we will take another look.',
  });

  return finish(`About your request for ${args.businessName}`, html);
}
