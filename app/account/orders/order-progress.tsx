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
    <ol aria-label="Progress" className="vhu-progress">
      {STATUS_STEPS.map((entry, index) => {
        const done = isStepComplete(index, step);
        const current = index === step && !done;
        const reachable = done || current;
        return (
          <li
            key={entry.status}
            aria-current={current ? 'step' : undefined}
            className="vhu-progress-step"
            data-reachable={reachable}
            data-current={current}
          >
            <span aria-hidden="true" className="vhu-progress-dot">
              {done ? '\u2713' : index + 1}
            </span>
            {entry.label}
          </li>
        );
      })}
    </ol>
  );
}
