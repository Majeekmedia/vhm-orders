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
        style={{
          justifySelf: 'start',
          padding: '0.5rem 0.875rem',
          background: pending ? '#94a3b8' : '#0e1925',
          color: '#ffffff',
          border: 'none',
          borderRadius: 8,
          fontSize: '0.8125rem',
          fontWeight: 700,
          cursor: pending ? 'not-allowed' : 'pointer',
        }}
      >
        {pending ? 'Sending...' : state.status === 'sent' ? 'Email sent' : 'Send verification email'}
      </button>
      {state.message !== null && (
        <p
          role="status"
          style={{
            margin: 0,
            fontSize: '0.75rem',
            color: state.status === 'error' ? '#991b1b' : '#1f6f4a',
          }}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}
