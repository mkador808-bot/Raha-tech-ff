import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireServerRole } from '@/lib/supabase/auth-server';

/**
 * Admin-only endpoint for reviewing doctor credential submissions and
 * approving or rejecting `doctors.is_verified_admin`.
 */
export async function GET() {
  try {
    const auth = await requireServerRole(['admin']);
    if (auth.errorResponse) return auth.errorResponse;

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from('doctor_verification_documents')
      .select(
        '*, doctors:doctor_id (id, name_ar, name_en, email, primary_specialty, governorate, is_verified_admin)'
      )
      .order('created_at', { ascending: false });

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, documents: data ?? [] });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load verifications';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireServerRole(['admin']);
    if (auth.errorResponse) return auth.errorResponse;

    const body = await request.json();
    const documentId = String(body?.documentId ?? '').trim();
    const decision = body?.decision === 'approved' ? 'approved' : body?.decision === 'rejected' ? 'rejected' : null;
    const reviewNotes = String(body?.reviewNotes ?? '').trim();

    if (!documentId || !decision) {
      return NextResponse.json(
        { success: false, error: 'documentId and decision (approved|rejected) are required.' },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data: docRow, error: updateErr } = await supabase
      .from('doctor_verification_documents')
      .update({
        review_status: decision,
        reviewed_by: auth.user.id,
        reviewed_at: new Date().toISOString(),
        review_notes: reviewNotes || null,
      })
      .eq('id', documentId)
      .select('id, doctor_id, review_status')
      .single();

    if (updateErr || !docRow) {
      return NextResponse.json(
        { success: false, error: updateErr?.message || 'Document not found.' },
        { status: 400 }
      );
    }

    const { error: docVerifyErr } = await supabase
      .from('doctors')
      .update({ is_verified_admin: decision === 'approved' })
      .eq('id', docRow.doctor_id);

    if (docVerifyErr) {
      return NextResponse.json(
        { success: false, error: docVerifyErr.message },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      document: docRow,
      isVerifiedAdmin: decision === 'approved',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update verification';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
