import Link from 'next/link';
import type { Actor } from '@/lib/policy';
import { consoleHomeHref } from '@/lib/console-links';

/**
 * The "back" link on a console page.
 *
 * It used to be a literal `href="/console"`. For a shift worker (waiter, kitchen,
 * bartender, front desk) that was a dead link: the overview redirects anyone without
 * `report.sales` straight back to the orders board, so clicking "Back to console" on
 * the board reloaded the board and looked broken (reported 2026-12-27).
 *
 * `consoleHomeHref` decides the real home: the overview for people who can see a
 * dashboard, otherwise the orders board (or tasks). A page that IS the home renders
 * nothing, so there is never a link to where you already are.
 */
export function ConsoleBackLink({ actor, current = '' }: { actor: Actor; current?: string }) {
  const href = consoleHomeHref(actor);
  if (href === null || href === current) return null;

  const label =
    href === '/console'
      ? '← Back to console'
      : href === '/console/orders'
        ? '← Back to the board'
        : href === '/console/tasks'
          ? '← Back to tasks'
          : '← Security';

  return (
    <Link href={href} style={{ color: 'var(--color-accent)' }}>
      {label}
    </Link>
  );
}
