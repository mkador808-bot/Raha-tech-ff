import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import { generateBookingNumber, hydrateBookings } from '@/lib/supabase/repositories';
import {
  generateAvailableSlotsForRange,
  normalizeTimeHHMM,
  type BookedSlotRecord,
  type DoctorAvailabilityException,
  type DoctorAvailabilityRule,
  type SlotDurationMinutes,
} from '@/lib/scheduling/slots';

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
    const appointmentDate = String(body?.date ?? '').trim();
    const timeSlot = String(body?.timeSlot ?? '').trim();
    const complaintSummary = String(body?.complaintSummary ?? '').trim();
    const specialtyId = String(body?.specialtyId ?? 'orthopedic').trim();
    const price = Number(body?.price ?? 0);

    if (!doctorId || !appointmentDate || !timeSlot || !complaintSummary) {
      return NextResponse.json(
        { success: false, error: 'Doctor, date, time slot, and complaint summary are required.' },
        { status: 400 }
      );
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(appointmentDate)) {
      return NextResponse.json(
        { success: false, error: 'Invalid appointment date format (expected YYYY-MM-DD).' },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();

    // Verify requested slot is genuinely available on the doctor's ACTIVE schedule
    const [{ data: rulesData }, { data: excData }, { data: bookedData }] = await Promise.all([
      supabase
        .from('doctor_availability_rules')
        .select('*')
        .eq('doctor_id', doctorId)
        .eq('appointment_type', appointmentType)
        .eq('is_active', true),
      supabase
        .from('doctor_availability_exceptions')
        .select('*')
        .eq('doctor_id', doctorId)
        .eq('exception_date', appointmentDate),
      supabase.rpc('get_doctor_booked_slots', {
        p_doctor_id: doctorId,
        p_start_date: appointmentDate,
        p_end_date: appointmentDate,
      }),
    ]);

    const activeRules: DoctorAvailabilityRule[] = (rulesData ?? []).map((row) => ({
      appointmentType: row.appointment_type === 'online' ? 'online' : 'physical',
      dayOfWeek: Number(row.day_of_week),
      startTime: normalizeTimeHHMM(String(row.start_time)),
      endTime: normalizeTimeHHMM(String(row.end_time)),
      slotDurationMinutes: Number(row.slot_duration_minutes ?? 30) as SlotDurationMinutes,
      isActive: Boolean(row.is_active),
      isDefaultDraft: Boolean(row.is_default_draft),
    }));

    const exceptions: DoctorAvailabilityException[] = (excData ?? []).map((row) => ({
      exceptionDate: String(row.exception_date),
      appointmentType:
        row.appointment_type === 'online' || row.appointment_type === 'physical'
          ? row.appointment_type
          : null,
      exceptionType: row.exception_type === 'break' ? 'break' : 'day_off',
      startTime: row.start_time ? normalizeTimeHHMM(String(row.start_time)) : null,
      endTime: row.end_time ? normalizeTimeHHMM(String(row.end_time)) : null,
    }));

    const bookedSlots: BookedSlotRecord[] = Array.isArray(bookedData)
      ? bookedData.map((b: Record<string, unknown>) => ({
          appointmentDate: String(b.appointment_date),
          timeSlot: String(b.time_slot),
        }))
      : [];

    const availableDays = generateAvailableSlotsForRange({
      rules: activeRules,
      exceptions,
      bookedSlots,
      appointmentType,
      startDate: appointmentDate,
      days: 1,
    });

    const isSlotAvailable = availableDays.some(
      (d) =>
        d.date === appointmentDate &&
        d.slots.some((s) => s.toUpperCase() === timeSlot.toUpperCase())
    );

    if (!isSlotAvailable) {
      return NextResponse.json(
        {
          success: false,
          error:
            'The selected date or time slot is not available. Please choose an open slot from the doctor’s active schedule.',
        },
        { status: 409 }
      );
    }

    const { data, error } = await supabase
      .from('bookings')
      .insert({
        booking_number: generateBookingNumber(),
        patient_id: auth.user.id,
        doctor_id: doctorId,
        appointment_type: appointmentType,
        appointment_date: appointmentDate,
        time_slot: timeSlot,
        price: Number.isFinite(price) && price >= 0 ? price : 0,
        status: 'pending',
        complaint_summary: complaintSummary,
        specialty_id: specialtyId,
      })
      .select('*')
      .single();

    if (error || !data) {
      if (error?.code === '23505') {
        return NextResponse.json(
          {
            success: false,
            error:
              'This time slot was just booked by another patient. Please select another available slot.',
          },
          { status: 409 }
        );
      }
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
