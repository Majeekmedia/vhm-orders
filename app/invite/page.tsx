/**
 * Accept an invitation (FR-043).
 *
 * Public route: the invitee is not a member yet and may not even have an account.
 *
 * ## The flow, and why it is two steps
 *
 *   1. **Landing** — look up the invitation by token hash and show who invited them
 *      to what. No action taken. A person should know what they are joining before
 *      they create a login.
 *   2. **Accept** — they set a password. If no account exists for their email, it is
 *      created here; if one does, they sign in first and acceptance then attaches the
 *      membership.
 *
 * A single-step "click to join" would mean an account is created from an email link
 * with no password, which is a worse experience and a weaker account.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { getServiceClient } from '@/lib/supabase';
import { checkUsability, hashInvitationToken, isWellFormedToken, USABILITY_MESSAGE } from '@/lib/invitations';
import { AuthShell, AUTH_BRAND } from '../auth-shell';
import { AcceptForm } from './accept-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Join a business — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface InvitationLookup {
  email: string;
  display_name: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expires_at: string;
  businesses: { name: string } | null;
  roles: { name: string } | null;
}

export default async function InvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const token = params.token ?? '';

  // A malformed token is not worth a database round trip, and must not leak whether
  // any invitation exists.
  if (!isWellFormedToken(token)) {
    return (
      <AuthShell title="Invitation not found">
        <GenericFailure />
      </AuthShell>
    );
  }

  const supabase = getServiceClient();
  const { data: invitation } = await supabase
    .from('invitations')
    .select('email, display_name, status, expires_at, businesses ( name ), roles ( name )')
    .eq('token_hash', hashInvitationToken(token))
    .maybeSingle<InvitationLookup>();

  if (!invitation) {
    return (
      <AuthShell title="Invitation not found">
        <GenericFailure />
      </AuthShell>
    );
  }

  const usability = checkUsability(
    { status: invitation.status, expiresAt: invitation.expires_at },
    new Date(),
  );

  if (usability !== 'usable') {
    return (
      <AuthShell title="This invitation cannot be used">
        <p style={{ margin: 0, fontSize: '0.875rem', color: AUTH_BRAND.inkMuted }}>
          {USABILITY_MESSAGE[usability]}
        </p>
      </AuthShell>
    );
  }

  const businessName = invitation.businesses?.name ?? 'a business';

  return (
    <AuthShell
      title={`Join ${businessName}`}
      subtitle={`${businessName} has invited ${invitation.email} to join as ${invitation.roles?.name ?? 'staff'}.`}
      footer={
        <Link href="/login" style={{ color: AUTH_BRAND.emeraldDeep, fontWeight: 700, textDecoration: 'none' }}>
          Already have an account? Sign in
        </Link>
      }
    >
      <p style={{ margin: '0 0 1.25rem', fontSize: '0.8125rem', color: AUTH_BRAND.inkMuted }}>
        You will use this email address to sign in. Choose a password of at least 12 characters.
      </p>
      <AcceptForm token={token} email={invitation.email} />
    </AuthShell>
  );
}

function GenericFailure() {
  return (
    <p style={{ margin: 0, fontSize: '0.875rem', color: AUTH_BRAND.inkMuted }}>
      This link is not valid. Ask the business to send a new invitation.
    </p>
  );
}
