import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import type { PrivateBucket } from '@/lib/supabase/storage';

const ALLOWED_BUCKETS = new Set<PrivateBucket>(['medical-reports', 'doctor-credentials']);

export async function GET(request: NextRequest) {
  try {
    const auth = await requireServerRole(['patient', 'doctor', 'admin']);
    if (auth.errorResponse) return auth.errorResponse;

    const { searchParams } = new URL(request.url);
    const bucket = searchParams.get('bucket') as PrivateBucket | null;
    const filePath = (searchParams.get('path') ?? '').trim();

    if (!bucket || !ALLOWED_BUCKETS.has(bucket) || !filePath) {
      return NextResponse.json(
        { success: false, error: 'Valid bucket and path are required.' },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(filePath, 60);

    if (error || !data?.signedUrl) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Unable to generate signed URL.' },
        { status: 403 }
      );
    }

    return NextResponse.json({ success: true, signedUrl: data.signedUrl, expiresIn: 60 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to create signed URL';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
