import { isStepComplete, stepIndexFor } from '@/lib/order-status';
import { STATUS_STEPS } from '@/lib/order-status';

/**
 * The five-step fulfilment progress, reused on the account order detail page so a
 * customer sees the same steps as the public status page - built from the one
 * `STATUS_STEPS` list and the same `isStepComplete` rule (the last step ticks when the
 * order has actually reached it).
 *
 * Presentational only: no polling here. The account page is a record of a past or
 * live order; a customer wanting live updates uses the public status link (which polls).
 */
export function OrderProgress({ status }: { status: string }) {
  const step = stepIndexFor(status);
  if (step < 0) return null;

  return (
    <ol
      aria-label="Progress"
      style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 'var(--space-2)' }}
    >
      {STATUS_STEPS.map((entry, index) => {
        const done = isStepComplete(index, step);
        const current = index === step && !done;
        const reachable = done || current;
        return (
          <li
            key={entry.status}
            aria-current={current ? 'step' : undefined}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--space-3)',
              fontSize: 'var(--text-base)',
              fontWeight: current ? 'var(--weight-bold)' : 'var(--weight-normal)',
              color: reachable ? 'var(--color-text)' : 'var(--color-text-subtle)',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: '1.375rem',
                height: '1.375rem',
                borderRadius: 'var(--radius-full)',
                display: 'grid',
                placeItems: 'center',
                fontSize: '0.6875rem',
                fontWeight: 'var(--weight-bold)',
                background: reachable ? 'var(--color-success)' : 'var(--color-muted)',
                color: reachable ? 'var(--color-on-primary)' : 'var(--color-text-subtle)',
                flexShrink: 0,
              }}
            >
              {done ? '\u2713' : index + 1}
            </span>
            {entry.label}
          </li>
        );
      })}
    </ol>
  );
}
