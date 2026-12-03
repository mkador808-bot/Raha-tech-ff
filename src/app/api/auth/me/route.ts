import { NextResponse } from 'next/server';
import { getServerAuthUser } from '@/lib/supabase/auth-server';

/**
 * Returns the server-verified authenticated user and authoritative profile role.
 */
export async function GET() {
  try {
    const user = await getServerAuthUser();
    if (!user) {
      return NextResponse.json(
        { success: false, user: null, error: 'Not authenticated' },
        { status: 401 }
      );
    }
    return NextResponse.json({ success: true, user });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to verify session';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
