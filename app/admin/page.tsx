/**
 * Platform console — authenticated (NFR-002, FR-060).
 *
 * The guard runs **before** anything renders and returns 404 to a signed-out
 * visitor. Not a redirect to `/login`, because an unknown path and an unauthenticated
 * path should be indistinguishable from the outside: a redirect tells an attacker
 * that `/admin` exists and is worth attacking.
 *
 * Being a platform admin requires a row in `platform_admins`. There is no "first
 * user becomes admin" shortcut, because that is a privilege-escalation bug in every
 * codebase that has ever shipped it.
 *
 * ## Layout: cards, not tables (client decision 2026-12-24)
 *
 * This page used to be two four-column tables of unstyled text. On a phone those
 * columns collapsed into unreadable slivers, and the whole thing read as an
 * unfinished internal tool. It is now: a branded admin header, a row of summary
 * cards, and each business / signup request as its own card. The same cards reflow to
 * a grid on desktop - no table markup at all.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getPlatformActor, getSignedInUser } from '@/lib/auth';
import { getAssuranceState, isAssuranceSatisfied, mfaApplies } from '@/lib/mfa';
import { getServiceClient } from '@/lib/supabase';
import { BusinessStatusControl } from './business-status';
import { DeleteBusinessControl } from './delete-business';
import { SignupRequestControls } from './signup-request-controls';
import { AdminShell, ADMIN_HEADER_LINK, ADMIN_PRIMARY_LINK } from './admin-shell';
import {
  ADMIN_UI,
  adminCard,
  adminHeading,
  adminEyebrow,
  badgeStyle,
  statusTone,
} from './admin-ui';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Platform Console — Village Headmaster Orders',
  robots: { index: false, follow: false },
};

interface BusinessRow {
  id: string;
  slug: string;
  name: string;
  status: 'pending' | 'active' | 'suspended';
  created_at: string;
}

interface SignupRequestRow {
  id: string;
  business_name: string;
  contact_name: string;
  email: string;
  phone: string;
  business_type: string | null;
  /** Client decision 2026-12-24: every venue kind the business ticked. */
  venue_types: string[] | null;
  venue_count: number | null;
  created_at: string;
}

