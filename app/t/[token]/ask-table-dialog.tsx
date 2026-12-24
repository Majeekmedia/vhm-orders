'use client';

/**
 * "Which table are you at?" dialog on a venue QR scan (FR-020d, client decision
 * 2026-12-24).
 *
 * ## Why a dialog and not a page in between
 *
 * The guest scanned a QR to see the menu. Showing an empty "pick your table first" page
 * would hide the thing they came for. The menu renders behind this dialog, so they can
 * already see what is on offer; the dialog only insists on an answer before they can add
 * anything to a cart - because the food has to be carried to the right place.
 *
 * ## Why it navigates to `?table=<id>` rather than holding state
 *
 * The answer belongs in the URL so the server renders the page with the table already
 * established. That means a reload keeps the table, a shared link keeps it, and the
 * server is the one that validates the table actually belongs to this venue.
 *
 * ## Why the picker is a real form control
 *
 * A `<select>` works with a keyboard, a screen reader and a thumb. A custom dropdown
 * would have to reimplement all three.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ScanTable } from '@/lib/customer-menu';

export function AskTableDialog({
  slug,
  token,
  venueName,
  tables,
}: {
  slug: string;
  token: string;
  venueName: string;
  tables: readonly ScanTable[];
}) {
  const router = useRouter();
  const [chosenId, setChosenId] = useState(tables[0]?.id ?? '');
  const [going, setGoing] = useState(false);

  function confirm(): void {
    if (chosenId === '') return;
    setGoing(true);
    router.push(`/${slug}/t/${token}?table=${chosenId}`);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ask-table-heading"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        background: 'rgba(15, 23, 42, 0.55)',
        display: 'grid',
        placeItems: 'center',
        padding: '1rem',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '24rem',
          padding: '1.25rem',
          borderRadius: '1rem',
          background: '#ffffff',
          color: '#0f172a',
          boxShadow: '0 20px 40px rgba(15, 23, 42, 0.25)',
          fontFamily: 'var(--font-body), system-ui, sans-serif',
        }}
      >
        <h2
          id="ask-table-heading"
          style={{
            margin: 0,
            fontFamily: 'var(--font-display), Georgia, serif',
            fontSize: '1.25rem',
            fontWeight: 700,
          }}
        >
          Which table are you at?
        </h2>
        <p style={{ margin: '0.375rem 0 0.875rem', fontSize: '0.875rem', color: '#475569' }}>
          {venueName} carries your order to your table, so we need to know where you are.
        </p>

        <label
          htmlFor="ask-table-choice"
          style={{ display: 'block', fontSize: '0.8125rem', fontWeight: 600 }}
        >
          Your table
        </label>
        <select
          id="ask-table-choice"
          value={chosenId}
          onChange={(event) => setChosenId(event.target.value)}
          style={{
            width: '100%',
            marginTop: '0.375rem',
            padding: '0.625rem 0.75rem',
            borderRadius: '0.625rem',
            border: '1px solid #cbd5e1',
            background: '#ffffff',
            color: '#0f172a',
            fontSize: '0.9375rem',
            fontFamily: 'inherit',
          }}
        >
          {tables.map((table) => (
            <option key={table.id} value={table.id}>
              {table.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={confirm}
          disabled={going || chosenId === ''}
          style={{
            width: '100%',
            marginTop: '0.875rem',
            padding: '0.875rem 1rem',
            border: 'none',
            borderRadius: '0.75rem',
            background: '#0f172a',
            color: '#ffffff',
            fontSize: '1rem',
            fontWeight: 700,
            fontFamily: 'inherit',
            cursor: going ? 'not-allowed' : 'pointer',
          }}
        >
          {going ? 'Opening the menu…' : `Continue to the menu`}
        </button>
      </div>
    </div>
  );
}
