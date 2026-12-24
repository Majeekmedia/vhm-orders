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
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getPlatformActor, getSignedInUser } from '@/lib/auth';
import { getAssuranceState, isAssuranceSatisfied, mfaApplies } from '@/lib/mfa';
import { getServiceClient } from '@/lib/supabase';
import { BusinessStatusControl } from './business-status';
import { SignupRequestControls } from './signup-request-controls';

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

  return (
    <main
      style={{
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        padding: '2rem',
        maxWidth: '60rem',
        margin: '0 auto',
      }}
    >
      <header style={{ marginBottom: '2rem' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Platform Console</h1>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.875rem', color: '#475569' }}>
              Signed in as {user.email ?? 'unknown'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <Link
              href="/admin/mfa/enrol"
              style={{
                padding: '0.5rem 0.875rem',
                border: '1px solid #cbd5e1',
                color: '#0f172a',
                borderRadius: 6,
                fontSize: '0.875rem',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              {mfaApplies(assurance) ? 'Two-factor: on' : 'Turn on two-factor'}
            </Link>
            <Link
              href="/admin/payouts"
              style={{
                padding: '0.5rem 0.875rem',
                border: '1px solid #cbd5e1',
                color: '#0f172a',
                borderRadius: 6,
                fontSize: '0.875rem',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              Payouts
            </Link>
          </div>
        </div>
      </header>

      <section style={{ marginBottom: '2rem' }}>
        <h2 style={{ fontSize: '1.125rem', margin: '0 0 0.75rem' }}>
          Signup requests ({signupRequests.length})
        </h2>

        {signupRequests.length === 0 ? (
          <p style={{ color: '#64748b', fontSize: '0.875rem' }}>
            No pending signup requests.
          </p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '0.5rem 0.25rem' }}>Business</th>
                <th style={{ padding: '0.5rem 0.25rem' }}>Contact</th>
                <th style={{ padding: '0.5rem 0.25rem' }}>Details</th>
                <th style={{ padding: '0.5rem 0.25rem' }}>Decision</th>
              </tr>
            </thead>
            <tbody>
              {signupRequests.map((request) => (
                <tr key={request.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '0.5rem 0.25rem' }}>{request.business_name}</td>
                  <td style={{ padding: '0.5rem 0.25rem' }}>
                    {request.contact_name}
                    <br />
                    <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                      {request.email} - {request.phone}
                    </span>
                  </td>
                  <td style={{ padding: '0.5rem 0.25rem', fontSize: '0.75rem', color: '#475569' }}>
                    {request.venue_types !== null && request.venue_types.length > 0
                      ? request.venue_types.join(', ')
                      : (request.business_type ?? 'unknown type')}
                    {request.venue_count !== null ? ` - ${request.venue_count} venue(s)` : ''}
                  </td>
                  <td style={{ padding: '0.5rem 0.25rem' }}>
                    <SignupRequestControls
                      requestId={request.id}
                      businessName={request.business_name}
                      canApprove
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: '1rem',
            marginBottom: '0.75rem',
          }}
        >
          <h2 style={{ fontSize: '1.125rem', margin: 0 }}>Businesses ({businesses.length})</h2>
          <Link
            href="/admin/businesses/new"
            style={{
              padding: '0.5rem 0.875rem',
              background: '#2563eb',
              color: '#ffffff',
              borderRadius: 6,
              fontSize: '0.875rem',
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            New business
          </Link>
        </div>

        {businesses.length === 0 ? (
          <p style={{ color: '#64748b', fontSize: '0.875rem' }}>
            No businesses yet. Use <strong>New business</strong> to create the first one.
          </p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '0.5rem 0.25rem' }}>Name</th>
                <th style={{ padding: '0.5rem 0.25rem' }}>URL</th>
                <th style={{ padding: '0.5rem 0.25rem' }}>Status</th>
                <th style={{ padding: '0.5rem 0.25rem' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {businesses.map((business) => (
                <tr key={business.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '0.5rem 0.25rem' }}>{business.name}</td>
                  <td style={{ padding: '0.5rem 0.25rem' }}>
                    <Link href={`/${business.slug}`} style={{ color: '#1d4ed8' }}>
                      /{business.slug}
                    </Link>
                  </td>
                  <td style={{ padding: '0.5rem 0.25rem' }}>
                    {/* Text, not colour alone, so the state is readable without
                        relying on colour perception. */}
                    {business.status}
                  </td>
                  <td style={{ padding: '0.5rem 0.25rem' }}>
                    {/* FR-003 / FR-001: activate a provisioned business, suspend it, or
                        reactivate a suspended one. The label depends on the status. */}
                    <BusinessStatusControl
                      businessId={business.id}
                      businessName={business.name}
                      status={business.status}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
