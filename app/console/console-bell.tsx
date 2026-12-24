'use client';

/**
 * Notification bell for the console header.
 *
 * The staff member asked: after signing in they could not tell they had an assigned
 * task until they opened the Tasks page. This shows the notice count and the notices
 * themselves, from every console screen.
 *
 * ## Behaviour
 *
 * - Renders the count as a badge on a bell. Zero notices = no badge (an empty badge is
 *   noise).
 * - Clicking the bell opens a small panel listing the open tasks with their title,
 *   a short excerpt of the instructions, and the due time when one is set.
 * - The panel links through to the Tasks page, where the task is completed.
 * - Polls the JSON endpoint every few seconds so a task assigned while the page is open
 *   appears without a refresh - the same pattern the order board uses.
 *
 * ## Accessibility
 *
 * - A real `<button>` with `aria-expanded` and `aria-haspopup`; the panel is a labelled
 *   region.
 * - The count is announced as text ("3 open notices"), not colour alone.
 * - Escape closes the panel and returns focus to the button; a click outside closes it.
 */

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { NoticePayload } from '@/lib/task-notices';

const POLL_MS = 15000;

export function ConsoleBell({ initial }: { initial: NoticePayload }) {
  const [payload, setPayload] = useState<NoticePayload>(initial);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/console/notices', { cache: 'no-store' });
      if (!res.ok) return;
      const next = (await res.json()) as NoticePayload;
      setPayload(next);
    } catch {
      // Offline or transient: keep the last known count rather than flashing to zero.
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onClick = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  const count = payload.count;
  const label = count === 0 ? 'No open notices' : `${count} open notice${count === 1 ? '' : 's'}`;

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((value) => !value)}
        className="focus-ring"
        style={{
          position: 'relative',
          display: 'grid',
          placeItems: 'center',
          width: '2.25rem',
          height: '2.25rem',
          background: 'transparent',
          border: '1px solid rgba(255,255,255,0.3)',
          borderRadius: 'var(--radius-full)',
          color: '#ffffff',
          cursor: 'pointer',
        }}
      >
        <BellIcon />
        {count > 0 && (
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: '-0.3rem',
              right: '-0.3rem',
              minWidth: '1.125rem',
              height: '1.125rem',
              padding: '0 0.25rem',
              display: 'grid',
              placeItems: 'center',
              background: 'var(--color-gold)',
              color: 'var(--color-primary)',
              borderRadius: 'var(--radius-full)',
              fontSize: '0.6875rem',
              fontWeight: 700,
              lineHeight: 1,
              boxSizing: 'border-box',
            }}
          >
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notices"
          style={{
            position: 'absolute',
            right: 0,
            top: 'calc(100% + 0.5rem)',
            width: 'min(22rem, calc(100vw - 2rem))',
            maxHeight: 'min(60vh, 26rem)',
            overflowY: 'auto',
            background: 'var(--color-surface)',
            color: 'var(--color-text)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            boxShadow: 'var(--shadow-lg)',
            zIndex: 70,
          }}
        >
          <div
            style={{
              padding: '0.625rem 0.875rem',
              borderBottom: '1px solid var(--color-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
            }}
          >
            <strong style={{ fontSize: '0.875rem' }}>Notices</strong>
            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{label}</span>
          </div>

          {count === 0 ? (
            <p style={{ margin: 0, padding: '0.875rem', fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
              Nothing waiting for you right now.
            </p>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {payload.notices.map((notice) => (
                <li
                  key={notice.id}
                  style={{ borderBottom: '1px solid var(--color-border)', padding: '0.625rem 0.875rem' }}
                >
                  <Link
                    href="/console/tasks"
                    onClick={() => setOpen(false)}
                    style={{
                      display: 'block',
                      color: 'var(--color-text)',
                      textDecoration: 'none',
                      fontSize: '0.8125rem',
                    }}
                  >
                    <span style={{ display: 'block', fontWeight: 600 }}>{notice.title}</span>
                    {notice.instructions !== null && notice.instructions.trim() !== '' && (
                      <span
                        style={{
                          display: '-webkit-box',
                          marginTop: '0.125rem',
                          color: 'var(--color-text-muted)',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                      >
                        {notice.instructions}
                      </span>
                    )}
                    {notice.dueAt !== null && (
                      <span style={{ display: 'block', marginTop: '0.125rem', color: 'var(--color-text-subtle)', fontSize: '0.75rem' }}>
                        Due {new Date(notice.dueAt).toLocaleString()}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <div style={{ padding: '0.5rem 0.875rem' }}>
            <Link
              href="/console/tasks"
              onClick={() => setOpen(false)}
              style={{
                display: 'inline-block',
                fontSize: '0.8125rem',
                fontWeight: 600,
                color: 'var(--color-accent)',
                textDecoration: 'none',
              }}
            >
              Open the Tasks page
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function BellIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}
