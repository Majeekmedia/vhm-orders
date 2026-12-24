/**
 * Card, SectionHeader, Panel - structure primitives.
 *
 * These replace the ad-hoc `border: 1px solid var(--color-border); borderRadius: 8` objects that
 * repeated across the console. A card is a surface with a border; a panel is a card with
 * a header; both are defined once.
 */

import type { ReactNode } from 'react';

export interface CardProps {
  readonly children: ReactNode;
  readonly style?: React.CSSProperties;
}

export function Card({ children, style }: CardProps) {
  return (
    <div
      style={{
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-lg)',
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export interface PanelProps {
  readonly title: ReactNode;
  readonly meta?: ReactNode;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly style?: React.CSSProperties;
  readonly bodyStyle?: React.CSSProperties;
}

/**
 * A card with a header strip. Used for every manager section (Venues, Stock, Roles),
 * so a list always looks the same wherever it appears.
 */
export function Panel({ title, meta, actions, children, style, bodyStyle }: PanelProps) {
  return (
    <section
      style={{
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-lg)',
        overflow: 'hidden',
        ...style,
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--space-3)',
          flexWrap: 'wrap',
          padding: 'var(--space-3) var(--space-4)',
          background: 'var(--color-muted)',
          borderBottom: '1px solid var(--color-border)',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontSize: 'var(--text-md)', fontWeight: 'var(--weight-bold)' }}>
            {title}
          </h3>
          {meta !== undefined && (
            <p
              style={{
                margin: '0.125rem 0 0',
                fontSize: 'var(--text-xs)',
                color: 'var(--color-text-subtle)',
              }}
            >
              {meta}
            </p>
          )}
        </div>
        {actions !== undefined && (
          <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>{actions}</div>
        )}
      </header>
      <div style={{ padding: 'var(--space-4)', ...bodyStyle }}>{children}</div>
    </section>
  );
}

export interface SectionHeaderProps {
  readonly title: ReactNode;
  readonly count?: number;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
}

/** The top-of-page heading block, used by every console screen. */
export function SectionHeader({ title, count, description, actions }: SectionHeaderProps) {
  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 'var(--space-4)',
        flexWrap: 'wrap',
        marginBottom: 'var(--space-6)',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <h1 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontSize: 'var(--text-2xl)', fontWeight: 'var(--weight-bold)', lineHeight: 'var(--leading-heading)', letterSpacing: '-0.01em' }}>
          {title}
          {count !== undefined && (
            <span
              style={{
                marginLeft: 'var(--space-2)',
                fontSize: 'var(--text-base)',
                fontWeight: 'var(--weight-normal)',
                color: 'var(--color-text-subtle)',
              }}
            >
              {count}
            </span>
          )}
        </h1>
        {description !== undefined && (
          <p
            style={{
              margin: 'var(--space-1) 0 0',
              fontSize: 'var(--text-base)',
              color: 'var(--color-text-muted)',
            }}
          >
            {description}
          </p>
        )}
      </div>
      {actions !== undefined && (
        <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>{actions}</div>
      )}
    </header>
  );
}
