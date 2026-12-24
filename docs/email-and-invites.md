# Email & invitations: the SMTP gap, explained

**Written 2026-12-24. UPDATED 2026-12-24 (later the same day): email sending and
password reset are now built - see `docs/session-summary-2026-12-24.md` for the
current state. The history below is kept because the reasoning still applies.**

## The short version

- Your **Supabase SMTP on `order@vhm.ng` is set up correctly** and it **does** send
  Supabase's own auth emails.
- For the original gap: **the vhm-orders app had no email-sending code at all.** There
  was no mail client (nodemailer / Resend / SendGrid / SMTP) anywhere in the codebase,
  so the app could not send emails, no matter how SMTP was configured.
- **The owner and staff invites do NOT depend on email.** They work today through a
  **copyable invite link** the admin/owner hands over (WhatsApp, SMS, etc.).

So: **you do not need to change any SMTP setting to onboard a business.** The invite
flow works without email.

---

## What is true right now

| Thing | Status |
|---|---|
| Supabase SMTP (`order@vhm.ng`) | Configured by you. Sends Supabase auth emails. |
| App email-sending code | **Built 2026-12-24:** `lib/server-smtp.ts` + `lib/email-templates.ts` + `lib/email-notify.ts` (nodemailer). Needs the six `SMTP_*` variables in Vercel to actually send. |
| Staff invite | Works: emailed AND a copyable link is shown once. |
| Owner invite | Emailed AND shown; marks the invitee as owner. |
| Password reset | **Built 2026-12-24:** `/forgot-password` + `/reset-password`, digest-only single-use token, 30-minute expiry. |

### Why the "invitation has been sent" message was wrong

`app/admin/businesses/new/actions.ts` used to say *"An invitation has been sent to the
owner"* — but no email was ever sent and the account had no password. That has been
**fixed**: provisioning now creates a real invitation and the admin is shown a copyable
link.

### Where the outbox sits

`email_outbox` exists and is written by `app/admin/actions.ts` (`queueApplicantEmail`)
when a signup request is approved/rejected. **Nothing drains it.** So those notices are
recorded but never sent. This is the remaining "email not wired" part.

---

## How community.vhm.ng does email (the working reference)

`community.vhm.ng` sends mail. Its pattern is two files plus a settings table:

- `apps/web/src/lib/server-smtp.ts` — nodemailer over SMTP, pooled transport.
  - Reads SMTP settings from a `platform_settings` table in Supabase
    (`smtp_host`, `smtp_port`, `smtp_user`, `smtp_pass`, `smtp_from_name`,
    `smtp_from_email`), cached 10 minutes.
  - Falls back to env vars (`SMTP_HOST`, `SMTP_PORT=465`, `SMTP_USER`, `SMTP_PASS`).
  - Default host `smtp.zoho.com`, port **465** (TLS), sender name "Village Headmaster".
  - `pool: true`, 3 connections, timeouts set.
  - `sendNativeSmtpEmail({ to, subject, html, text })` -> `{ success, error? }`.
- `apps/web/src/app/api/invitations/send-email/route.ts` — a POST route that renders a
  template and calls `sendNativeSmtpEmail`. If that fails it **falls back to a Supabase
  edge function** (`supabase/functions/send-email/index.ts`).
- `apps/web/src/lib/email-templates.ts` — a **designed** HTML template, not plain text:
  - neo-brutalist VHM look: 650px card, 3px solid black border + offset shadow,
    emerald header strip (#1F7A63), VHM yellow (#FFD93D) badges, cream canvas.
  - inline-styled, mobile responsive, preheader text, logo image, CTA button.
- `supabase/migrations/20260506095315_create_platform_settings_table.sql` — the
  `platform_settings` key/value table, RLS with a super-admin policy;
  `20260614000002_set_default_email_and_smtp.sql` seeds the email settings.

## What to build in vhm-orders to match it

Ordered by value:

1. **A mail transport (one file).** Port `lib/server-smtp.ts` from community:
   nodemailer + pooled transporter. Settings from env **first** (`SMTP_HOST`,
   `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL`), with a
   `platform_settings` table as the optional dynamic override so a super admin can
   change it without a redeploy.
2. **Designed email templates.** Port the VHM neo-brutalist template set so emails
   look like the brand (not plain). Start with: staff invite, owner invite, password
   reset, signup approved/rejected.
3. **Send on the moments that matter** (call the sender right after the action):
   - owner invite (provision / signup approve)
   - staff invite (`inviteStaffAction`)
   - password reset
   - signup request received / approved / rejected
4. **Drain `email_outbox`** or replace it with direct sends; today the rows are dead.
5. **Super admin SMTP settings screen** (optional, phase 2): edit `platform_settings`
   rows from `/admin/settings`.
6. **Password reset flow** (`/forgot-password` + Supabase `resetPasswordForEmail`).

### Env you will need (in Vercel, Production)

```
SMTP_HOST     smtp.zoho.com        (or whichever provider order@vhm.ng uses)
SMTP_PORT     465
SMTP_USER     order@vhm.ng
SMTP_PASS     <the app password>
SMTP_FROM_NAME   Village Headmaster
SMTP_FROM_EMAIL  order@vhm.ng
```

If you want the settings editable from a console instead, the same values go into a
`platform_settings` table and the transport prefers the table value.

> Do not hardcode the SMTP password in code (community's file had a fallback password in
> source — do NOT copy that part). Keep it in env / the settings table.

## Decisions already made

- **Invites = copyable links, not email.** Deliberate: works with no mail provider, no
  rate limits, no deliverability issues. The link is shown once (only the SHA-256 hash
  is stored). Email sending is an enhancement, not a blocker.
- **No SMTP screen in the VHM admin console today** because there is no app email code.
  Adding one is phase 2, after the transport exists.

## What this means for onboarding your first business

You can onboard **now**:
1. Approve the signup / provision the business -> console shows the owner invite link.
2. Send that link to the owner by any means (WhatsApp / SMS).
3. Owner opens the link, sets a password, joins as owner.
4. Owner adds staff the same way (copyable invite links).

Email delivery (invites arriving by themselves, password reset emails, "your site is
ready" notices) is a **separate enhancement** — the steps above work without it.
