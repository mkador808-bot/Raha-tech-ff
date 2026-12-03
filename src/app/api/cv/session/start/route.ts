import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import {
  authorizePatientExerciseSession,
  type BookingOwnershipRecord,
  type PrescriptionRecord,
} from '@/lib/rehabilitation/session-persistence';
import {
  DEFAULT_CV_TOKEN_TTL_SEC,
  resolveCvWebSocketUrl,
  signCvSessionToken,
} from '@/lib/rehabilitation/cv-token';

/**
 * POST /api/cv/session/start
 *
 * Authenticates the patient, verifies booking ownership and physiotherapist-assigned
 * prescription via Phase 1 authorization + Supabase RLS, and mints a short-lived
 * HMAC-SHA256 session token for the local FastAPI WebSocket CV service.
 *
 * Never exposes `CV_SESSION_SIGNING_SECRET` or service-role credentials to the browser.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireServerRole(['patient']);
    if (auth.errorResponse) return auth.errorResponse;

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const bookingId = String(body.bookingId ?? '').trim();
    const prescriptionId = String(body.prescriptionId ?? '').trim();
    const requestedSide = body.side === 'left' ? 'left' : 'right';

    if (!bookingId || !prescriptionId) {
      return NextResponse.json(
        {
          success: false,
          error: 'bookingId and prescriptionId are required to start AI exercise tracking.',
        },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();

    const [{ data: bookingRow }, { data: rxRow }] = await Promise.all([
      supabase
        .from('bookings')
        .select('id, patient_id, doctor_id, status')
        .eq('id', bookingId)
        .maybeSingle(),
      supabase
        .from('exercise_prescriptions')
        .select(
          'id, booking_id, patient_id, doctor_id, canonical_exercise_id, title_ar, title_en, target_area, target_joint, target_rom_angle'
        )
        .eq('id', prescriptionId)
        .eq('booking_id', bookingId)
        .maybeSingle(),
    ]);

    const booking: BookingOwnershipRecord | null = bookingRow
      ? {
          id: String(bookingRow.id),
          patient_id: String(bookingRow.patient_id),
          doctor_id: String(bookingRow.doctor_id),
          status: bookingRow.status ? String(bookingRow.status) : undefined,
        }
      : null;

    const prescription: PrescriptionRecord | null = rxRow
      ? {
          id: String(rxRow.id),
          booking_id: String(rxRow.booking_id),
          patient_id: String(rxRow.patient_id),
          doctor_id: String(rxRow.doctor_id),
          canonical_exercise_id: rxRow.canonical_exercise_id
            ? String(rxRow.canonical_exercise_id)
            : null,
          title_ar: String(rxRow.title_ar ?? ''),
          title_en: String(rxRow.title_en ?? ''),
          target_area: rxRow.target_area ? String(rxRow.target_area) : undefined,
          target_joint: rxRow.target_joint ? String(rxRow.target_joint) : undefined,
          target_rom_angle:
            rxRow.target_rom_angle !== null && rxRow.target_rom_angle !== undefined
              ? Number(rxRow.target_rom_angle)
              : null,
        }
      : null;

    const authz = authorizePatientExerciseSession({
      actor: auth.user,
      booking,
      prescription,
      requestedPrescriptionId: prescriptionId,
      // Never allow arbitrary exercise IDs from the client; resolve from the prescription
      requestedExerciseId: null,
    });

    if (!authz.ok) {
      return NextResponse.json(
        { success: false, error: authz.error },
        { status: authz.status }
      );
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + DEFAULT_CV_TOKEN_TTL_SEC;
    const sessionId = `cv-${crypto.randomUUID()}`;
    const targetFps = 6;
    const exLower = authz.resolvedExerciseId.toLowerCase();
    const frontViewExercises = new Set([
      'shoulder_abduction',
      'standing_march',
      'elbow_extension',
      'standing_hip_abduction',
      'seated_marching',
      'clamshell',
      'side_lying_leg_raise',
      'seated_shoulder_external_rotation',
    ]);
    const defaultCameraView = frontViewExercises.has(exLower) ? 'front' : 'side_right';

    let token: string;
    try {
      token = signCvSessionToken({
        session_id: sessionId,
        patient_id: auth.user.id,
        booking_id: booking!.id,
        prescription_id: authz.prescription.id,
        exercise_id: authz.resolvedExerciseId,
        iat: nowSec,
        exp: expSec,
        side: requestedSide,
        camera_view: defaultCameraView,
        target_fps: targetFps,
        clinician_target_rom: authz.prescription.target_rom_angle ?? null,
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'CV session signing is not configured on the server.';
      return NextResponse.json({ success: false, error: msg }, { status: 503 });
    }

    const wsUrl = resolveCvWebSocketUrl();

    return NextResponse.json({
      success: true,
      wsUrl,
      token,
      sessionId,
      bookingId: booking!.id,
      prescriptionId: authz.prescription.id,
      exerciseId: authz.resolvedExerciseId,
      exerciseName: authz.prescription.title_en || authz.prescription.title_ar,
      targetRomAngle: authz.prescription.target_rom_angle ?? null,
      targetFps,
      expiresAt: new Date(expSec * 1000).toISOString(),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to initialize CV session.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