/** A short human date for a card - "24 Dec 2026". */
function shortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default async function PlatformConsolePage() {
  // Two-step guard: no session, or a session without the admin grant, is a 404.
  const user = await getSignedInUser();
  if (!user) notFound();

  const actor = await getPlatformActor();
  if (!actor) notFound();

  /*
   * MFA gate — OPT-IN (client decision 2026-12-24).
   *
   * An admin who has NOT enrolled a factor is let straight in at aal1; the console
   * offers a voluntary "Turn on two-factor" link. Once a factor IS enrolled, a session
   * that has not completed the challenge is sent to it. So 2FA never blocks the first
   * onboarding, and still applies the moment an admin activates it.
   */
  const assurance = await getAssuranceState();

  if (mfaApplies(assurance) && !isAssuranceSatisfied(assurance)) {
    redirect('/admin/mfa/challenge');
  }

  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from('businesses')
    .select('id, slug, name, status, created_at')
    .order('created_at', { ascending: false })
    .returns<BusinessRow[]>();

  if (error) {
    // Report the failure without leaking the database message to the browser.
    console.error('[console] business list failed', { code: error.code });
  }

  const businesses = data ?? [];

  /*
   * Pending signup requests (FR-005, FR-006). Shown above the businesses list because
   * they are work waiting for a decision, not a record of what exists.
   */
  const { data: requestRows, error: requestsError } = await supabase
    .from('signup_requests')
    .select('id, business_name, contact_name, email, phone, business_type, venue_types, venue_count, created_at')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .returns<SignupRequestRow[]>();

  if (requestsError) {
    console.error('[console] signup request list failed', { code: requestsError.code });
  }

  const signupRequests = requestRows ?? [];
  const activeCount = businesses.filter((b) => b.status === 'active').length;
  const pendingCount = businesses.filter((b) => b.status === 'pending').length;
  const suspendedCount = businesses.filter((b) => b.status === 'suspended').length;

  return (
    <AdminShell
      title="Platform Console"
      subtitle="Review signup requests, provision businesses and keep every customer site in shape."
      email={user.email ?? 'unknown'}
      actions={
        <>
          <Link href="/admin/mfa/enrol" style={ADMIN_HEADER_LINK}>
            {mfaApplies(assurance) ? 'Two-factor: on' : 'Turn on two-factor'}
          </Link>
          <Link href="/admin/payouts" style={ADMIN_HEADER_LINK}>
            Payouts
          </Link>
        </>
      }
    >
      {/* -- Summary cards ------------------------------------------------ */}
      <section aria-label="Summary" style={{ display: 'grid', gap: '0.875rem', gridTemplateColumns: 'repeat(auto-fit, minmax(9.5rem, 1fr))' }}>
        <StatCard label="Businesses" value={businesses.length} tone="ink" />
        <StatCard label="Active" value={activeCount} tone="emerald" />
        <StatCard label="Pending" value={pendingCount} tone="gold" />
        <StatCard label="Suspended" value={suspendedCount} tone="danger" />
        <StatCard label="Signup requests" value={signupRequests.length} tone="ink" />
      </section>

      {/* -- Signup requests ---------------------------------------------- */}
      <section aria-labelledby="signup-requests-heading" style={{ display: 'grid', gap: '0.875rem' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <p style={adminEyebrow}>Waiting for a decision</p>
            <h2 id="signup-requests-heading" style={adminHeading}>
              Signup requests{' '}
              <span style={{ color: ADMIN_UI.inkSoft, fontWeight: 400 }}>({signupRequests.length})</span>
            </h2>
          </div>
        </div>

        {signupRequests.length === 0 ? (
          <EmptyState
            title="No pending signup requests"
            body="When a business asks to join through order.vhm.ng/signup, the request lands here for review."
          />
        ) : (
          <div style={{ display: 'grid', gap: '0.875rem' }}>
            {signupRequests.map((request) => (
              <article key={request.id} style={adminCard}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
                  <div style={{ display: 'grid', gap: '0.25rem', minWidth: 0 }}>
                    <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: 700, color: ADMIN_UI.ink }}>
                      {request.business_name}
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.8125rem', color: ADMIN_UI.inkMuted }}>
                      {request.contact_name} - {request.email}
                    </p>
                    <p style={{ margin: 0, fontSize: '0.8125rem', color: ADMIN_UI.inkMuted }}>{request.phone}</p>
                  </div>
                  <span style={badgeStyle('pending')}>
                    <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: ADMIN_UI.gold }} />
                    Pending review
                  </span>
                </div>

                <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
                  <Chips
                    items={
                      request.venue_types !== null && request.venue_types.length > 0
                        ? request.venue_types
                        : [request.business_type ?? 'unknown type']
                    }
                  />
                  {request.venue_count !== null && (
                    <span style={chipStyle}>
                      {request.venue_count} venue{request.venue_count === 1 ? '' : 's'}
                    </span>
                  )}
                  <span style={chipStyle}>Received {shortDate(request.created_at)}</span>
                </div>

                <div style={{ marginTop: '0.9375rem' }}>
                  <SignupRequestControls
                    requestId={request.id}
                    businessName={request.business_name}
                    canApprove
                  />
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* -- Businesses ---------------------------------------------------- */}
      <section aria-labelledby="businesses-heading" style={{ display: 'grid', gap: '0.875rem' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <p style={adminEyebrow}>Customer sites</p>
            <h2 id="businesses-heading" style={adminHeading}>
              Businesses{' '}
              <span style={{ color: ADMIN_UI.inkSoft, fontWeight: 400 }}>({businesses.length})</span>
            </h2>
          </div>
          <Link href="/admin/businesses/new" style={ADMIN_PRIMARY_LINK}>
            New business
          </Link>
        </div>

        {businesses.length === 0 ? (
          <EmptyState
            title="No businesses yet"
            body="Use New business to set up the first one - it creates the roles, the owner and the customer site."
          />
        ) : (
          <div style={{ display: 'grid', gap: '0.875rem', gridTemplateColumns: 'repeat(auto-fill, minmax(17rem, 1fr))' }}>
            {businesses.map((business) => {
              const tone = statusTone(business.status);
              return (
                <article key={business.id} style={{ ...adminCard, display: 'grid', gap: '0.625rem', alignContent: 'start' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                    <h3 style={{ margin: 0, fontSize: '1.0625rem', fontWeight: 700, color: ADMIN_UI.ink }}>
                      {business.name}
                    </h3>
                    <span style={badgeStyle(business.status)}>
                      <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: tone.dot }} />
                      {tone.label}
                    </span>
                  </div>

                  <Link
                    href={`/${business.slug}`}
                    style={{ color: ADMIN_UI.emeraldDeep, fontSize: '0.8125rem', fontWeight: 600, textDecoration: 'underline', wordBreak: 'break-all' }}
                  >
                    /{business.slug}
                  </Link>

                  <p style={{ margin: 0, fontSize: '0.75rem', color: ADMIN_UI.inkSoft }}>
                    Created {shortDate(business.created_at)}
                  </p>

                  <div style={{ marginTop: '0.125rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-start' }}>
                    <BusinessStatusControl
                      businessId={business.id}
                      businessName={business.name}
                      status={business.status}
                    />
                    <DeleteBusinessControl
                      businessId={business.id}
                      businessName={business.name}
                      slug={business.slug}
                      status={business.status}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </AdminShell>
  );
}

/** One summary number card. */
function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'ink' | 'emerald' | 'gold' | 'danger';
}) {
  const colour =
    tone === 'emerald'
      ? ADMIN_UI.emeraldDeep
      : tone === 'gold'
        ? ADMIN_UI.goldTyped
        : tone === 'danger'
          ? ADMIN_UI.danger
          : ADMIN_UI.ink;
  const dot =
    tone === 'emerald'
      ? ADMIN_UI.emerald
      : tone === 'gold'
        ? ADMIN_UI.gold
        : tone === 'danger'
          ? ADMIN_UI.danger
          : ADMIN_UI.inkSoft;

  return (
    <div style={{ ...adminCard, padding: '0.9375rem 1rem', display: 'grid', gap: '0.25rem' }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.6875rem', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: ADMIN_UI.inkSoft }}>
        <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: dot }} />
        {label}
      </span>
      <span style={{ fontFamily: ADMIN_UI.serif, fontSize: '1.75rem', fontWeight: 700, color: colour, lineHeight: 1 }}>
        {value}
      </span>
    </div>
  );
}

const chipStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '0.1875rem 0.5rem',
  borderRadius: 999,
  background: ADMIN_UI.cream,
  border: `1px solid ${ADMIN_UI.border}`,
  fontSize: '0.6875rem',
  fontWeight: 600,
  color: ADMIN_UI.inkMuted,
  textTransform: 'capitalize',
};

function Chips({ items }: { items: readonly string[] }) {
  return (
    <>
      {items.map((item) => (
        <span key={item} style={chipStyle}>
          {item}
        </span>
      ))}
    </>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div
      style={{
        ...adminCard,
        display: 'grid',
        gap: '0.375rem',
        justifyItems: 'start',
        background: ADMIN_UI.surfaceTint,
        borderStyle: 'dashed',
        boxShadow: 'none',
      }}
    >
      <p style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700, color: ADMIN_UI.ink }}>{title}</p>
      <p style={{ margin: 0, fontSize: '0.8125rem', color: ADMIN_UI.inkMuted }}>{body}</p>
    </div>
  );
}
