/**
 * Rehabilitation Session Persistence & Authorization Helpers (CV Integration — Phase 1).
 *
 * Strictly aligned with `supabase/migrations/202612020001_initial_schema.sql` and
 * `202612020002_rls_policies.sql`. Uses zero service-role credentials and zero runtime
 * `@/` path imports so Node `--test` can directly test every authorization and mapping rule.
 */

export type QualityGrade = 'good' | 'fair' | 'poor' | 'unreliable';

export interface WorkspaceActor {
  id: string;
  role: 'patient' | 'doctor' | 'admin';
}

export interface BookingOwnershipRecord {
  id: string;
  patient_id: string;
  doctor_id: string;
  status?: string;
}

export interface PrescriptionRecord {
  id: string;
  booking_id: string;
  patient_id: string;
  doctor_id: string;
  canonical_exercise_id: string | null;
  title_ar: string;
  title_en: string;
  target_area?: string;
  target_joint?: string;
  target_rom_angle?: number | null;
}

export interface SessionAuthorizationSuccess {
  ok: true;
  prescription: PrescriptionRecord;
  resolvedExerciseId: string;
}

export interface SessionAuthorizationFailure {
  ok: false;
  status: 400 | 403 | 404;
  error: string;
}

export type SessionAuthorizationResult =
  | SessionAuthorizationSuccess
  | SessionAuthorizationFailure;

export interface RehabilitationSessionRow {
  id: string;
  external_session_id: string | null;
  patient_id: string;
  doctor_id: string | null;
  booking_id: string | null;
  prescription_id: string | null;
  exercise_id: string;
  exercise_name: string;
  config_version: string;
  camera_view: string;
  session_timestamp: string;
  duration_sec: number;
  measured_and_estimated_cv: Record<string, unknown>;
  patient_reported: Record<string, unknown>;
  ai_generated_summary: string;
  total_repetitions: number;
  valid_repetitions: number;
  invalid_repetitions: number;
  average_rom: number | null;
  movement_consistency: QualityGrade;
  tracking_quality: QualityGrade;
  warnings: unknown[];
  review_status: string;
  created_at: string;
}

export interface MappedRehabilitationSession {
  id: string;
  bookingId: string | null;
  patientId: string;
  doctorId: string | null;
  prescriptionId: string | null;
  exerciseId: string;
  exerciseName: string;
  configVersion: string;
  cameraView: string;
  sessionTimestamp: string;
  durationSec: number;
  totalRepetitions: number;
  validRepetitions: number;
  invalidRepetitions: number;
  averageRom: number | null;
  movementConsistency: QualityGrade;
  trackingQuality: QualityGrade;
  measuredAndEstimatedCv: Record<string, unknown>;
  patientReported: Record<string, unknown>;
  aiGeneratedSummary: string;
  warnings: unknown[];
  reviewStatus: string;
  createdAt: string;
}

const VALID_QUALITY_GRADES = new Set<QualityGrade>(['good', 'fair', 'poor', 'unreliable']);

export function normalizeQualityGrade(value: unknown, fallback: QualityGrade = 'unreliable'): QualityGrade {
  const str = String(value ?? '').trim().toLowerCase() as QualityGrade;
  return VALID_QUALITY_GRADES.has(str) ? str : fallback;
}

export function clampRomAngle(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.round(Math.min(180, Math.max(0, num)) * 100) / 100;
}

export function normalizeNonNegativeInt(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}

/**
 * Verifies whether the authenticated actor is authorized to read a booking's workspace
 * (including saved rehabilitation sessions and ROM progress points).
 */
export function canReadBookingWorkspace(
  actor: WorkspaceActor,
  booking: BookingOwnershipRecord
): boolean {
  if (actor.role === 'admin') return true;
  if (actor.role === 'patient') return booking.patient_id === actor.id;
  if (actor.role === 'doctor') return booking.doctor_id === actor.id;
  return false;
}

/**
 * Enforces that a patient can ONLY save a rehabilitation session for an exercise
 * actually prescribed to them by their physiotherapist under the target booking.
 */
