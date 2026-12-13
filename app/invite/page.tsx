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
    return <Shell title="Invitation not found" body={<GenericFailure />} />;
  }

  const supabase = getServiceClient();
  const { data: invitation } = await supabase
    .from('invitations')
    .select('email, display_name, status, expires_at, businesses ( name ), roles ( name )')
    .eq('token_hash', hashInvitationToken(token))
    .maybeSingle<InvitationLookup>();

  if (!invitation) {
    return <Shell title="Invitation not found" body={<GenericFailure />} />;
  }

  const usability = checkUsability(
    { status: invitation.status, expiresAt: invitation.expires_at },
    new Date(),
  );

  if (usability !== 'usable') {
    return (
      <Shell
        title="This invitation cannot be used"
        body={
          <p style={{ margin: 0, fontSize: '0.875rem', color: '#475569' }}>
            {USABILITY_MESSAGE[usability]}
          </p>
        }
      />
    );
  }

  const businessName = invitation.businesses?.name ?? 'a business';

  return (
    <Shell
      title={`Join ${businessName}`}
      body={
        <>
          <p style={{ margin: '0 0 1rem', fontSize: '0.875rem', color: '#475569' }}>
            <strong>{businessName}</strong> has invited{' '}
            <strong>{invitation.email}</strong> to join as{' '}
            <strong>{invitation.roles?.name ?? 'staff'}</strong>.
          </p>
          <p style={{ margin: '0 0 1.25rem', fontSize: '0.8125rem', color: '#64748b' }}>
            You will use this email address to sign in. Choose a password of at least 12
            characters.
          </p>
          <AcceptForm token={token} email={invitation.email} />
        </>
      }
    />
  );
}

function GenericFailure() {
  return (
    <p style={{ margin: 0, fontSize: '0.875rem', color: '#475569' }}>
      This link is not valid. Ask the business to send a new invitation.
    </p>
  );
}

function Shell({ title, body }: { title: string; body: React.ReactNode }) {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        background: '#f8fafc',
        padding: '1.5rem',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '26rem',
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 10,
          padding: '2rem',
        }}
      >
        <h1 style={{ margin: '0 0 0.75rem', fontSize: '1.25rem', color: '#0f172a' }}>{title}</h1>
        {body}
        <p style={{ margin: '1.5rem 0 0', fontSize: '0.75rem', color: '#94a3b8' }}>
          <Link href="/login" style={{ color: '#64748b' }}>
            Already have an account? Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
