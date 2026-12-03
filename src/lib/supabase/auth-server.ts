import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from './server';
import {
  isRoleAuthorized,
  type AppUserRole,
} from './auth-rules';

export interface ServerAuthUser {
  id: string;
  email: string;
  role: AppUserRole;
  fullName: string;
  phone: string | null;
}

/**
 * Verifies the active Supabase Auth session server-side via `auth.getUser()`
 * and loads the authoritative role from `public.profiles`.
 * Never trusts client-supplied roles or localStorage.
 */
export async function getServerAuthUser(): Promise<ServerAuthUser | null> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, role, full_name, email, phone')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return null;
  }

  return {
    id: profile.id,
    email: profile.email,
    role: profile.role as AppUserRole,
    fullName: profile.full_name,
    phone: profile.phone ?? null,
  };
}

/**
 * Server-side RBAC guard for Next.js Route Handlers.
 * Returns `{ user }` when authorized, or `{ errorResponse }` (401 / 403).
 */
export async function requireServerRole(
  allowedRoles: AppUserRole[]
): Promise<
  | { user: ServerAuthUser; errorResponse?: never }
  | { user?: never; errorResponse: NextResponse }
> {
  const authUser = await getServerAuthUser();
  if (!authUser) {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: 'Authentication required.' },
        { status: 401 }
      ),
    };
  }

  if (!isRoleAuthorized(authUser.role, allowedRoles)) {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: 'Forbidden: insufficient role permissions.' },
        { status: 403 }
      ),
    };
  }

  return { user: authUser };
}
