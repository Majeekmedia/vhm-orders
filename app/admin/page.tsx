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
      current="/admin"
      actions={
        <Link href="/admin/mfa/enrol" className={ADMIN_HEADER_LINK}>
          {mfaApplies(assurance) ? 'Two-factor: on' : 'Turn on two-factor'}
        </Link>
      }
    >
      {/* -- Summary tiles ------------------------------------------------- */}
      <section aria-label="Summary" className="vha-stats">
        <StatCard label="Businesses" value={businesses.length} tone="ink" />
        <StatCard label="Active" value={activeCount} tone="emerald" />
        <StatCard label="Pending" value={pendingCount} tone="gold" />
        <StatCard label="Suspended" value={suspendedCount} tone="danger" />
        <StatCard label="Signup requests" value={signupRequests.length} tone="ink" />
      </section>

      {/* -- Signup requests ---------------------------------------------- */}
      <section aria-labelledby="signup-requests-heading" className="vha-section">
        <div className="vha-section-head">
          <div>
            <p className="vha-section-eyebrow">Waiting for a decision</p>
            <h2 id="signup-requests-heading">
              Signup requests <span className="vha-count">({signupRequests.length})</span>
            </h2>
          </div>
        </div>

        {signupRequests.length === 0 ? (
          <EmptyState
            title="No pending signup requests"
            body="When a business asks to join through order.vhm.ng/signup, the request lands here for review."
          />
        ) : (
          <div className="vha-card-stack">
            {signupRequests.map((request) => (
              <article key={request.id} className="vha-card">
                <div className="vha-card-head">
                  <div style={{ display: 'grid', gap: '0.25rem', minWidth: 0 }}>
                    <h3 className="vha-card-title">{request.business_name}</h3>
                    <p className="vha-card-meta">
                      {request.contact_name} · {request.email} · {request.phone}
                    </p>
                  </div>
                  <span className="vha-badge" data-status="pending">
                    <span aria-hidden="true" className="vha-badge-dot" />
                    Pending review
                  </span>
                </div>

                <div className="vha-chips" style={{ marginTop: '0.75rem' }}>
                  <Chips
                    items={
                      request.venue_types !== null && request.venue_types.length > 0
                        ? request.venue_types
                        : [request.business_type ?? 'unknown type']
                    }
                  />
                  {request.venue_count !== null && (
                    <span className="vha-chip">
                      {request.venue_count} venue{request.venue_count === 1 ? '' : 's'}
                    </span>
                  )}
                  <span className="vha-chip">Received {shortDate(request.created_at)}</span>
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
      <section aria-labelledby="businesses-heading" className="vha-section">
        <div className="vha-section-head">
          <div>
            <p className="vha-section-eyebrow">Customer sites</p>
            <h2 id="businesses-heading">
              Businesses <span className="vha-count">({businesses.length})</span>
            </h2>
          </div>
          <Link href="/admin/businesses/new" className={ADMIN_PRIMARY_LINK}>
            New business
          </Link>
        </div>

        {businesses.length === 0 ? (
          <EmptyState
            title="No businesses yet"
            body="Use New business to set up the first one - it creates the roles, the owner and the customer site."
          />
        ) : (
          <div className="vha-grid">
            {businesses.map((business) => (
              <article key={business.id} className="vha-card" style={{ display: 'grid', gap: '0.625rem', alignContent: 'start' }}>
                <div className="vha-card-head">
                  <h3 className="vha-card-title">{business.name}</h3>
                  <span className="vha-badge" data-status={business.status}>
                    <span aria-hidden="true" className="vha-badge-dot" />
                    {STATUS_LABEL[business.status] ?? business.status}
                  </span>
                </div>

                <Link href={`/${business.slug}`} className="vha-slug">
                  /{business.slug}
                </Link>

                <p className="vha-created">Created {shortDate(business.created_at)}</p>

                <div className="vha-card-foot">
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
            ))}
          </div>
        )}
      </section>
    </AdminShell>
  );
}

/** The readable label for a business status, so colour never carries it alone. */
const STATUS_LABEL: Readonly<Record<string, string>> = {
  active: 'Active',
  pending: 'Pending',
  suspended: 'Suspended',
};

/** One summary number tile. */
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
      ? 'var(--vha-success)'
      : tone === 'gold'
        ? 'var(--vha-warning)'
        : tone === 'danger'
          ? 'var(--vha-danger)'
          : 'var(--vha-text)';
  const dot =
    tone === 'emerald'
      ? 'var(--vha-success)'
      : tone === 'gold'
        ? 'var(--vha-warning)'
        : tone === 'danger'
          ? 'var(--vha-danger)'
          : 'var(--vha-text-subtle)';

  return (
    <div className="vha-stat">
      <span className="vha-stat-label">
        <span aria-hidden="true" className="vha-stat-dot" style={{ background: dot }} />
        {label}
      </span>
      <span className="vha-stat-value" style={{ color: colour }}>
        {value}
      </span>
    </div>
  );
}

function Chips({ items }: { items: readonly string[] }) {
  return (
    <>
      {items.map((item) => (
        <span key={item} className="vha-chip">
          {item}
        </span>
      ))}
    </>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="vha-empty">
      <strong>{title}</strong>
      <p>{body}</p>
    </div>
  );
}
