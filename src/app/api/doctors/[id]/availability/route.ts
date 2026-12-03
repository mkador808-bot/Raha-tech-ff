import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  formatDateYYYYMMDD,
  generateAvailableSlotsForRange,
  normalizeTimeHHMM,
  type BookedSlotRecord,
  type DoctorAvailabilityException,
  type DoctorAvailabilityRule,
  type SlotDurationMinutes,
} from '@/lib/scheduling/slots';

/**
 * Public read-only availability endpoint for the website patient booking workflow.
 * Returns ONLY slots generated from the doctor's ACTIVE schedule (verified doctors only),
 * excluding past slots, days off, breaks, and `pending`/`approved` bookings.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: doctorId } = await params;
    const { searchParams } = new URL(request.url);
    const days = Math.min(30, Math.max(1, Number(searchParams.get('days') ?? 14)));
    const now = new Date();
    const startDate = searchParams.get('startDate') || formatDateYYYYMMDD(now);
    const endObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
    const endDate = formatDateYYYYMMDD(endObj);

    const supabase = await createSupabaseServerClient();

    const [{ data: rulesData, error: rErr }, { data: excData, error: eErr }, { data: bookedData }] =
      await Promise.all([
        supabase
          .from('doctor_availability_rules')
          .select('*')
          .eq('doctor_id', doctorId)
          .eq('is_active', true),
        supabase
          .from('doctor_availability_exceptions')
          .select('*')
          .eq('doctor_id', doctorId)
          .gte('exception_date', startDate)
          .lte('exception_date', endDate),
        supabase.rpc('get_doctor_booked_slots', {
          p_doctor_id: doctorId,
          p_start_date: startDate,
          p_end_date: endDate,
        }),
      ]);

    if (rErr) {
      return NextResponse.json({ success: false, error: rErr.message }, { status: 400 });
    }
    if (eErr) {
      return NextResponse.json({ success: false, error: eErr.message }, { status: 400 });
    }

    const rules: DoctorAvailabilityRule[] = (rulesData ?? []).map((row) => ({
      id: String(row.id),
      doctorId: String(row.doctor_id),
      appointmentType: row.appointment_type === 'online' ? 'online' : 'physical',
      dayOfWeek: Number(row.day_of_week),
      startTime: normalizeTimeHHMM(String(row.start_time)),
      endTime: normalizeTimeHHMM(String(row.end_time)),
      slotDurationMinutes: Number(row.slot_duration_minutes ?? 30) as SlotDurationMinutes,
      isActive: Boolean(row.is_active),
      isDefaultDraft: Boolean(row.is_default_draft),
    }));

    const exceptions: DoctorAvailabilityException[] = (excData ?? []).map((row) => ({
      id: String(row.id),
      doctorId: String(row.doctor_id),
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
          appointmentType: b.appointment_type === 'online' ? 'online' : 'physical',
        }))
      : [];

    const physical = generateAvailableSlotsForRange({
      rules,
      exceptions,
      bookedSlots,
      appointmentType: 'physical',
      startDate,
      days,
      now,
    });

    const online = generateAvailableSlotsForRange({
      rules,
      exceptions,
      bookedSlots,
      appointmentType: 'online',
      startDate,
      days,
      now,
    });

    return NextResponse.json({
      success: true,
      doctorId,
      hasActiveSchedule: rules.length > 0,
      physical,
      online,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load doctor availability';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
