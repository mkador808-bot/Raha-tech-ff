/**
 * Safe Supabase environment configuration helpers for Raha Tech (Next.js).
 *
 * Security rules:
 * - Browser code may ONLY access `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
 * - `SUPABASE_SERVICE_ROLE_KEY` is strictly server-only and throws if accessed in the browser.
 */

export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
}

export function isValidSupabasePublicKeyFormat(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('sb_publishable_') && trimmed.length >= 30) {
    return true;
  }
  const parts = trimmed.split('.');
  return parts.length === 3 && trimmed.startsWith('eyJ') && trimmed.length >= 100;
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
}

export function isSupabaseEnabled(): boolean {
  return process.env.RAHA_USE_SUPABASE === 'true' && isSupabaseConfigured();
}

export function getSupabasePublicConfig(): SupabasePublicConfig {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !anonKey) {
    throw new Error(
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and ' +
        'NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local.'
    );
  }

  if (!isValidSupabasePublicKeyFormat(anonKey)) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_ANON_KEY appears malformed or truncated. Copy the full anon/publishable key from Supabase Dashboard -> Project Settings -> API into .env.local and restart Next.js.'
    );
  }

  return { url, anonKey };
}

export function getSupabaseServiceRoleKey(): string {
  if (typeof window !== 'undefined') {
    throw new Error(
      'Security violation: SUPABASE_SERVICE_ROLE_KEY cannot be accessed in browser code.'
    );
  }

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key) {
    throw new Error(
      'SUPABASE_SERVICE_ROLE_KEY is not set. Configure it in server-side .env.local.'
    );
  }
  return key;
}
