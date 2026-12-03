import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { mapDoctorRow } from '@/lib/supabase/repositories';
import {
  formatDateYYYYMMDD,
  generateAvailableSlotsForRange,
  normalizeTimeHHMM,
  type BookedSlotRecord,
  type DoctorAvailabilityException,
  type DoctorAvailabilityRule,
  type SlotDurationMinutes,
} from '@/lib/scheduling/slots';
import {
  BOTPRESS_CORS_HEADERS,
  BOTPRESS_READ_ONLY_NOTICE_AR,
  BOTPRESS_READ_ONLY_NOTICE_EN,
  isValidUuid,
  toBotpressPublicDoctor,
} from '@/lib/botpress/doctor-discovery';

function resolvePublicOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get('x-forwarded-host');
  const forwardedProto = request.headers.get('x-forwarded-proto') || 'https';
  if (forwardedHost) return `${forwardedProto}://${forwardedHost}`;
  return process.env.NEXT_PUBLIC_SITE_URL?.trim() || new URL(request.url).origin;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: BOTPRESS_CORS_HEADERS });
}

/**
 * Strictly READ-ONLY GET endpoint for Botpress chatbot:
 * Returns live available dates and time slots (Online & Offline separately) for
 * a single verified doctor, computed strictly from active scheduling rules,
 * exceptions, and PII-free occupied slots.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: doctorId } = await params;
    if (!isValidUuid(doctorId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid doctor ID format.' },
        { status: 400, headers: BOTPRESS_CORS_HEADERS }
      );
    }

    const { searchParams } = new URL(request.url);
    const appointmentTypeParam = (searchParams.get('appointmentType') ?? 'all')
      .trim()
      .toLowerCase();
    const dateParam = (searchParams.get('date') ?? '').trim();
    const days = dateParam
      ? 1
      : Math.min(14, Math.max(1, Number(searchParams.get('days') ?? 7) || 7));

    if (
      appointmentTypeParam !== 'all' &&
      appointmentTypeParam !== 'online' &&
      appointmentTypeParam !== 'physical'
    ) {
      return NextResponse.json(
        { success: false, error: 'appointmentType must be all, online, or physical.' },
        { status: 400, headers: BOTPRESS_CORS_HEADERS }
      );
    }

    if (dateParam && !/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      return NextResponse.json(
        { success: false, error: 'date must be in YYYY-MM-DD format.' },
        { status: 400, headers: BOTPRESS_CORS_HEADERS }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data: docRow, error: docErr } = await supabase
      .from('doctors')
      .select('*')
      .eq('id', doctorId)
      .eq('is_verified_admin', true)
      .maybeSingle();

    if (docErr) {
      return NextResponse.json(
        { success: false, error: docErr.message },
        { status: 400, headers: BOTPRESS_CORS_HEADERS }
      );
    }
    if (!docRow) {
      return NextResponse.json(
        { success: false, error: 'Verified doctor not found.' },
        { status: 404, headers: BOTPRESS_CORS_HEADERS }
      );
    }

    const doctor = mapDoctorRow(docRow as Record<string, unknown>);
    const now = new Date();
    const startDate = dateParam || formatDateYYYYMMDD(now);
    const [sy, sm, sd] = startDate.split('-').map(Number);
    const endDate = formatDateYYYYMMDD(new Date(sy, sm - 1, sd + days));

    const [{ data: rulesData }, { data: excData }, { data: bookedData }] =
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

    const physical =
      appointmentTypeParam === 'online'
        ? []
        : generateAvailableSlotsForRange({
            rules,
            exceptions,
            bookedSlots,
            appointmentType: 'physical',
            startDate,
            days,
            now,
          });

    const online =
      appointmentTypeParam === 'physical' || !doctor.onlineAvailable
        ? []
        : generateAvailableSlotsForRange({
            rules,
            exceptions,
            bookedSlots,
            appointmentType: 'online',
            startDate,
            days,
            now,
          });

    const siteOrigin = resolvePublicOrigin(request);
    const availability = {
      hasActiveSchedule: rules.length > 0,
      physical,
      online,
    };

    return NextResponse.json(
      {
        success: true,
        doctor: toBotpressPublicDoctor(doctor, siteOrigin, availability),
        dateWindow: { startDate, endDate, days },
        availability,
        bookingPageUrl: `${siteOrigin.replace(/\/+$/, '')}/doctors?specialty=${encodeURIComponent(doctor.primarySpecialty)}`,
        bookingStatusPageUrl: `${siteOrigin.replace(/\/+$/, '')}/patient/dashboard`,
        readOnlyNotice: {
          en: BOTPRESS_READ_ONLY_NOTICE_EN,
          ar: BOTPRESS_READ_ONLY_NOTICE_AR,
        },
      },
      { headers: BOTPRESS_CORS_HEADERS }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load doctor availability';
    return NextResponse.json(
      { success: false, error: message },
      { status: 500, headers: BOTPRESS_CORS_HEADERS }
    );
  }
}