export function authorizePatientExerciseSession(params: {
  actor: WorkspaceActor;
  booking: BookingOwnershipRecord | null;
  prescription: PrescriptionRecord | null;
  requestedPrescriptionId?: string | null;
  requestedExerciseId?: string | null;
}): SessionAuthorizationResult {
  const { actor, booking, prescription } = params;

  if (actor.role !== 'patient') {
    return {
      ok: false,
      status: 403,
      error: 'Only the authenticated patient can record a rehabilitation session.',
    };
  }

  if (!booking) {
    return {
      ok: false,
      status: 404,
      error: 'Booking not found.',
    };
  }

  if (booking.patient_id !== actor.id) {
    return {
      ok: false,
      status: 403,
      error: 'You are not authorized to record sessions for this booking.',
    };
  }

  const reqPrescriptionId = String(params.requestedPrescriptionId ?? '').trim();
  if (!reqPrescriptionId) {
    return {
      ok: false,
      status: 400,
      error: 'A physiotherapist-assigned prescriptionId is required to save a session.',
    };
  }

  if (!prescription) {
    return {
      ok: false,
      status: 403,
      error: 'Assigned exercise prescription not found for this booking.',
    };
  }

  if (
    prescription.id !== reqPrescriptionId ||
    prescription.booking_id !== booking.id ||
    prescription.patient_id !== actor.id ||
    prescription.doctor_id !== booking.doctor_id
  ) {
    return {
      ok: false,
      status: 403,
      error:
        'You can only record sessions for exercises assigned to you by your physiotherapist for this booking.',
    };
  }

  const requestedExId = String(params.requestedExerciseId ?? '').trim();
  const prescribedExId = String(prescription.canonical_exercise_id ?? '').trim();

  if (
    prescribedExId &&
    requestedExId &&
    requestedExId.toLowerCase() !== prescribedExId.toLowerCase()
  ) {
    return {
      ok: false,
      status: 403,
      error:
        'Requested exercise does not match the physiotherapist-assigned exercise prescription.',
    };
  }

  const rawResolved = prescribedExId || requestedExId;
  const resolvedExerciseId =
    rawResolved.toLowerCase() === 'elbow_extension' ? 'ELBOW_EXTENSION' : rawResolved;
  if (!resolvedExerciseId) {
    return {
      ok: false,
      status: 400,
      error:
        'This prescription is missing a canonical exercise ID. Please ask your physiotherapist to select a supported exercise.',
    };
  }

  return {
    ok: true,
    prescription,
    resolvedExerciseId,
  };
}

/**
 * Builds an insert payload strictly matching `public.exercise_prescriptions` columns.
 */
export function buildExercisePrescriptionInsert(params: {
  bookingId: string;
  patientId: string;
  doctorId: string;
  body: Record<string, unknown>;
}) {
  const { bookingId, patientId, doctorId, body } = params;
  const canonicalId = String(
    body.canonicalExerciseId ?? body.exerciseCode ?? body.exerciseId ?? ''
  ).trim();

  return {
    booking_id: bookingId,
    patient_id: patientId,
    doctor_id: doctorId,
    canonical_exercise_id: canonicalId || null,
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
    target_rom_angle: clampRomAngle(body.targetRomAngle ?? 60) ?? 60,
    caution_notes_ar: String(body.cautionNotesAr ?? ''),
    caution_notes_en: String(body.cautionNotesEn ?? ''),
  };
}

/**
 * Builds an insert payload strictly matching `public.rehabilitation_sessions` columns
 * in `202612020001_initial_schema.sql`.
 */
export function buildRehabilitationSessionInsert(params: {
  booking: BookingOwnershipRecord;
  prescription: PrescriptionRecord;
  resolvedExerciseId: string;
  body: Record<string, unknown>;
  aiEvaluation: Record<string, unknown>;
}) {
  const { booking, prescription, resolvedExerciseId, body, aiEvaluation } = params;

  const validReps = normalizeNonNegativeInt(
    body.validRepetitions ?? aiEvaluation.reps_completed ?? body.repsCompleted ?? 0
  );
  const invalidReps = normalizeNonNegativeInt(body.invalidRepetitions ?? 0);
  const totalReps = Math.max(
    validReps + invalidReps,
    normalizeNonNegativeInt(body.totalRepetitions ?? validReps + invalidReps)
  );

  const averageRom = clampRomAngle(
    body.averageRom ?? aiEvaluation.measured_rom_deg ?? body.measuredRomDeg
  );
  const maxRom = clampRomAngle(body.maxRom ?? aiEvaluation.measured_rom_deg ?? averageRom);
  const targetRom = clampRomAngle(
    aiEvaluation.target_rom_deg ?? prescription.target_rom_angle ?? body.targetRomDeg
  );

  const movementConsistency = normalizeQualityGrade(
    body.movementConsistency ?? aiEvaluation.movement_quality_grade,
    'fair'
  );
  const trackingQuality = normalizeQualityGrade(
    body.trackingQuality ?? aiEvaluation.tracking_quality ?? movementConsistency,
    'fair'
  );

  const painLevelRaw = Number(body.painLevel ?? 0);
  const painLevel = Number.isFinite(painLevelRaw)
    ? Math.min(10, Math.max(0, Math.round(painLevelRaw)))
    : 0;

  const durationRaw = Number(body.durationSec ?? 0);
  const durationSec = Number.isFinite(durationRaw) && durationRaw >= 0
    ? Math.round(durationRaw * 100) / 100
    : 0;

  const warnings: unknown[] = Array.isArray(body.warnings)
    ? body.warnings
    : Array.isArray(aiEvaluation.warnings)
      ? aiEvaluation.warnings
      : [];

  const exerciseName = String(
    aiEvaluation.exercise_name ??
      prescription.title_en ??
      prescription.title_ar ??
      resolvedExerciseId
  ).trim();

  const summaryParts = [
    `Estimated 2D CV draft for ${exerciseName}: ${validReps}/${totalReps} valid reps`,
    averageRom !== null ? `average ROM ${averageRom}°` : null,
    targetRom !== null ? `target ${targetRom}°` : null,
    `movement consistency: ${movementConsistency}`,
    'Pending clinician review (not a clinical diagnosis).',
  ].filter(Boolean);

  return {
    external_session_id: body.externalSessionId ? String(body.externalSessionId).trim() : null,
    patient_id: booking.patient_id,
    doctor_id: booking.doctor_id,
    booking_id: booking.id,
    prescription_id: prescription.id,
    exercise_id: resolvedExerciseId,
    exercise_name: exerciseName,
    config_version: String(body.configVersion ?? '1.0.0').trim() || '1.0.0',
    camera_view: String(body.cameraView ?? 'unknown').trim() || 'unknown',
    duration_sec: durationSec,
    measured_and_estimated_cv: {
      provenance: 'estimated_2d_cv',
      average_rom_deg: averageRom,
      max_rom_deg: maxRom,
      target_rom_deg: targetRom,
      rom_achievement_pct: aiEvaluation.rom_achievement_pct ?? null,
      evaluation: aiEvaluation,
    },
    patient_reported: {
      provenance: 'patient_reported',
      pain_level: painLevel,
      symptoms_text: String(body.symptomsText ?? '').trim(),
    },
    ai_generated_summary: summaryParts.join(' · '),
    total_repetitions: totalReps,
    valid_repetitions: validReps,
    invalid_repetitions: invalidReps,
    average_rom: averageRom,
    movement_consistency: movementConsistency,
    tracking_quality: trackingQuality,
    warnings,
    review_status: 'draft_pending_clinician_review' as const,
  };
}

