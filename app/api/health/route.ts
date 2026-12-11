/**
 * Health endpoint.
 *
 * Reports only what is safe to report publicly: runtime versions and which
 * configuration variables are present. It never returns a value, never returns a
 * stack trace, and never touches the database yet (that arrives with M2).
 *
 * Returns 200 when the app is correctly bootstrapped, 503 when configuration is
 * invalid — so a deploy can be gated on this instead of on a human noticing.
 */

import { NextResponse } from 'next/server';
import { collectEnvIssues, envPresence } from '@/lib/env';

export const dynamic = 'force-dynamic';

export function GET(): NextResponse {
  const issues = collectEnvIssues();
  const healthy = issues.length === 0;

  const body = {
    status: healthy ? 'ok' : 'degraded',
    service: 'vhm-orders',
    runtime: {
      node: process.version,
      // The Vercel build image sets this; locally it is usually absent.
      environment: process.env.VERCEL_ENV ?? 'local',
    },
    checks: {
      configuration: healthy ? 'ok' : 'invalid',
    },
    // Problems are reported by variable NAME, never by value.
    issues,
    // Presence flags let an operator see what is wired without exposing it.
    configured: envPresence(),
  };

  return NextResponse.json(body, { status: healthy ? 200 : 503 });
}
