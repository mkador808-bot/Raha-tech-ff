import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import { generateBookingNumber, hydrateBookings } from '@/lib/supabase/repositories';

export async function GET() {
  try {
    const auth = await requireServerRole(['patient', 'doctor', 'admin']);
    if (auth.errorResponse) return auth.errorResponse;

    const supabase = await createSupabaseServerClient();
    let query = supabase
      .from('bookings')
      .select('*')
      .order('created_at', { ascending: false });

    if (auth.user.role === 'patient') {
      query = query.eq('patient_id', auth.user.id);
    } else if (auth.user.role === 'doctor') {
      query = query.eq('doctor_id', auth.user.id);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }

    const bookings = await hydrateBookings(
      supabase,
      (data ?? []) as Record<string, unknown>[]
    );

    return NextResponse.json({ success: true, count: bookings.length, bookings });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to fetch bookings';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireServerRole(['patient']);
    if (auth.errorResponse) return auth.errorResponse;

    const body = await request.json();
    const doctorId = String(body?.doctorId ?? '').trim();
    const appointmentType = body?.appointmentType === 'physical' ? 'physical' : 'online';
    const scheduledDate = String(body?.date ?? '').trim();
    const timeSlot = String(body?.timeSlot ?? '').trim();
    const complaintSummary = String(body?.complaintSummary ?? '').trim();
    const specialtyId = String(body?.specialtyId ?? 'orthopedic').trim();
    const price = Number(body?.price ?? 0);

    if (!doctorId || !scheduledDate || !timeSlot || !complaintSummary) {
      return NextResponse.json(
        { success: false, error: 'Doctor, date, time slot, and complaint summary are required.' },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();

    const { data, error } = await supabase
      .from('bookings')
      .insert({
        booking_number: generateBookingNumber(),
        patient_id: auth.user.id,
        doctor_id: doctorId,
        appointment_type: appointmentType,
        scheduled_date: scheduledDate,
        time_slot: timeSlot,
        price: Number.isFinite(price) && price >= 0 ? price : 0,
        status: 'pending',
        complaint_summary: complaintSummary,
        specialty_id: specialtyId,
      })
      .select('*')
      .single();

    if (error || !data) {
      return NextResponse.json(
        {
          success: false,
          error:
            error?.message ||
            'Could not create booking. Ensure the selected doctor is verified.',
        },
        { status: 400 }
      );
    }

    const [hydrated] = await hydrateBookings(supabase, [data as Record<string, unknown>]);
    return NextResponse.json({ success: true, booking: hydrated }, { status: 201 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to create booking';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
