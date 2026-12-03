import { NextRequest, NextResponse } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getDefaultDashboardForRole } from '@/lib/supabase/auth-rules';
import { provisionAuthenticatedUserProfile } from '@/lib/supabase/profile-provisioning';

/**
 * Handles Supabase Auth email confirmation callbacks (`/api/auth/callback`).
 * Supports both PKCE (`code`) and token-hash (`token_hash` + `type`) flows,
 * provisions `profiles` + role row using the authenticated user's RLS session,
 * and redirects to the authoritative role dashboard.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin: requestOrigin } = new URL(request.url);
  const forwardedHost = request.headers.get('x-forwarded-host');
  const forwardedProto = request.headers.get('x-forwarded-proto') || 'https';
  const origin = forwardedHost
    ? `${forwardedProto}://${forwardedHost}`
    : process.env.NEXT_PUBLIC_SITE_URL?.trim() || requestOrigin;
  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const otpType = searchParams.get('type') as EmailOtpType | null;

  const supabase = await createSupabaseServerClient();

  if (code) {
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) {
      return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
    }
  } else if (tokenHash && otpType) {
    const { error: verifyError } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: otpType,
    });
    if (verifyError) {
      return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
    }
  } else {
    return NextResponse.redirect(`${origin}/login?error=missing_auth_code`);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
  }

  const provisioned = await provisionAuthenticatedUserProfile(supabase, user);
  if (!provisioned.ok) {
    return NextResponse.redirect(`${origin}/login?error=profile_provisioning_failed`);
  }

  return NextResponse.redirect(
    `${origin}${getDefaultDashboardForRole(provisioned.profile.role)}`
  );
}
