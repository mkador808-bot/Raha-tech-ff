import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import { hydrateBookings, mapDoctorRow } from '@/lib/supabase/repositories';

const ALLOWED_STATUSES = new Set(['pending', 'approved', 'rejected', 'completed']);

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireServerRole(['patient', 'doctor', 'admin']);
    if (auth.errorResponse) return auth.errorResponse;

    const { id } = await params;
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from('bookings')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    if (!data) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }

    const [booking] = await hydrateBookings(supabase, [data as Record<string, unknown>]);
    const { data: docRow } = await supabase
      .from('doctors')
      .select('*')
      .eq('id', booking.doctorId)
      .maybeSingle();

    return NextResponse.json({
      success: true,
      booking,
      doctor: docRow ? mapDoctorRow(docRow as Record<string, unknown>) : null,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load booking';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireServerRole(['doctor', 'admin']);
    if (auth.errorResponse) return auth.errorResponse;

    const { id } = await params;
    const body = await request.json();
    const status = String(body?.status ?? '').trim();
    const doctorNotes =
      body?.doctorNotes !== undefined ? String(body.doctorNotes) : undefined;

    if (!ALLOWED_STATUSES.has(status)) {
      return NextResponse.json({ success: false, error: 'Invalid booking status.' }, { status: 400 });
    }

    const supabase = await createSupabaseServerClient();
    const { data: existing } = await supabase
      .from('bookings')
      .select('id, appointment_type, booking_number, meeting_link')
      .eq('id', id)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }

    const updatePayload: Record<string, unknown> = { status };
    if (doctorNotes !== undefined) {
      updatePayload.doctor_notes = doctorNotes;
    }
    if (
      status === 'approved' &&
      existing.appointment_type === 'online' &&
      !existing.meeting_link
    ) {
      updatePayload.meeting_link = `https://meet.raha-tech.example/${existing.booking_number}`;
    }

    const { data, error } = await supabase
      .from('bookings')
      .update(updatePayload)
      .eq('id', id)
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Failed to update booking.' },
        { status: 400 }
      );
    }

    const [booking] = await hydrateBookings(supabase, [data as Record<string, unknown>]);
    return NextResponse.json({ success: true, booking });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update booking';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
