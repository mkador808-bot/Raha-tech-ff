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
  BOTPRESS_NON_DIAGNOSTIC_DISCLAIMER_AR,
  BOTPRESS_NON_DIAGNOSTIC_DISCLAIMER_EN,
  BOTPRESS_READ_ONLY_NOTICE_AR,
  BOTPRESS_READ_ONLY_NOTICE_EN,
  isValidSpecialtyId,
  matchSpecialtiesForSymptom,
  toBotpressPublicDoctor,
} from '@/lib/botpress/doctor-discovery';
import type { SpecialtyId } from '@/lib/types';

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
 * - Queries ONLY admin-verified doctors (`is_verified_admin = true`) via RLS.
 * - Matches symptoms/body areas to specialties without diagnosing.
 * - Attaches live Online & Offline available dates/slots from active schedules,
 *   excluding past slots, breaks, days off, and pending/approved bookings.
 * - Never exposes patient PII, doctor emails, or booking-write capabilities.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const symptom = (searchParams.get('symptom') ?? '').trim().slice(0, 200);
    const specialtyParam = (searchParams.get('specialty') ?? '').trim().toLowerCase();
    const governorate = (searchParams.get('governorate') ?? '').trim().toLowerCase();
    const appointmentTypeParam = (searchParams.get('appointmentType') ?? 'all')
      .trim()
      .toLowerCase();
    const search = (searchParams.get('search') ?? '').trim().toLowerCase().slice(0, 120);
    const includeAvailability = searchParams.get('includeAvailability') !== 'false';
    const onlyWithActiveSlots = searchParams.get('onlyAvailable') === 'true';
    const days = Math.min(14, Math.max(1, Number(searchParams.get('days') ?? 7) || 7));

    if (specialtyParam && specialtyParam !== 'all' && !isValidSpecialtyId(specialtyParam)) {
      return NextResponse.json(
        { success: false, error: 'Invalid specialty parameter.' },
        { status: 400, headers: BOTPRESS_CORS_HEADERS }
      );
    }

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

    const matchedSpecialties: SpecialtyId[] = symptom
      ? matchSpecialtiesForSymptom(symptom)
      : [];
    const targetSpecialties: SpecialtyId[] =
      specialtyParam && specialtyParam !== 'all'
        ? [specialtyParam as SpecialtyId]
        : matchedSpecialties;

    const supabase = await createSupabaseServerClient();
    const { data: docRows, error: docErr } = await supabase
      .from('doctors')
      .select('*')
      .eq('is_verified_admin', true)
      .order('rating', { ascending: false });

    if (docErr) {
      return NextResponse.json(
        { success: false, error: docErr.message },
        { status: 400, headers: BOTPRESS_CORS_HEADERS }
      );
    }

    let doctors = (docRows ?? []).map((row) => mapDoctorRow(row as Record<string, unknown>));

    if (targetSpecialties.length > 0) {
      doctors = doctors.filter((doc) => {
        const matchesSpec = targetSpecialties.some(
          (spec) =>
            doc.primarySpecialty === spec ||
            Boolean(doc.additionalSpecialties?.includes(spec))
        );
        const isGeneral =
          doc.classification === 'general' || doc.classification === 'general_specialized';
        return matchesSpec || isGeneral;
      });
    }

    if (governorate && governorate !== 'all') {
      doctors = doctors.filter((doc) => doc.governorate.toLowerCase() === governorate);
    }

    if (appointmentTypeParam === 'online') {
      doctors = doctors.filter((doc) => doc.onlineAvailable);
    }

    if (search) {
      doctors = doctors.filter(
        (doc) =>
          doc.nameAr.toLowerCase().includes(search) ||
          doc.nameEn.toLowerCase().includes(search) ||
          doc.supportedConditionsAr.some((c) => c.toLowerCase().includes(search)) ||
          doc.supportedConditionsEn.some((c) => c.toLowerCase().includes(search))
      );
    }

    const siteOrigin = resolvePublicOrigin(request);
    const now = new Date();
    const startDate = formatDateYYYYMMDD(now);
    const endDate = formatDateYYYYMMDD(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)
    );

    const doctorIds = doctors.map((d) => d.id);
    const rulesByDoc = new Map<string, DoctorAvailabilityRule[]>();
    const excByDoc = new Map<string, DoctorAvailabilityException[]>();
    const bookedByDoc = new Map<string, BookedSlotRecord[]>();

    if (includeAvailability && doctorIds.length > 0) {
      const [{ data: allRules }, { data: allExc }, ...bookedResponses] = await Promise.all([
        supabase
          .from('doctor_availability_rules')
          .select('*')
          .in('doctor_id', doctorIds)
          .eq('is_active', true),
        supabase
          .from('doctor_availability_exceptions')
          .select('*')
          .in('doctor_id', doctorIds)
          .gte('exception_date', startDate)
          .lte('exception_date', endDate),
        ...doctorIds.map((docId) =>
          supabase.rpc('get_doctor_booked_slots', {
            p_doctor_id: docId,
            p_start_date: startDate,
            p_end_date: endDate,
          })
        ),
      ]);

      for (const r of allRules ?? []) {
        const docId = String(r.doctor_id);
        const list = rulesByDoc.get(docId) ?? [];
        list.push({
          id: String(r.id),
          doctorId: docId,
          appointmentType: r.appointment_type === 'online' ? 'online' : 'physical',
          dayOfWeek: Number(r.day_of_week),
          startTime: normalizeTimeHHMM(String(r.start_time)),
          endTime: normalizeTimeHHMM(String(r.end_time)),
          slotDurationMinutes: Number(r.slot_duration_minutes ?? 30) as SlotDurationMinutes,
          isActive: Boolean(r.is_active),
          isDefaultDraft: Boolean(r.is_default_draft),
        });
        rulesByDoc.set(docId, list);
      }

      for (const e of allExc ?? []) {
        const docId = String(e.doctor_id);
        const list = excByDoc.get(docId) ?? [];
        list.push({
          id: String(e.id),
          doctorId: docId,
          exceptionDate: String(e.exception_date),
          appointmentType:
            e.appointment_type === 'online' || e.appointment_type === 'physical'
              ? e.appointment_type
              : null,
          exceptionType: e.exception_type === 'break' ? 'break' : 'day_off',
          startTime: e.start_time ? normalizeTimeHHMM(String(e.start_time)) : null,
          endTime: e.end_time ? normalizeTimeHHMM(String(e.end_time)) : null,
        });
        excByDoc.set(docId, list);
      }

      doctorIds.forEach((docId, idx) => {
        const res = bookedResponses[idx];
        const rows = Array.isArray(res?.data) ? res.data : [];
        bookedByDoc.set(
          docId,
          rows.map((b: Record<string, unknown>) => ({
            appointmentDate: String(b.appointment_date),
            timeSlot: String(b.time_slot),
            appointmentType: b.appointment_type === 'online' ? 'online' : 'physical',
          }))
        );
      });
    }

    let payloadDoctors = doctors.map((doc) => {
      if (!includeAvailability) {
        return toBotpressPublicDoctor(doc, siteOrigin);
      }

      const rules = rulesByDoc.get(doc.id) ?? [];
      const exceptions = excByDoc.get(doc.id) ?? [];
      const bookedSlots = bookedByDoc.get(doc.id) ?? [];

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
        appointmentTypeParam === 'physical' || !doc.onlineAvailable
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

      return toBotpressPublicDoctor(doc, siteOrigin, {
        hasActiveSchedule: rules.length > 0,
        physical,
        online,
      });
    });

    if (onlyWithActiveSlots && includeAvailability) {
      payloadDoctors = payloadDoctors.filter(
        (d) =>
          (d.availability?.physical.length ?? 0) > 0 ||
          (d.availability?.online.length ?? 0) > 0
      );
    }

    return NextResponse.json(
      {
        success: true,
        count: payloadDoctors.length,
        matchedSpecialties,
        dateWindow: { startDate, endDate, days },
        doctors: payloadDoctors,
        bookingPageUrl: `${siteOrigin.replace(/\/+$/, '')}/doctors`,
        bookingStatusPageUrl: `${siteOrigin.replace(/\/+$/, '')}/patient/dashboard`,
        disclaimer: {
          en: BOTPRESS_NON_DIAGNOSTIC_DISCLAIMER_EN,
          ar: BOTPRESS_NON_DIAGNOSTIC_DISCLAIMER_AR,
        },
        readOnlyNotice: {
          en: BOTPRESS_READ_ONLY_NOTICE_EN,
          ar: BOTPRESS_READ_ONLY_NOTICE_AR,
        },
      },
      { headers: BOTPRESS_CORS_HEADERS }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to query verified doctors';
    return NextResponse.json(
      { success: false, error: message },
      { status: 500, headers: BOTPRESS_CORS_HEADERS }
    );
  }
}