/**
 * Builds an insert payload strictly matching `public.rom_progress_points` columns
 * in `202612020001_initial_schema.sql`.
 */
export function buildRomProgressPointInsert(params: {
  bookingId: string;
  patientId: string;
  sessionId?: string | null;
  sessionDate?: string | null;
  sessionNumber: number;
  measuredAngle: number;
  targetAngle?: number | null;
  jointName: string;
  provenance?: string;
}) {
  const dateStr =
    params.sessionDate && /^\d{4}-\d{2}-\d{2}$/.test(params.sessionDate)
      ? params.sessionDate
      : new Date().toISOString().split('T')[0];

  return {
    booking_id: params.bookingId,
    patient_id: params.patientId,
    session_id: params.sessionId ?? null,
    session_date: dateStr,
    session_number: Math.max(1, Math.floor(params.sessionNumber || 1)),
    measured_angle: clampRomAngle(params.measuredAngle) ?? 0,
    target_angle: clampRomAngle(params.targetAngle ?? null),
    joint_name: String(params.jointName || 'Target Joint').trim(),
    provenance: params.provenance || 'estimated_2d_cv',
  };
}

/**
 * Maps a `public.rehabilitation_sessions` row into a consistent API response shape
 * readable by both the patient and the assigned physiotherapist.
 */
export function mapRehabilitationSessionRow(
  row: Record<string, unknown>
): MappedRehabilitationSession {
  return {
    id: String(row.id),
    bookingId: row.booking_id ? String(row.booking_id) : null,
    patientId: String(row.patient_id),
    doctorId: row.doctor_id ? String(row.doctor_id) : null,
    prescriptionId: row.prescription_id ? String(row.prescription_id) : null,
    exerciseId: String(row.exercise_id ?? ''),
    exerciseName: String(row.exercise_name ?? ''),
    configVersion: String(row.config_version ?? '1.0.0'),
    cameraView: String(row.camera_view ?? 'unknown'),
    sessionTimestamp: String(row.session_timestamp ?? row.created_at ?? ''),
    durationSec: Number(row.duration_sec ?? 0),
    totalRepetitions: Number(row.total_repetitions ?? 0),
    validRepetitions: Number(row.valid_repetitions ?? 0),
    invalidRepetitions: Number(row.invalid_repetitions ?? 0),
    averageRom: row.average_rom !== null && row.average_rom !== undefined ? Number(row.average_rom) : null,
    movementConsistency: normalizeQualityGrade(row.movement_consistency, 'unreliable'),
    trackingQuality: normalizeQualityGrade(row.tracking_quality, 'unreliable'),
    measuredAndEstimatedCv:
      row.measured_and_estimated_cv && typeof row.measured_and_estimated_cv === 'object'
        ? (row.measured_and_estimated_cv as Record<string, unknown>)
        : {},
    patientReported:
      row.patient_reported && typeof row.patient_reported === 'object'
        ? (row.patient_reported as Record<string, unknown>)
        : {},
    aiGeneratedSummary: String(row.ai_generated_summary ?? ''),
    warnings: Array.isArray(row.warnings) ? row.warnings : [],
    reviewStatus: String(row.review_status ?? 'draft_pending_clinician_review'),
    createdAt: String(row.created_at ?? ''),
  };
}
