import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import {
  hydrateBookings,
  mapDoctorRow,
  mapExerciseRow,
  mapFeedbackRow,
  mapMedicalReportRow,
  mapRomPointRow,
} from '@/lib/supabase/repositories';
import { invokePythonAI } from '@/lib/ai/python-bridge';
import {
  authorizePatientExerciseSession,
  buildExercisePrescriptionInsert,
  buildRehabilitationSessionInsert,
  buildRomProgressPointInsert,
  canReadBookingWorkspace,
  mapRehabilitationSessionRow,
  type BookingOwnershipRecord,
  type PrescriptionRecord,
} from '@/lib/rehabilitation/session-persistence';
import { verifyCvSummarySignature } from '@/lib/rehabilitation/cv-token';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  try {
    const auth = await requireServerRole(['patient', 'doctor', 'admin']);
    if (auth.errorResponse) return auth.errorResponse;

    const { bookingId } = await params;
    const supabase = await createSupabaseServerClient();

    const { data: bookingRow, error: bookingErr } = await supabase
      .from('bookings')
      .select('*')
      .eq('id', bookingId)
      .maybeSingle();

    if (bookingErr) {
      return NextResponse.json({ success: false, error: bookingErr.message }, { status: 400 });
    }
    if (!bookingRow) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }

    const ownership: BookingOwnershipRecord = {
      id: String(bookingRow.id),
      patient_id: String(bookingRow.patient_id),
      doctor_id: String(bookingRow.doctor_id),
      status: bookingRow.status ? String(bookingRow.status) : undefined,
    };

    if (!canReadBookingWorkspace(auth.user, ownership)) {
      return NextResponse.json(
        { success: false, error: 'You are not authorized to view this workspace.' },
        { status: 403 }
      );
    }

    const [booking] = await hydrateBookings(supabase, [bookingRow as Record<string, unknown>]);

    const [
      { data: docRow },
      { data: exerciseRows },
      { data: romRows },
      { data: reportRows },
      { data: feedbackRows },
      { data: sessionRows },
      { data: clinicalReportRows },
    ] = await Promise.all([
      supabase.from('doctors').select('*').eq('id', booking.doctorId).maybeSingle(),
      supabase
        .from('exercise_prescriptions')
        .select('*')
        .eq('booking_id', bookingId)
        .order('created_at', { ascending: false }),
      supabase
        .from('rom_progress_points')
        .select('*')
        .eq('booking_id', bookingId)
        .order('session_number', { ascending: true }),
      supabase
        .from('medical_reports')
        .select('*')
        .eq('booking_id', bookingId)
        .order('created_at', { ascending: false }),
      supabase
        .from('post_session_feedback')
        .select('*')
        .eq('booking_id', bookingId)
        .order('created_at', { ascending: false }),
      supabase
        .from('rehabilitation_sessions')
        .select('*')
        .eq('booking_id', bookingId)
        .order('created_at', { ascending: false }),
      supabase
        .from('clinical_reports')
        .select('*')
        .eq('patient_id', booking.patientId)
        .order('created_at', { ascending: false }),
    ]);

    // For patients, also expose safe pending-report statuses via Migration 003 RPC
    let pendingReportStatuses: unknown[] = [];
    if (auth.user.role === 'patient') {
      const { data: statusData } = await supabase.rpc('get_my_medical_report_statuses');
      if (Array.isArray(statusData)) {
        pendingReportStatuses = statusData.filter(
          (r: Record<string, unknown>) => String(r.booking_id) === bookingId
        );
      }
    }

    return NextResponse.json({
      success: true,
      booking,
      doctor: docRow ? mapDoctorRow(docRow as Record<string, unknown>) : null,
      exercises: (exerciseRows ?? []).map((r) => mapExerciseRow(r as Record<string, unknown>)),
      romPoints: (romRows ?? []).map((r) => mapRomPointRow(r as Record<string, unknown>)),
      reports: (reportRows ?? []).map((r) => mapMedicalReportRow(r as Record<string, unknown>)),
      pendingReportStatuses,
      feedbacks: (feedbackRows ?? []).map((r) => mapFeedbackRow(r as Record<string, unknown>)),
      sessions: (sessionRows ?? []).map((r) =>
        mapRehabilitationSessionRow(r as Record<string, unknown>)
      ),
      clinicalReports: clinicalReportRows ?? [],
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load workspace';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  try {
    const auth = await requireServerRole(['patient', 'doctor']);
    if (auth.errorResponse) return auth.errorResponse;

    const { bookingId } = await params;
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body?.action ?? '');

    const supabase = await createSupabaseServerClient();
    const { data: bookingRow } = await supabase
      .from('bookings')
      .select('id, patient_id, doctor_id, status')
      .eq('id', bookingId)
      .maybeSingle();

    if (!bookingRow) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }

    const bookingOwnership: BookingOwnershipRecord = {
      id: String(bookingRow.id),
      patient_id: String(bookingRow.patient_id),
      doctor_id: String(bookingRow.doctor_id),
      status: bookingRow.status ? String(bookingRow.status) : undefined,
    };

    if (action === 'add_exercise') {
      if (auth.user.role !== 'doctor' || bookingOwnership.doctor_id !== auth.user.id) {
        return NextResponse.json(
          { success: false, error: 'Only the treating doctor can prescribe exercises.' },
          { status: 403 }
        );
      }

      const insertPayload = buildExercisePrescriptionInsert({
        bookingId,
        patientId: bookingOwnership.patient_id,
        doctorId: auth.user.id,
        body,
      });

      const { data, error } = await supabase
        .from('exercise_prescriptions')
        .insert(insertPayload)
        .select('*')
        .single();

      if (error || !data) {
        return NextResponse.json(
          { success: false, error: error?.message || 'Failed to add exercise' },
          { status: 400 }
        );
      }
      return NextResponse.json({
        success: true,
        exercise: mapExerciseRow(data as Record<string, unknown>),
      });
    }

    if (action === 'add_feedback') {
      if (auth.user.role !== 'patient' || bookingOwnership.patient_id !== auth.user.id) {
        return NextResponse.json(
          { success: false, error: 'Only the patient can submit post-session feedback.' },
          { status: 403 }
        );
      }

      const painLevel = Math.min(10, Math.max(0, Number(body.painLevel) || 0));
      const difficultyLevel =
        body.difficultyLevel === 'easy' || body.difficultyLevel === 'hard'
          ? body.difficultyLevel
          : 'moderate';

      // Evaluate with Python AI Engine Smart Pain Guard before persisting
      const painGuardRes = await invokePythonAI('pain_guard', {
        pain_level: painLevel,
        pain_location: body.painLocation || null,
        symptoms_text: String(body.patientComments ?? ''),
        difficulty_level: difficultyLevel,
      });

      const { data, error } = await supabase
        .from('post_session_feedback')
        .insert({
          booking_id: bookingId,
          patient_id: auth.user.id,
          session_date: body.sessionDate || new Date().toISOString().split('T')[0],
          experienced_pain: Boolean(body.experiencedPain) || painLevel > 0,
          pain_location: body.painLocation || null,
          pain_level: painLevel,
          difficulty_level: difficultyLevel,
          patient_comments: body.patientComments || null,
          doctor_reviewed: false,
          reviewed_at: null,
        })
        .select('*')
        .single();

      if (error || !data) {
        return NextResponse.json(
          { success: false, error: error?.message || 'Failed to save feedback' },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        feedback: mapFeedbackRow(data as Record<string, unknown>),
        painGuard: painGuardRes.ok ? painGuardRes.data : null,
      });
    }

    if (action === 'approve_report') {
      if (auth.user.role !== 'doctor' || bookingOwnership.doctor_id !== auth.user.id) {
        return NextResponse.json(
          { success: false, error: 'Only the treating doctor can approve medical reports.' },
          { status: 403 }
        );
      }
      const reportId = String(body.reportId ?? '').trim();
      const { data, error } = await supabase
        .from('medical_reports')
        .update({
          is_doctor_approved: true,
          review_status: 'approved',
          doctor_comments: String(body.doctorComments ?? ''),
          approved_at: new Date().toISOString(),
        })
        .eq('id', reportId)
        .eq('booking_id', bookingId)
        .select('*')
        .single();

      if (error || !data) {
        return NextResponse.json(
          { success: false, error: error?.message || 'Failed to approve report' },
          { status: 400 }
        );
      }
      return NextResponse.json({
        success: true,
        report: mapMedicalReportRow(data as Record<string, unknown>),
      });
    }

    if (action === 'add_rom') {
      if (!canReadBookingWorkspace(auth.user, bookingOwnership)) {
        return NextResponse.json(
          { success: false, error: 'Not authorized to record ROM for this booking.' },
          { status: 403 }
        );
      }

      const romInsert = buildRomProgressPointInsert({
        bookingId,
        patientId: bookingOwnership.patient_id,
        sessionDate: body.date ? String(body.date) : null,
        sessionNumber: Math.max(1, Number(body.sessionNumber) || 1),
        measuredAngle: Number(body.measuredAngle) || 0,
        targetAngle: body.targetAngle !== undefined ? Number(body.targetAngle) : 80,
        jointName: String(body.jointName ?? 'Target Joint'),
      });

      const { data, error } = await supabase
        .from('rom_progress_points')
        .insert(romInsert)
        .select('*')
        .single();

      if (error || !data) {
        return NextResponse.json(
          { success: false, error: error?.message || 'Failed to record ROM' },
          { status: 400 }
        );
      }
      return NextResponse.json({
        success: true,
        point: mapRomPointRow(data as Record<string, unknown>),
      });
    }

    if (action === 'add_session') {
      const requestedPrescriptionId = String(body.prescriptionId ?? '').trim();
      let prescription: PrescriptionRecord | null = null;

      if (requestedPrescriptionId) {
        const { data: rxRow } = await supabase
          .from('exercise_prescriptions')
          .select(
            'id, booking_id, patient_id, doctor_id, canonical_exercise_id, title_ar, title_en, target_area, target_joint, target_rom_angle'
          )
          .eq('id', requestedPrescriptionId)
          .eq('booking_id', bookingId)
          .maybeSingle();

        if (rxRow) {
          prescription = {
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
          };
        }
      }

      const authz = authorizePatientExerciseSession({
        actor: auth.user,
        booking: bookingOwnership,
        prescription,
        requestedPrescriptionId,
        requestedExerciseId: body.exerciseId ? String(body.exerciseId) : null,
      });

      if (!authz.ok) {
        return NextResponse.json(
          { success: false, error: authz.error },
          { status: authz.status }
        );
      }

      const rawCvSummary =
        body.cvSummary && typeof body.cvSummary === 'object'
          ? (body.cvSummary as Record<string, unknown>)
          : null;
      const cvSummarySignature =
        typeof body.cvSummarySignature === 'string' ? body.cvSummarySignature.trim() : '';

      let aiData: Record<string, unknown>;
      let sessionBody: Record<string, unknown> = body;

      if (rawCvSummary) {
        // Never trust client-supplied identity or exercise ownership inside cvSummary
        const summaryPatientId = rawCvSummary.patient_id ? String(rawCvSummary.patient_id) : '';
        const summaryExerciseId = rawCvSummary.exercise_id ? String(rawCvSummary.exercise_id) : '';

        if (summaryPatientId && summaryPatientId !== auth.user.id) {
          return NextResponse.json(
            { success: false, error: 'CV session summary patient mismatch.' },
            { status: 403 }
          );
        }
        if (
          summaryExerciseId &&
          summaryExerciseId.toLowerCase() !== authz.resolvedExerciseId.toLowerCase()
        ) {
          return NextResponse.json(
            { success: false, error: 'CV session summary exercise does not match prescription.' },
            { status: 403 }
          );
        }

        const signatureVerified = cvSummarySignature
          ? verifyCvSummarySignature(rawCvSummary, cvSummarySignature)
          : false;

        const romSummary = (rawCvSummary.rom_summary ?? {}) as Record<string, unknown>;
        const repSummary = (rawCvSummary.repetition_summary ?? {}) as Record<string, unknown>;
        const qualityReport = (rawCvSummary.movement_quality ?? {}) as Record<string, unknown>;

        const avgRom =
          romSummary.average_rom !== null && romSummary.average_rom !== undefined
            ? Number(romSummary.average_rom)
            : romSummary.max_rom !== null && romSummary.max_rom !== undefined
              ? Number(romSummary.max_rom)
              : null;

        aiData = {
          exercise_id: authz.resolvedExerciseId,
          exercise_name: String(
            rawCvSummary.exercise_name ??
              authz.prescription.title_en ??
              authz.prescription.title_ar ??
              authz.resolvedExerciseId
          ),
          measured_rom_deg: avgRom,
          target_rom_deg: authz.prescription.target_rom_angle ?? null,
          movement_quality_grade: String(qualityReport.movement_consistency ?? 'unreliable'),
          tracking_quality: String(qualityReport.tracking_quality ?? 'unreliable'),
          signature_verified: signatureVerified,
          cv_session_summary: rawCvSummary,
        };

        sessionBody = {
          ...body,
          externalSessionId: rawCvSummary.session_id ? String(rawCvSummary.session_id) : undefined,
          configVersion: rawCvSummary.config_version ? String(rawCvSummary.config_version) : '1.0.0',
          cameraView: rawCvSummary.camera_view ? String(rawCvSummary.camera_view) : 'unknown',
          durationSec: Number(rawCvSummary.duration_sec ?? 0),
          totalRepetitions: Number(repSummary.total_repetitions ?? 0),
          validRepetitions: Number(repSummary.valid_repetitions ?? 0),
          invalidRepetitions: Number(repSummary.invalid_repetitions ?? 0),
          averageRom: avgRom,
          maxRom:
            romSummary.max_rom !== null && romSummary.max_rom !== undefined
              ? Number(romSummary.max_rom)
              : avgRom,
          movementConsistency: String(qualityReport.movement_consistency ?? 'unreliable'),
          trackingQuality: String(qualityReport.tracking_quality ?? 'unreliable'),
          warnings: Array.isArray(rawCvSummary.warnings) ? rawCvSummary.warnings : [],
        };
      } else {
        const evalRes = await invokePythonAI<Record<string, unknown>>('evaluate_session', {
          exercise_id: authz.resolvedExerciseId,
          angles: Array.isArray(body.angles) ? body.angles : [],
          measured_rom_deg: Number(body.measuredRomDeg ?? body.averageRom ?? 0),
          target_rom_deg: Number(
            body.targetRomDeg ?? authz.prescription.target_rom_angle ?? 80
          ),
          reps_completed: Number(body.validRepetitions ?? body.repsCompleted ?? 0),
          pain_level: Number(body.painLevel ?? 0),
          symptoms_text: String(body.symptomsText ?? ''),
        });

        if (!evalRes.ok || !evalRes.data) {
          return NextResponse.json(
            { success: false, error: evalRes.error || 'AI session evaluation failed.' },
            { status: 500 }
          );
        }
        aiData = evalRes.data;
      }

      const sessionInsert = buildRehabilitationSessionInsert({
        booking: bookingOwnership,
        prescription: authz.prescription,
        resolvedExerciseId: authz.resolvedExerciseId,
        body: sessionBody,
        aiEvaluation: aiData,
      });

      const { data: sessionRow, error: sessErr } = await supabase
        .from('rehabilitation_sessions')
        .insert(sessionInsert)
        .select('*')
        .single();

      if (sessErr || !sessionRow) {
        return NextResponse.json(
          { success: false, error: sessErr?.message || 'Failed to save rehabilitation session' },
          { status: 400 }
        );
      }

      // Append ROM progress point when estimated ROM > 0
      const measuredRom = sessionInsert.average_rom;
      let romPoint = null;
      if (measuredRom !== null && measuredRom > 0) {
        const { count } = await supabase
          .from('rom_progress_points')
          .select('*', { count: 'exact', head: true })
          .eq('booking_id', bookingId);

        const romInsert = buildRomProgressPointInsert({
          bookingId,
          patientId: auth.user.id,
          sessionId: String(sessionRow.id),
          sessionNumber: (count ?? 0) + 1,
          measuredAngle: measuredRom,
          targetAngle:
            aiData.target_rom_deg !== undefined
              ? Number(aiData.target_rom_deg)
              : authz.prescription.target_rom_angle ?? null,
          jointName: authz.prescription.target_joint || sessionInsert.exercise_name,
          provenance: 'estimated_2d_cv',
        });

        const { data: romRow } = await supabase
          .from('rom_progress_points')
          .insert(romInsert)
          .select('*')
          .single();

        if (romRow) {
          romPoint = mapRomPointRow(romRow as Record<string, unknown>);
        }
      }

      return NextResponse.json({
        success: true,
        session: mapRehabilitationSessionRow(sessionRow as Record<string, unknown>),
        romPoint,
        evaluation: aiData,
      });
    }

    if (action === 'generate_report') {
      if (auth.user.role !== 'doctor' || bookingOwnership.doctor_id !== auth.user.id) {
        return NextResponse.json(
          { success: false, error: 'Only the treating doctor can generate clinical reports.' },
          { status: 403 }
        );
      }

      const repRes = await invokePythonAI<Record<string, unknown>>('generate_report', {
        patient_id: bookingOwnership.patient_id,
        exercise_id: String(body.exerciseId ?? 'seated_knee_extension'),
        total_reps: Number(body.totalReps ?? 10),
        valid_reps: Number(body.validReps ?? 9),
        average_rom: body.averageRom !== undefined ? Number(body.averageRom) : null,
        max_rom: body.maxRom !== undefined ? Number(body.maxRom) : null,
        movement_quality_grade: String(body.movementQualityGrade ?? 'fair'),
      });

      if (!repRes.ok || !repRes.data) {
        return NextResponse.json(
          { success: false, error: repRes.error || 'Failed to generate clinical report.' },
          { status: 500 }
        );
      }

      const reportPayload = repRes.data;
      const { data: reportRow, error: repErr } = await supabase
        .from('clinical_reports')
        .insert({
          patient_id: bookingOwnership.patient_id,
          doctor_id: auth.user.id,
          report_type: 'rehabilitation_session',
          review_status: 'draft_pending_clinician_review',
          measurements: reportPayload,
          patient_reported_information: {},
          warnings: Array.isArray(reportPayload.warnings) ? reportPayload.warnings : [],
          ai_generated_interpretation: String(reportPayload.summary ?? ''),
        })
        .select('*')
        .single();

      if (repErr) {
        return NextResponse.json({ success: false, error: repErr.message }, { status: 400 });
      }

      return NextResponse.json({ success: true, clinicalReport: reportRow });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Workspace operation failed';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
