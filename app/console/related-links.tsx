/**
 * The "goes with this page" strip.
 *
 * ## Why this exists (client feedback, 2026-12-27)
 *
 * An item's Add-ons tab used to say "Edit the options themselves on the Extras page" -
 * naming a page without linking to it. The owner was on the Menu page, was told about
 * another page, and had to go and find it in a console he does not know. The platform
 * should not name a place without taking you there.
 *
 * Every page now ends with its neighbours. Which ones is decided in
 * `lib/console-links.ts` (`CONSOLE_RELATED`), and the list is **filtered by the same
 * permission check the pages themselves use**, so this can never offer a link a member
 * would 404 on.
 *
 * ## Why it sits at the foot of the page, not beside the title
 *
 * The top of a console page already has the back link and the title. A row of extra
 * links up there would compete with the page's own heading and, on a phone, push the
 * actual content below the fold. At the foot it is the answer to "what now?", asked
 * after the work on the page is done.
 *
 * ## Semantics
 *
 * `<nav aria-label="Related pages">` - a real navigation landmark, distinct from the
 * primary nav, with visible link text (no icon-only links) and a visible heading, so a
 * screen-reader user can jump straight to it or skip it.
 */

import Link from 'next/link';
import { getConsoleContext } from '@/lib/console-context';
import { relatedLinksFor } from '@/lib/console-links';

export async function RelatedLinks({ current }: { current: string }) {
  const context = await getConsoleContext({ allowPendingMfa: true });
  if (!context) return null;

  const links = relatedLinksFor(context.actor, current);
  if (links.length === 0) return null;

  return (
    <nav
      aria-label="Related pages"
      style={{
        display: 'grid',
        gap: 'var(--space-2)',
        marginTop: 'var(--space-8)',
        paddingTop: 'var(--space-4)',
        borderTop: '1px solid var(--color-border)',
      }}
    >
      <h2
        style={{
          margin: 0,
          fontSize: 'var(--text-xs)',
          fontWeight: 'var(--weight-semibold)',
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: 'var(--color-text-subtle)',
        }}
      >
        Also useful here
      </h2>
      <ul
        style={{
          margin: 0,
          padding: 0,
          listStyle: 'none',
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'var(--space-2)',
        }}
      >
        {links.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              className="focus-ring"
              style={{
                display: 'inline-block',
                padding: 'var(--space-2) var(--space-3)',
                borderRadius: 'var(--radius-full)',
                border: '1px solid var(--color-border-strong)',
                background: 'var(--color-surface)',
                color: 'var(--color-text)',
                fontSize: 'var(--text-sm)',
                fontWeight: 'var(--weight-medium)',
                textDecoration: 'none',
              }}
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The same links, but resolved on the client.
 *
 * ## Why this duplicate exists
 *
 * Some screens are client components (`item-panel.tsx`) or sit inside a client tree, so
 * they cannot render an async server component. But the permission filtering must be
 * the same rule — a second, hand-written link with its own `allows()` check would drift
 * from the page guard and eventually offer a 404.
 *
 * So the *list* is still decided on the server: the page (or `RelatedLinks`) passes the
 * already-filtered `links` in, and this component only renders them. It never filters.
 */
export function RelatedLinksList({
  links,
  compact = false,
}: {
  links: readonly { readonly href: string; readonly label: string }[];
  compact?: boolean;
}) {
  if (links.length === 0) return null;

  return (
    <ul
      style={{
        margin: 0,
        padding: 0,
        listStyle: 'none',
        display: 'flex',
        flexWrap: 'wrap',
        gap: compact ? '0.375rem' : 'var(--space-2)',
      }}
    >
      {links.map((link) => (
        <li key={link.href}>
          <Link
            href={link.href}
            className="focus-ring"
            style={{
              display: 'inline-block',
              padding: compact ? '0.1875rem 0.5rem' : 'var(--space-2) var(--space-3)',
              borderRadius: 'var(--radius-full)',
              border: '1px solid var(--color-border-strong)',
              background: 'var(--color-surface)',
              color: 'var(--color-text)',
              fontSize: compact ? '0.75rem' : 'var(--text-sm)',
              fontWeight: 'var(--weight-medium)',
              textDecoration: 'none',
            }}
          >
            {link.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
