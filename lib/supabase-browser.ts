/**
 * Browser Supabase client (anon key only) for Realtime (FR-038).
 *
 * Kept in its own module, separate from `lib/supabase.ts`, because that file imports
 * `next/headers` (server-only) and cannot be pulled into a client component.
 *
 * Lazy singleton: it reads the two public env vars that are safe to expose. RLS still
 * applies, so a subscriber only receives rows this signed-in user may read. If the env
 * is missing the caller falls back to polling.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let browserClient: SupabaseClient | null = null;

export function getBrowserClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  if (browserClient) return browserClient;
  browserClient = createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true },
  });
  return browserClient;
}
