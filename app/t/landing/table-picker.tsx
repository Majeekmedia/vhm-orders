'use client';

/**
 * "Which table are you at?" - the hand-off from the landing page to a table session.
 *
 * ## Why two steps
 *
 * Choosing a table is a claim about physical reality: the food is carried to it. A single
 * tap that opened an order would let a guest who mis-taps send a meal to the wrong table,
 * and the staff would have no way to know it was a mistake. So the guest picks, then
 * confirms the label back ("You are at Table 4"), and only then is the session opened.
 *
 * That two-step shape is the requirement (FR-009a), not a preference.
 *
 * ## Why it navigates to the QR URL rather than a special path
 *
 * Confirming sends the guest to `/<slug>/t/<token>` - exactly the URL the sticker on the
 * table encodes. So there is one ordering experience, not two, and anything that works
 * from a scan works from here. It also means the table hand-off cannot drift away from
 * the scan path over time.
 *
 * ## Why the picker is a real form control
 *
 * A `<select>` works with a keyboard, a screen reader and a thumb. A custom dropdown would
 * have to reimplement all three.
 */

import { useState } from 'react';
import type { SelectableTable } from '@/lib/landing-page';

export function TablePicker({
  slug,
  tables,
}: {
  slug: string;
  tables: readonly SelectableTable[];
}) {
  const [chosenId, setChosenId] = useState(tables[0]?.id ?? '');
  const [confirming, setConfirming] = useState(false);

  const chosen = tables.find((table) => table.id === chosenId) ?? null;

  if (tables.length === 0) {
    return (
      <section
        aria-label="Ordering"
        style={{
          margin: '0 var(--sf-gutter)',
          padding: '1rem',
          borderRadius: '1rem',
          background: 'var(--sf-tint)',
          border: '1px solid var(--sf-border)',
          fontSize: '0.875rem',
          color: 'var(--sf-text)',
        }}
      >
        <p style={{ margin: 0, fontWeight: 600 }}>Ordering is not open right now</p>
        <p style={{ margin: '0.25rem 0 0', color: 'var(--sf-text-muted)' }}>
          No table is taking orders at the moment. Please ask a member of staff, or scan the
          QR code on your table when it is ready.
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label="Order from your table"
      style={{
        margin: '0 var(--sf-gutter)',
        padding: '1.25rem',
        borderRadius: '1rem',
        background: 'var(--sf-surface)',
        border: '1px solid var(--sf-border)',
        boxShadow: '0 1px 3px rgba(26,20,16,0.06)',
      }}
    >
      <h2
        style={{
          margin: 0,
          fontFamily: 'var(--font-display), Georgia, serif',
          fontSize: '1.25rem',
          fontWeight: 700,
          color: 'var(--sf-text)',
        }}
      >
        Order from your table
      </h2>

      {!confirming && (
        <>
          <p
            style={{
              margin: '0.375rem 0 0.875rem',
              fontSize: '0.875rem',
              color: 'var(--sf-text-muted)',
            }}
          >
            Choose the table number on your table, or scan the QR code if you would rather.
          </p>

          <div style={{ display: 'grid', gap: '0.5rem' }}>
            <label
              htmlFor="tableChoice"
              style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--sf-text)' }}
            >
              Your table
            </label>
            <select
              id="tableChoice"
              className="sf-focus"
              value={chosenId}
              onChange={(event) => setChosenId(event.target.value)}
              style={{
                width: '100%',
                padding: '0.625rem 0.75rem',
                borderRadius: '0.625rem',
                border: '1px solid var(--sf-border)',
                background: 'var(--sf-canvas)',
                color: 'var(--sf-text)',
                fontSize: '0.9375rem',
                fontFamily: 'inherit',
              }}
            >
              {tables.map((table) => (
                <option key={table.id} value={table.id}>
                  {table.venueName !== '' ? `${table.venueName} - ` : ''}
                  {table.label}
                  {table.hasOpenBill ? ' (bill open)' : ''}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setConfirming(true)}
            disabled={chosen === null}
            className="sf-focus"
            style={{
              width: '100%',
              marginTop: '0.875rem',
              padding: '0.875rem 1rem',
              border: 'none',
              borderRadius: '0.75rem',
              background: 'var(--sf-primary)',
              color: 'var(--sf-on-primary)',
              fontSize: '1rem',
              fontWeight: 700,
              fontFamily: 'inherit',
              cursor: chosen === null ? 'not-allowed' : 'pointer',
            }}
          >
            Continue
          </button>
        </>
      )}

      {confirming && chosen !== null && (
        <>
          <p
            style={{
              margin: '0.375rem 0 0.875rem',
              fontSize: '0.875rem',
              color: 'var(--sf-text-muted)',
            }}
          >
            Please check this is right - the food is brought to this table.
          </p>

          <p
            style={{
              margin: '0 0 0.875rem',
              padding: '1rem',
              borderRadius: '0.75rem',
              background: 'var(--sf-tint)',
              border: '1px solid var(--sf-border)',
              fontFamily: 'var(--font-display), Georgia, serif',
              fontSize: '1.375rem',
              fontWeight: 700,
              textAlign: 'center',
              color: 'var(--sf-text)',
            }}
          >
            You are at {chosen.label}
            {chosen.venueName !== '' && (
              <span
                style={{
                  display: 'block',
                  marginTop: '0.125rem',
                  fontFamily: 'var(--font-body), system-ui, sans-serif',
                  fontSize: '0.8125rem',
                  fontWeight: 400,
                  color: 'var(--sf-text-muted)',
                }}
              >
                {chosen.venueName}
              </span>
            )}
          </p>

          <div style={{ display: 'grid', gap: '0.5rem' }}>
            <a
              href={`/${slug}/t/${chosen.qrToken}`}
              className="sf-focus"
              style={{
                display: 'block',
                padding: '0.875rem 1rem',
                borderRadius: '0.75rem',
                background: 'var(--sf-primary)',
                color: 'var(--sf-on-primary)',
                fontSize: '1rem',
                fontWeight: 700,
                textAlign: 'center',
                textDecoration: 'none',
              }}
            >
              Yes, start my order
            </a>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="sf-focus"
              style={{
                padding: '0.625rem 1rem',
                borderRadius: '0.75rem',
                border: '1px solid var(--sf-border)',
                background: 'transparent',
                color: 'var(--sf-text)',
                fontSize: '0.875rem',
                fontWeight: 600,
                fontFamily: 'inherit',
                cursor: 'pointer',
              }}
            >
              No, change table
            </button>
          </div>
        </>
      )}
    </section>
  );
}
