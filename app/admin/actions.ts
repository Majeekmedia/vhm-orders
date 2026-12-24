/**
 * Platform-admin actions (FR-003 suspension, FR-006 signup approval).
 *
 * ## The guard, repeated here on purpose
 *
 * A server action is a public HTTP endpoint. The page-level guard protects the
 * *rendering* of a page; it does not protect the action, which can be invoked directly
 * by anyone who knows its id. So every action re-checks: signed in, platform admin,
 * and aal2 (MFA). The platform console page does the same check for the same reason.
 *
 * ## Why suspension is a status write, not a delete
 *
 * FR-003: "preserving all data and history". Suspending sets `status = 'suspended'`.
 * Every reader already treats `status !== 'active'` as unavailable (`lib/customer-menu`,
 * the landing page, `lib/tenant`), so a suspended business stops serving without a row
 * being lost and un-suspending restores everything exactly as it was.
 */

'use server';

import { revalidatePath } from 'next/cache';
import { getPlatformActor, getSignedInUser } from '@/lib/auth';
import { getAssuranceState, isAssuranceSatisfied, mfaApplies } from '@/lib/mfa';
import { getServiceClient } from '@/lib/supabase';
import { provisionBusiness } from '@/lib/provision-business';
import { suggestSlug } from '@/lib/slug';
import { checkSignupDecidable, validateRejectionReason } from '@/lib/signup';
import { notifySignupApproved, notifySignupRejected } from '@/lib/email-notify';
import {
  isAllowedStatusTransition,
  statusTransitionAction,
  type BusinessStatus,
  type BusinessStatusTarget,
} from '@/lib/business-status';

/** The public customer URL for a provisioned business (used in the approval email). */
function publicBusinessUrl(slug: string): string {
  const base = (process.env['PLATFORM_BASE_URL'] ?? 'https://order.vhm.ng').replace(/\/+$/, '');
  return `${base}/${slug}`;
}

export interface AdminActionState {
  readonly status: 'idle' | 'ok' | 'error';
  readonly message: string | null;
  /**
   * Set by `approveSignupAction` when provisioning created a brand-new owner
   * account. The platform sends no email yet, so this link is the only way the
   * owner can set a password - the console shows it once with a copy button.
   */
  readonly ownerInviteLink?: string | null;
}

/* `initialAdminState` lives in ./state.ts - a `'use server'` module may only export
 * async functions, and a const exported here would arrive in a client component as
 * a function reference, not the value. */

/**
 * Shared admin guard, returning either the actor or an error state.
 *
 * Order matters: session first (an anonymous caller has no business learning anything),
 * then the platform grant, then MFA assurance. Each failure says only what the caller
 * needs — "Not permitted." never hints at whether the object exists.
 */
async function platformGuard(): Promise<
  { ok: true; actorId: string } | { ok: false; state: AdminActionState }
> {
  const user = await getSignedInUser();
  if (!user) return { ok: false, state: { status: 'error', message: 'Not signed in.' } };

  const actor = await getPlatformActor();
  if (!actor) return { ok: false, state: { status: 'error', message: 'Not permitted.' } };

  const assurance = await getAssuranceState();
  if (mfaApplies(assurance) && !isAssuranceSatisfied(assurance)) {
    return {
      ok: false,
      state: {
        status: 'error',
        message: 'Two-factor authentication is required for this action. Please sign in again.',
      },
    };
  }
  return { ok: true, actorId: actor.userId };
}

/**
 * Activate, suspend or reactivate a business (FR-003, FR-001).
 *
 * A POST form, not a link: suspending a business stops it taking orders. A `GET` that
 * could do that would be reachable by a prefetch or an image tag, which is not something
 * a platform admin should ever be able to trigger by visiting a page.
 *
 * Only two destinations are allowed, because `pending` is a starting state, never a
 * target: a suspended business is blocked deliberately, and a business is never sent
 * back to pending by a button.
 */
