import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { provisionAuthenticatedUserProfile } from '@/lib/supabase/profile-provisioning';

/**
 * Provisions the authenticated user's `public.profiles` and role-specific
 * (`public.patients` or `public.doctors`) rows using the user's own RLS-scoped
 * Supabase session (never bypasses RLS or uses service_role).
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json(
        { success: false, error: 'Authentication required.' },
        { status: 401 }
      );
    }

    let body: Record<string, unknown> = {};
    try {
      const parsed = await request.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      // Allow empty request body when provisioning from auth user_metadata
      body = {};
    }

    const result = await provisionAuthenticatedUserProfile(supabase, user, body);

    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json({
      success: true,
      profile: result.profile,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to provision profile';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
