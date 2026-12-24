/**
 * Public signup request submission (FR-005).
 *
 * A visitor describes their business; this writes a *pending request* that the
 * super admin sees in `/admin`. It creates no business, no user and no slug —
 * those happen only on approval (FR-006), through `provisionBusiness`.
 *
 * ## Why the service client, not the anon client
 *
 * `signup_requests` has no insert policy for anonymous callers by design. The
 * table is read only by platform admins; creation happens here, after validation
 * and rate limiting, using the service role. That means the browser cannot write
 * an arbitrary row directly.
 *
 * ## Why the same rate limiter as sign-in is NOT reused
 *
 * The sign-in limiter counts failed attempts and locks an identity to slow a
 * credential-stuffing attack. A signup visitor has no account to lock, and a
 * legitimate person retrying the form must not be locked out. The signup limiter
 * is per-IP and much more generous; its purpose is only to stop one address
 * flooding the admin's queue.
 */

'use server';

import { headers } from 'next/headers';
import { getServiceClient } from '@/lib/supabase';
import { validateSignupRequest } from '@/lib/signup';
import { isSignupRateLimited, recordSignupSubmission } from '@/lib/rate-limit';
import { notifySignupReceived } from '@/lib/email-notify';

export interface SignupActionState {
  readonly status: 'idle' | 'submitted' | 'error';
  readonly message: string | null;
  readonly fieldErrors: Readonly<Record<string, string>>;
}

/* `initialSignupState` lives in ./state.ts - a `'use server'` module may only export
 * async functions, and a const exported here would arrive in a client component as
 * a function reference, not the value. */

/** A duplicate pending request for the same email is not an error worth naming. */
const DUPLICATE_NOTICE =
  'We already have an open request for that email. We will be in touch.';

function clientIp(headerStore: Awaited<ReturnType<typeof headers>>): string {
  return (
    headerStore.get('x-real-ip') ??
    headerStore.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown'
  );
}

export async function submitSignupRequestAction(
  _previous: SignupActionState,
  formData: FormData,
): Promise<SignupActionState> {
  const headerStore = await headers();
  const ip = clientIp(headerStore);

  const limit = await isSignupRateLimited(ip);
  if (limit.limited) {
    return {
      status: 'error',
      message: 'Too many requests from this connection. Please wait a little and try again.',
      fieldErrors: {},
    };
  }

  const validation = validateSignupRequest({
    businessName: String(formData.get('businessName') ?? ''),
    contactName: String(formData.get('contactName') ?? ''),
    email: String(formData.get('email') ?? ''),
    phone: String(formData.get('phone') ?? ''),
    businessType: String(formData.get('businessType') ?? ''),
    venueTypes: formData.getAll('venueTypes').map((value) => String(value)),
    venueCount: String(formData.get('venueCount') ?? ''),
    message: String(formData.get('message') ?? ''),
  });

  if (!validation.valid) {
    return {
      status: 'error',
      message: 'Some details need fixing.',
      fieldErrors: validation.fieldErrors,
    };
  }

  /*
   * Count the submission against the IP before the write. A write that fails still
   * consumes an attempt, which is deliberate: the limiter is an abuse control, and
   * refunding attempts on failures is how a limiter is defeated.
   */
  await recordSignupSubmission(ip);

  const supabase = getServiceClient();
  const { error } = await supabase.from('signup_requests').insert({
    business_name: validation.values.businessName,
    contact_name: validation.values.contactName,
    email: validation.values.email,
    phone: validation.values.phone,
    business_type: validation.values.businessType,
    venue_types: validation.values.venueTypes,
    venue_count: validation.values.venueCount,
    message: validation.values.message,
    status: 'pending',
  });

  if (error) {
    // The unique index on a pending request per email. That is not a failure to the
    // visitor: their earlier request is already in the queue.
    if (error.code === '23505') {
      return { status: 'submitted', message: DUPLICATE_NOTICE, fieldErrors: {} };
    }
    console.error('[signup] request insert failed', { code: error.code });
    return {
      status: 'error',
      message: 'We could not submit your request. Please try again in a moment.',
      fieldErrors: {},
    };
  }

  /*
   * Confirm receipt by email. Best effort: the request is already saved and must not
   * be lost because the mail server is down, so a failure is only logged. The screen
   * copy below does not promise an email either way.
   */
  const confirmed = await notifySignupReceived({
    to: validation.values.email,
    contactName: validation.values.contactName,
    businessName: validation.values.businessName,
  });
  if (!confirmed.sent) {
    console.error('[signup] confirmation email not sent', {
      reason: confirmed.error ?? 'unknown',
    });
  }

  return {
    status: 'submitted',
    message:
      'Thank you. Your request is with us and a member of the Village Headmaster team will contact you.',
    fieldErrors: {},
  };
}