export async function setBusinessStatusAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const guard = await platformGuard();
  if (!guard.ok) return guard.state;

  const businessId = String(formData.get('businessId') ?? '').trim();
  const nextStatus = String(formData.get('status') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) {
    return { status: 'error', message: 'Unknown business.' };
  }
  if (nextStatus !== 'active' && nextStatus !== 'suspended') {
    return { status: 'error', message: 'Unknown status.' };
  }

  const supabase = getServiceClient();

  const business = (
    await supabase
      .from('businesses')
      .select('id, name, status')
      .eq('id', businessId)
      .maybeSingle<{ id: string; name: string; status: BusinessStatus }>()
  ).data;

  if (!business) return { status: 'error', message: 'That business does not exist.' };

  if (business.status === nextStatus) {
    return {
      status: 'ok',
      message:
        nextStatus === 'suspended'
          ? `${business.name} is already suspended.`
          : `${business.name} is already active.`,
    };
  }

  /*
   * The transition rule lives in lib/business-status.ts and is unit-tested there. A
   * pending business was never live, so suspending it would record a suspension that
   * never applied to a serving site - the rule refuses it.
   */
  if (!isAllowedStatusTransition(business.status, nextStatus as BusinessStatusTarget)) {
    return {
      status: 'error',
      message: 'This business has not been activated yet. There is nothing to suspend.',
    };
  }

  const { error } = await supabase
    .from('businesses')
    .update({ status: nextStatus })
    .eq('id', business.id);

  if (error) {
    console.error('[admin] status change failed', { code: error.code });
    return { status: 'error', message: 'Could not change the status. Please try again.' };
  }

  /*
   * The audit trail. Activation and suspension decide whether customers can order, so
   * who did it and when is recorded - and the `before`/`after` pair makes the change
   * traceable from the log, not only from memory.
   */
  const auditAction = statusTransitionAction(business.status, nextStatus as BusinessStatusTarget);

  const { error: auditError } = await supabase.from('audit_log').insert({
    actor_id: guard.actorId,
    business_id: business.id,
    action: auditAction,
    entity: 'business',
    entity_id: business.id,
    before: { status: business.status },
    after: { status: nextStatus },
  });
  if (auditError) {
    // Best effort: the status change is the authority and is already written.
    console.error('[admin] audit write failed', { code: auditError.code });
  }

  revalidatePath('/admin');
  return {
    status: 'ok',
    message:
      nextStatus === 'suspended'
        ? `${business.name} suspended. Its customer site now shows a "not accepting orders" page. All data is kept.`
        : business.status === 'pending'
          ? `${business.name} is live. Its customer site now serves.`
          : `${business.name} is active again.`,
  };
}

/* ============================================================================
 * Signup requests (FR-006)
 * ============================================================================
 *
 * A request is a *pending* row from the public form (FR-005). Approving turns it
 * into a provisioned business (FR-001); rejecting records a reason and queues the
 * applicant notification.
 *
 * ## Approving twice creates nothing
 *
 * The acceptance criterion states this outright. The guarantee is an atomic claim:
 * the request row is moved pending -> approved by a conditional UPDATE whose WHERE
 * requires `status = 'pending'`. Exactly one concurrent caller matches; every other
 * sees zero rows updated and stops before provisioning.
 *
 * Marking approved *before* provisioning is deliberate: it is the claim that stops
 * two admins racing. If provisioning then fails, the claim is released back to
 * pending so the request is not left stuck with no business - and a loud log is
 * written if even that release fails.
 */

interface SignupRequestRow {
  id: string;
  business_name: string;
  contact_name: string;
  email: string;
  phone: string;
  business_type: string | null;
  venue_count: number | null;
  message: string | null;
  status: 'pending' | 'approved' | 'rejected';
  business_id: string | null;
}

/**
 * Send an applicant notification and record the outcome.
 *
 * This used to only WRITE a row to `email_outbox` and nothing ever delivered it, so
 * applicants were never told anything. Now the row is still written (it is the audit
 * record of what we told them) and the email is actually sent; the row status is then
 * set to `sent` or `failed` so the outbox tells the truth.
 *
 * Best effort throughout: the decision (approve/reject) is already committed and must
 * not be undone because mail is down.
 */
