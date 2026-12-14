/**
 * Badge, Banner, EmptyState - feedback primitives.
 *
 * ## Status is never colour alone
 *
 * A red dot means nothing to a colour-blind user or a printed screenshot. Every badge
 * here carries a WORD, with colour as reinforcement. That is a hard rule in design.md
 * and in NFR-006.
 */

import type { ReactNode } from 'react';

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const TONES: Record<Tone, { background: string; color: string; border: string }> = {
  neutral: {
    background: 'var(--color-muted)',
    color: 'var(--color-text-muted)',
    border: 'var(--color-border)',
  },
  success: {
    background: 'var(--color-success-bg)',
    color: 'var(--color-success)',
    border: 'var(--color-success-border)',
  },
  warning: {
    background: 'var(--color-warning-bg)',
    color: 'var(--color-warning)',
    border: 'var(--color-warning-border)',
  },
  danger: {
    background: 'var(--color-danger-bg)',
    color: 'var(--color-danger)',
    border: 'var(--color-danger-border)',
  },
  info: {
    background: 'var(--color-muted)',
    color: 'var(--color-accent)',
    border: 'var(--color-border)',
  },
};

export interface BadgeProps {
  readonly children: ReactNode;
  readonly tone?: Tone;
}

export function Badge({ children, tone = 'neutral' }: BadgeProps) {
  const palette = TONES[tone];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '0.125rem var(--space-2)',
        borderRadius: 'var(--radius-full)',
        border: `1px solid ${palette.border}`,
        background: palette.background,
        color: palette.color,
        fontSize: 'var(--text-xs)',
        fontWeight: 'var(--weight-semibold)',
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}

export interface BannerProps {
  readonly tone?: 'info' | 'success' | 'warning' | 'danger';
  readonly title?: string;
  readonly children: ReactNode;
}

/**
 * An inline message block. Used for "this business is not live", for form feedback and
 * for the empty-state explanation on a manager screen.
 *
 * `role="status"` for ordinary messages and `role="alert"` for errors so a screen reader
 * announces the right one without the user hunting for it.
 */
export function Banner({ tone = 'info', title, children }: BannerProps) {
  const palette = TONES[tone];
  const isError = tone === 'danger';

  return (
    <div
      role={isError ? 'alert' : 'status'}
      style={{
        padding: 'var(--space-3) var(--space-4)',
        background: palette.background,
        border: `1px solid ${palette.border}`,
        borderRadius: 'var(--radius-md)',
        color: palette.color,
        fontSize: 'var(--text-base)',
      }}
    >
      {title !== undefined && (
        <p style={{ margin: 0, fontWeight: 'var(--weight-semibold)' }}>{title}</p>
      )}
      <div style={{ margin: title !== undefined ? 'var(--space-1) 0 0' : 0 }}>{children}</div>
    </div>
  );
}

export interface EmptyStateProps {
  readonly children: ReactNode;
  readonly action?: ReactNode;
}

/**
 * What a screen says when it has nothing to show.
 *
 * L-051: a screen is only signed off once its EMPTY state has been looked at. An empty
 * manager screen must explain what to do next, not sit blank.
 */
export function EmptyState({ children, action }: EmptyStateProps) {
  return (
    <div
      style={{
        display: 'grid',
        gap: 'var(--space-3)',
        justifyItems: 'center',
        textAlign: 'center',
        padding: 'var(--space-8) var(--space-4)',
        color: 'var(--color-text-muted)',
        fontSize: 'var(--text-base)',
      }}
    >
      <div style={{ maxWidth: '28rem' }}>{children}</div>
      {action}
    </div>
  );
}
