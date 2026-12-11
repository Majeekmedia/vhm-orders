/**
 * Supabase clients.
 *
 * Three distinct clients, deliberately separated because they carry different
 * authority. Mixing them up is how a service-role key ends up in a browser bundle.
 *
 *   getServiceClient()  — server only. Bypasses RLS. Never import from a client
 *                         component.
 *   getServerClient()   — server, authenticated as the signed-in user so RLS applies.
 *   getBrowserClient()  — browser, anon key only, RLS applies.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

let serviceClient: SupabaseClient | null = null;

/**
 * Service-role client. **Server only.**
 *
 * Bypasses row-level security entirely, so every caller is responsible for its own
 * authorisation check via `lib/policy.ts`. Cached per process because creating a
 * client per request wastes a connection.
 */
export function getServiceClient(): SupabaseClient {
  if (serviceClient) return serviceClient;

  serviceClient = createClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('SUPABASE_SERVICE_ROLE_KEY'),
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { 'x-vhm-client': 'service' } },
    },
  );
  return serviceClient;
}

/**
 * Server client bound to the signed-in user's session, so RLS applies.
 *
 * Falls back to the anon key when there is no session, which yields read access
 * only where a policy allows `anon`.
 */
export async function getServerClient(): Promise<SupabaseClient> {
  const cookieStore = await cookies();

  return createServerClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Called from a server component, where cookies are read-only.
            // Session refresh is handled by middleware, so this is safe to ignore.
          }
        },
      },
    },
  );
}