async function sendApplicantEmail(args: {
  to: string;
  subject: string;
  body: string;
  template: string;
  signupRequestId: string;
  send: () => Promise<{ sent: boolean; error?: string }>;
}): Promise<{ sent: boolean }> {
  const supabase = getServiceClient();

  const { data: row, error: insertError } = await supabase
    .from('email_outbox')
    .insert({
      to_email: args.to,
      subject: args.subject,
      body: args.body,
      template: args.template,
      signup_request_id: args.signupRequestId,
    })
    .select('id')
    .maybeSingle<{ id: string }>();

  if (insertError || !row) {
    console.error('[admin] outbox write failed', { code: insertError?.code });
  }

  const result = await args.send();

  if (row) {
    const { error: updateError } = await supabase
      .from('email_outbox')
      .update({
        status: result.sent ? 'sent' : 'failed',
        attempts: 1,
        sent_at: result.sent ? new Date().toISOString() : null,
        last_error: result.sent ? null : (result.error ?? 'unknown error'),
      })
      .eq('id', row.id);
    if (updateError) {
      console.error('[admin] outbox status update failed', { code: updateError.code });
    }
  }

  return { sent: result.sent };
}

/**
 * Approve a pending signup request and provision the business (FR-006).
 *
 * The slug comes from the form because it may collide with an existing business;
 * the request itself never captured one. Owner email and name are the applicant's.
 */
export async function approveSignupAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const guard = await platformGuard();
  if (!guard.ok) return guard.state;

  const requestId = String(formData.get('requestId') ?? '').trim();
  const rawSlug = String(formData.get('slug') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) {
    return { status: 'error', message: 'Unknown request.' };
  }

  const supabase = getServiceClient();
  const { data: request } = await supabase
    .from('signup_requests')
    .select('id, business_name, contact_name, email, phone, business_type, venue_count, message, status, business_id')
    .eq('id', requestId)
    .maybeSingle<SignupRequestRow>();

  if (!request) return { status: 'error', message: 'That request does not exist.' };

  const decidable = checkSignupDecidable(request.status);
  if (!decidable.decidable) {
    return { status: 'error', message: decidable.message ?? 'This request cannot be decided.' };
  }

  /*
   * Claim atomically. Stamping `decided_by`/`decided_at` here (not after) is what
   * makes a second concurrent approval return zero rows and stop.
   */
  const claimedAt = new Date().toISOString();
  const { data: claimed, error: claimError } = await supabase
    .from('signup_requests')
    .update({ status: 'approved', decided_by: guard.actorId, decided_at: claimedAt, reason: null })
    .eq('id', request.id)
    .eq('status', 'pending')
    .select('id');

  if (claimError) {
    console.error('[admin] signup claim failed', { code: claimError.code });
    return { status: 'error', message: 'Could not approve the request. Please try again.' };
  }
  if (!claimed || claimed.length === 0) {
    // Another admin decided in the meantime; the conditional update matched nothing.
    return { status: 'error', message: 'This request has already been decided.' };
  }

  const slug = rawSlug !== '' ? rawSlug : suggestSlug(request.business_name);
  const result = await provisionBusiness({
    name: request.business_name,
    slug,
    ownerEmail: request.email,
    ownerName: request.contact_name,
    actorId: guard.actorId,
  });

  if (!result.ok) {
    // Release the claim so the request is back in the queue and can be retried.
    const { error: releaseError } = await supabase
      .from('signup_requests')
      .update({ status: 'pending', decided_by: null, decided_at: null })
      .eq('id', request.id);
    if (releaseError) {
      console.error('[admin] signup claim release FAILED - request stuck approved', {
        requestId: request.id,
        code: releaseError.code,
      });
    }
    return { status: 'error', message: result.message };
  }

  // Link the request to the business it produced, and clear the claim's reason.
  const { error: linkError } = await supabase
    .from('signup_requests')
    .update({ business_id: result.businessId })
    .eq('id', request.id);
  if (linkError) {
    console.error('[admin] signup link write failed', { code: linkError.code });
  }

  const publicUrl = publicBusinessUrl(result.slug);

  const approvalMail = await sendApplicantEmail({
    to: request.email,
    subject: `${request.business_name} is approved - your site is ready`,
    template: 'signup.approved',
    signupRequestId: request.id,
    body:
      `Hello ${request.contact_name},\n\n` +
      `Your business ${request.business_name} has been approved and its customer site is live at ${publicUrl}.\n\n` +
      `Village Headmaster Orders`,
    send: () =>
      notifySignupApproved({
        to: request.email,
        contactName: request.contact_name,
        businessName: request.business_name,
        slug: result.slug,
        inviteLink: result.ownerInviteLink,
        url: publicUrl,
      }),
  });

  const { error: auditError } = await supabase.from('audit_log').insert({
    actor_id: guard.actorId,
    business_id: result.businessId,
    action: 'signup_request.approved',
    entity: 'signup_request',
    entity_id: request.id,
    before: { status: 'pending' },
    after: { status: 'approved', businessId: result.businessId, slug: result.slug },
  });
  if (auditError) {
    console.error('[admin] audit write failed', { code: auditError.code });
  }

  revalidatePath('/admin');
  const inviteNote =
    result.ownerInviteLink === null
      ? ''
      : approvalMail.sent
        ? ' The owner invitation has been emailed and the link is below as a backup.'
        : ' The owner invitation could not be emailed - send them the link below.';
  return {
    status: 'ok',
    message: `${request.business_name} approved and provisioned as /${result.slug}.${inviteNote}`,
    ownerInviteLink: result.ownerInviteLink,
  };
}

