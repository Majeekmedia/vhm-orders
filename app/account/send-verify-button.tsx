'use client';

/** "Resend verification email" button on the account dashboard. */

import { useActionState } from 'react';
import { sendVerifyEmailAction, type SendVerifyState } from './verify/send-actions';

const initialState: SendVerifyState = { status: 'idle', message: null };

export function SendVerifyButton({ email }: { email: string }) {
  const [state, action, pending] = useActionState(sendVerifyEmailAction, initialState);

  return (
    <form action={action} style={{ display: 'grid', gap: '0.375rem' }}>
      <input type="hidden" name="email" value={email} />
      <button
        type="submit"
        disabled={pending}
        className="vhu-btn vhu-btn-primary"
        style={{ justifySelf: 'start' }}
      >
        {pending ? 'Sending...' : state.status === 'sent' ? 'Email sent' : 'Send verification email'}
      </button>
      {state.message !== null && (
        <p
          className="vhu-state"
          role="status"
          data-tone={state.status === 'error' ? 'error' : 'ok'}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
