/**
 * Environment validation.
 *
 * The app must refuse to start with a missing or malformed configuration rather
 * than failing later, halfway through an order. Every variable is validated once
 * at import time and exported as a typed object, so no other module needs to read
 * `process.env` or handle `undefined`.
 *
 * Secrets are never logged here — only their names are reported as missing.
 */

interface EnvSpec {
  readonly key: string;
  readonly required: boolean;
  /** Whether the value is exposed to the browser bundle. */
  readonly public: boolean;
  readonly description: string;
  readonly validate?: (value: string) => string | null;
}

const isUrl = (value: string): string | null => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? null
      : 'must be an http(s) URL';
  } catch {
    return 'is not a valid URL';
  }
};

const isNonEmpty = (value: string): string | null =>
  value.trim().length === 0 ? 'must not be empty' : null;

/**
 * The full environment contract.
 *
 * Variables that belong to a later milestone are listed as optional so the app
 * can boot during M1 without pretending the payment integration exists. Each one
 * is required by the milestone named in its description.
 */
const SPEC: readonly EnvSpec[] = [
  {
    key: 'NEXT_PUBLIC_SUPABASE_URL',
    required: false,
    public: true,
    description: 'Supabase project URL (required from M2)',
    validate: isUrl,
  },
  {
    key: 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    required: false,
    public: true,
    description: 'Supabase anon key — safe for the browser (required from M2)',
    validate: isNonEmpty,
  },
  {
    key: 'SUPABASE_SERVICE_ROLE_KEY',
    required: false,
    public: false,
    description: 'Supabase service-role key — server only, never in a client bundle (M2)',
    validate: isNonEmpty,
  },
  {
    key: 'PLATFORM_BASE_DOMAIN',
    required: false,
    public: true,
    description:
      'Tenant namespace root, e.g. order.vhm.ng so a business slug resolves as <slug>.order.vhm.ng (required from M2)',
    validate: isNonEmpty,
  },
  {
    key: 'PAYSTACK_SECRET_KEY',
    required: false,
    public: false,
    description: 'Paystack secret key — server only (required from M8)',
    validate: isNonEmpty,
  },
  {
    key: 'PAYSTACK_WEBHOOK_SECRET',
    required: false,
    public: false,
    description: 'Paystack webhook signing secret (required from M8)',
    validate: isNonEmpty,
  },
  {
    key: 'CRON_SECRET',
    required: false,
    public: false,
    description: 'Shared secret for scheduled job endpoints (required from M6)',
    validate: isNonEmpty,
  },
  {
    key: 'NEXT_PUBLIC_VAPID_PUBLIC_KEY',
    required: false,
    public: true,
    description:
      'Web Push VAPID public key — safe for the browser (FR-039/FR-064; optional, push is best-effort)',
    validate: isNonEmpty,
  },
  {
    key: 'VAPID_PRIVATE_KEY',
    required: false,
    public: false,
    description: 'Web Push VAPID private key — server only, never in a client bundle (FR-039/FR-064)',
    validate: isNonEmpty,
  },
  {
    key: 'VAPID_SUBJECT',
    required: false,
    public: false,
    description:
      'Web Push VAPID subject (a mailto: or https: contact the push service can use); defaults to the platform domain',
    validate: isNonEmpty,
  },
  {
    key: 'SMTP_HOST',
    required: false,
    public: false,
    description: 'SMTP host for outbound email (e.g. smtp.zoho.com); optional, email is skipped when unset',
    validate: isNonEmpty,
  },
  {
    key: 'SMTP_PORT',
    required: false,
    public: false,
    description: 'SMTP port (465 for implicit TLS, 587 for STARTTLS)',
    validate: isNonEmpty,
  },
  {
    key: 'SMTP_USER',
    required: false,
    public: false,
    description: 'SMTP username (e.g. order@vhm.ng) - server only, never in a client bundle',
    validate: isNonEmpty,
  },
  {
    key: 'SMTP_PASS',
    required: false,
    public: false,
    description: 'SMTP password or app-specific password - server only, never in a client bundle',
    validate: isNonEmpty,
  },
  {
    key: 'SMTP_FROM_NAME',
    required: false,
    public: false,
    description: 'Display name for outbound email (defaults to Village Headmaster)',
    validate: isNonEmpty,
  },
  {
    key: 'SMTP_FROM_EMAIL',
    required: false,
    public: false,
    description: 'From address for outbound email (defaults to SMTP_USER)',
    validate: isNonEmpty,
  },
] as const;

export interface EnvIssue {
  readonly key: string;
  readonly problem: string;
}

/**
 * Validate the environment without throwing.
 *
 * Returned rather than thrown so the health endpoint can report a precise
 * diagnosis instead of the process dying with a stack trace.
 */
export function collectEnvIssues(source: NodeJS.ProcessEnv = process.env): EnvIssue[] {
  const issues: EnvIssue[] = [];
  for (const spec of SPEC) {
    const raw = source[spec.key];
    const value = typeof raw === 'string' ? raw.trim() : '';

    if (value === '') {
      if (spec.required) {
        issues.push({ key: spec.key, problem: 'is required but missing or empty' });
      }
      continue;
    }

    const problem = spec.validate?.(value) ?? null;
    if (problem !== null) {
      // Report the problem, never the value: a malformed secret is still a secret.
      issues.push({ key: spec.key, problem });
    }
  }
  return issues;
}

/**
 * Fail fast. Called from the health route and from any module that cannot
 * function without configuration.
 */
export function assertEnv(source: NodeJS.ProcessEnv = process.env): void {
  const issues = collectEnvIssues(source);
  if (issues.length > 0) {
    const detail = issues.map((issue) => `  ${issue.key} ${issue.problem}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${detail}`);
  }
}

/** Variables that must never reach the browser. Used by the build-time guard. */
export const SERVER_ONLY_KEYS: readonly string[] = SPEC.filter((spec) => !spec.public).map(
  (spec) => spec.key,
);

/** Which variables are configured, for the health endpoint. Names only, no values. */
export function envPresence(source: NodeJS.ProcessEnv = process.env): Record<string, boolean> {
  const presence: Record<string, boolean> = {};
  for (const spec of SPEC) {
    const raw = source[spec.key];
    presence[spec.key] = typeof raw === 'string' && raw.trim().length > 0;
  }
  return presence;
}