/**
 * Reject a pending signup request with a reason and queue the applicant notice (FR-006).
 */
export async function rejectSignupAction(
  _previous: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const guard = await platformGuard();
  if (!guard.ok) return guard.state;

  const requestId = String(formData.get('requestId') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) {
    return { status: 'error', message: 'Unknown request.' };
  }

  const reasonCheck = validateRejectionReason(String(formData.get('reason') ?? ''));
  if (!reasonCheck.valid) {
    return { status: 'error', message: reasonCheck.message ?? 'A reason is required.' };
  }

  const supabase = getServiceClient();
  const { data: request } = await supabase
    .from('signup_requests')
    .select('id, business_name, contact_name, email, phone, business_type, venue_count, message, status, business_id')
    .eq('id', requestId)
    .maybeSingle<SignupRequestRow>();

  if (!request) return { status: 'error', message: 'That request does not exist.' };

  const decidable = checkSignupDecidable(request.status);
  if (!decidable.decidable) {
    return { status: 'error', message: decidable.message ?? 'This request cannot be decided.' };
  }

  const decidedAt = new Date().toISOString();
  const { data: claimed, error: claimError } = await supabase
    .from('signup_requests')
    .update({
      status: 'rejected',
      decided_by: guard.actorId,
      decided_at: decidedAt,
      reason: reasonCheck.reason,
    })
    .eq('id', request.id)
    .eq('status', 'pending')
    .select('id');

  if (claimError) {
    console.error('[admin] signup reject failed', { code: claimError.code });
    return { status: 'error', message: 'Could not reject the request. Please try again.' };
  }
  if (!claimed || claimed.length === 0) {
    return { status: 'error', message: 'This request has already been decided.' };
  }

  await sendApplicantEmail({
    to: request.email,
    subject: `About your request for ${request.business_name}`,
    template: 'signup.rejected',
    signupRequestId: request.id,
    body:
      `Hello ${request.contact_name},\n\n` +
      `Thank you for your interest in Village Headmaster Orders. ` +
      `We are unable to set up ${request.business_name} at this time.\n\n` +
      `Reason: ${reasonCheck.reason}\n\n` +
      `Village Headmaster Orders`,
    send: () =>
      notifySignupRejected({
        to: request.email,
        contactName: request.contact_name,
        businessName: request.business_name,
        reason: reasonCheck.reason,
      }),
  });

  const { error: auditError } = await supabase.from('audit_log').insert({
    actor_id: guard.actorId,
    action: 'signup_request.rejected',
    entity: 'signup_request',
    entity_id: request.id,
    before: { status: 'pending' },
    after: { status: 'rejected', reason: reasonCheck.reason },
  });
  if (auditError) {
    console.error('[admin] audit write failed', { code: auditError.code });
  }

  revalidatePath('/admin');
  return { status: 'ok', message: `${request.business_name} rejected. The applicant has been queued a notice.` };
}
