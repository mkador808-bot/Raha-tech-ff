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
        .eq('booking_id', bookingId)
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
      sessions: sessionRows ?? [],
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
    const body = await request.json();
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

    if (action === 'add_exercise') {
      if (auth.user.role !== 'doctor') {
        return NextResponse.json(
          { success: false, error: 'Only the treating doctor can prescribe exercises.' },
          { status: 403 }
        );
      }

      const { data, error } = await supabase
        .from('exercise_prescriptions')
        .insert({
          booking_id: bookingId,
          patient_id: bookingRow.patient_id,
          doctor_id: auth.user.id,
          exercise_code: body.exerciseCode || null,
          title_ar: String(body.titleAr ?? '').trim(),
          title_en: String(body.titleEn ?? body.titleAr ?? '').trim(),
          target_area: String(body.targetArea ?? 'الركبة').trim(),
          target_joint: String(body.targetJoint ?? 'knee').trim(),
          repetitions: Math.max(1, Number(body.repetitions) || 10),
          sets: Math.max(1, Number(body.sets) || 3),
          frequency: String(body.frequency ?? 'يومياً').trim(),
          instruction_steps_ar: Array.isArray(body.instructionStepsAr) ? body.instructionStepsAr : [],
          instruction_steps_en: Array.isArray(body.instructionStepsEn) ? body.instructionStepsEn : [],
          image_urls: Array.isArray(body.imageUrls) ? body.imageUrls : [],
          target_rom_angle: Math.max(0, Number(body.targetRomAngle) || 60),
          caution_notes_ar: String(body.cautionNotesAr ?? ''),
          caution_notes_en: String(body.cautionNotesEn ?? ''),
        })
        .select('*')
        .single();

      if (error || !data) {
        return NextResponse.json({ success: false, error: error?.message || 'Failed to add exercise' }, { status: 400 });
      }
      return NextResponse.json({ success: true, exercise: mapExerciseRow(data as Record<string, unknown>) });
    }

    if (action === 'add_feedback') {
      if (auth.user.role !== 'patient') {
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
        return NextResponse.json({ success: false, error: error?.message || 'Failed to save feedback' }, { status: 400 });
      }

      return NextResponse.json({
        success: true,
        feedback: mapFeedbackRow(data as Record<string, unknown>),
        painGuard: painGuardRes.ok ? painGuardRes.data : null,
      });
    }

    if (action === 'approve_report') {
      if (auth.user.role !== 'doctor') {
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
        return NextResponse.json({ success: false, error: error?.message || 'Failed to approve report' }, { status: 400 });
      }
      return NextResponse.json({ success: true, report: mapMedicalReportRow(data as Record<string, unknown>) });
    }

    if (action === 'add_rom') {
      const { data, error } = await supabase
        .from('rom_progress_points')
        .insert({
          booking_id: bookingId,
          patient_id: bookingRow.patient_id,
          recorded_date: body.date || new Date().toISOString().split('T')[0],
          session_number: Math.max(1, Number(body.sessionNumber) || 1),
          measured_angle: Number(body.measuredAngle) || 0,
          target_angle: Number(body.targetAngle) || 80,
          joint_name: String(body.jointName ?? 'Target Joint'),
        })
        .select('*')
        .single();

      if (error || !data) {
        return NextResponse.json({ success: false, error: error?.message || 'Failed to record ROM' }, { status: 400 });
      }
      return NextResponse.json({ success: true, point: mapRomPointRow(data as Record<string, unknown>) });
    }

    if (action === 'add_session') {
      if (auth.user.role !== 'patient') {
        return NextResponse.json(
          { success: false, error: 'Only the patient can record a rehabilitation session.' },
          { status: 403 }
        );
      }

      const exerciseId = String(body.exerciseId ?? 'seated_knee_extension');
      const evalRes = await invokePythonAI<Record<string, unknown>>('evaluate_session', {
        exercise_id: exerciseId,
        angles: Array.isArray(body.angles) ? body.angles : [],
        measured_rom_deg: Number(body.measuredRomDeg ?? 0),
        target_rom_deg: Number(body.targetRomDeg ?? 80),
        reps_completed: Number(body.repsCompleted ?? 0),
        pain_level: Number(body.painLevel ?? 0),
        symptoms_text: String(body.symptomsText ?? ''),
      });

      if (!evalRes.ok || !evalRes.data) {
        return NextResponse.json(
          { success: false, error: evalRes.error || 'AI session evaluation failed.' },
          { status: 500 }
        );
      }

      const aiData = evalRes.data;
      const { data: sessionRow, error: sessErr } = await supabase
        .from('rehabilitation_sessions')
        .insert({
          booking_id: bookingId,
          patient_id: auth.user.id,
          doctor_id: bookingRow.doctor_id,
          exercise_code: exerciseId,
          exercise_name: String(aiData.exercise_name ?? exerciseId),
          duration_sec: Math.max(0, Number(body.durationSec ?? 120)),
          total_reps: Math.max(0, Number(aiData.reps_completed ?? 0)),
          valid_reps: Math.max(0, Number(aiData.reps_completed ?? 0)),
          average_rom_deg: Number(aiData.measured_rom_deg ?? 0),
          max_rom_deg: Number(aiData.measured_rom_deg ?? 0),
          movement_quality_grade: String(aiData.movement_quality_grade ?? 'fair'),
          pain_score_post: Number(body.painLevel ?? 0),
          review_status: 'draft_pending_clinician_review',
          ai_summary: aiData,
        })
        .select('*')
        .single();

      if (sessErr) {
        return NextResponse.json({ success: false, error: sessErr.message }, { status: 400 });
      }

      // Also append ROM progress point when measured ROM > 0
      const measuredRom = Number(aiData.measured_rom_deg ?? 0);
      if (measuredRom > 0) {
        const { count } = await supabase
          .from('rom_progress_points')
          .select('*', { count: 'exact', head: true })
          .eq('booking_id', bookingId);
        await supabase.from('rom_progress_points').insert({
          booking_id: bookingId,
          patient_id: auth.user.id,
          session_id: sessionRow.id,
          recorded_date: new Date().toISOString().split('T')[0],
          session_number: (count ?? 0) + 1,
          measured_angle: measuredRom,
          target_angle: Number(aiData.target_rom_deg ?? 80),
          joint_name: String(aiData.exercise_name ?? exerciseId),
        });
      }

      return NextResponse.json({
        success: true,
        session: sessionRow,
        evaluation: aiData,
      });
    }

    if (action === 'generate_report') {
      if (auth.user.role !== 'doctor') {
        return NextResponse.json(
          { success: false, error: 'Only the treating doctor can generate clinical reports.' },
          { status: 403 }
        );
      }

      const repRes = await invokePythonAI<Record<string, unknown>>('generate_report', {
        patient_id: bookingRow.patient_id,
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

      const { data: reportRow, error: repErr } = await supabase
        .from('clinical_reports')
        .insert({
          booking_id: bookingId,
          patient_id: bookingRow.patient_id,
          doctor_id: auth.user.id,
          report_type: 'rehabilitation_session',
          review_status: 'draft_pending_clinician_review',
          payload: repRes.data,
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
