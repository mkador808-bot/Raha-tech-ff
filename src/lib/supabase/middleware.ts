import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { getSupabasePublicConfig, isSupabaseConfigured } from './config';
import {
  getDefaultDashboardForRole,
  getRouteAccessRequirement,
  isRoleAuthorized,
  type AppUserRole,
} from './auth-rules';

/**
 * Refreshes the Supabase Auth session cookie and enforces server-side route
 * authentication and patient/doctor role checks in Next.js middleware.
 */
export async function updateSupabaseSession(
  request: NextRequest
): Promise<NextResponse> {
  let response = NextResponse.next({ request });

  if (!isSupabaseConfigured()) {
    return response;
  }

  const { url, anonKey } = getSupabasePublicConfig();
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const requirement = getRouteAccessRequirement(pathname);

  if (!requirement.required) {
    return response;
  }

  if (!user) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Authoritative server-side role lookup from public.profiles (RLS-protected)
  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  const userRole = (profile?.role as AppUserRole | undefined) ?? null;

  if (!isRoleAuthorized(userRole, requirement.allowedRoles)) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = userRole
      ? getDefaultDashboardForRole(userRole)
      : '/login';
    return NextResponse.redirect(redirectUrl);
  }

  return response;
}
