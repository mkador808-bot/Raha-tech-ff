import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authorizePatientExerciseSession,
  buildExercisePrescriptionInsert,
  buildRehabilitationSessionInsert,
  buildRomProgressPointInsert,
  canReadBookingWorkspace,
  mapRehabilitationSessionRow,
  normalizeQualityGrade,
} from '../src/lib/rehabilitation/session-persistence.ts';

const BOOKING = {
  id: 'bk-1001',
  patient_id: 'pat-1',
  doctor_id: 'doc-1',
  status: 'approved',
};

const PRESCRIPTION = {
  id: 'rx-1001',
  booking_id: 'bk-1001',
  patient_id: 'pat-1',
  doctor_id: 'doc-1',
  canonical_exercise_id: 'seated_knee_extension',
  title_ar: 'مد الركبة أثناء الجلوس',
  title_en: 'Seated Knee Extension',
  target_area: 'Knee',
  target_joint: 'knee_right',
  target_rom_angle: 85,
};

test('authorizePatientExerciseSession permits patient for physiotherapist-assigned prescription on matching booking', () => {
  const res = authorizePatientExerciseSession({
    actor: { id: 'pat-1', role: 'patient' },
    booking: BOOKING,
    prescription: PRESCRIPTION,
    requestedPrescriptionId: 'rx-1001',
    requestedExerciseId: 'seated_knee_extension',
  });

  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.resolvedExerciseId, 'seated_knee_extension');
    assert.equal(res.prescription.id, 'rx-1001');
  }
});

test('authorizePatientExerciseSession rejects missing prescription, wrong patient, wrong booking, mismatched exercise, and doctor role', () => {
  // Missing prescriptionId
  const missingRx = authorizePatientExerciseSession({
    actor: { id: 'pat-1', role: 'patient' },
    booking: BOOKING,
    prescription: null,
    requestedPrescriptionId: '',
  });
  assert.equal(missingRx.ok, false);
  if (!missingRx.ok) assert.equal(missingRx.status, 400);

  // Doctor trying to save a patient session
  const doctorAttempt = authorizePatientExerciseSession({
    actor: { id: 'doc-1', role: 'doctor' },
    booking: BOOKING,
    prescription: PRESCRIPTION,
    requestedPrescriptionId: 'rx-1001',
  });
  assert.equal(doctorAttempt.ok, false);
  if (!doctorAttempt.ok) assert.equal(doctorAttempt.status, 403);

  // Another patient trying to save under pat-1's booking
  const otherPatient = authorizePatientExerciseSession({
    actor: { id: 'pat-2', role: 'patient' },
    booking: BOOKING,
    prescription: PRESCRIPTION,
    requestedPrescriptionId: 'rx-1001',
  });
  assert.equal(otherPatient.ok, false);
  if (!otherPatient.ok) assert.equal(otherPatient.status, 403);

  // Prescription belongs to a different booking
  const wrongBookingRx = authorizePatientExerciseSession({
    actor: { id: 'pat-1', role: 'patient' },
    booking: BOOKING,
    prescription: { ...PRESCRIPTION, booking_id: 'bk-9999' },
    requestedPrescriptionId: 'rx-1001',
  });
  assert.equal(wrongBookingRx.ok, false);
  if (!wrongBookingRx.ok) assert.equal(wrongBookingRx.status, 403);

  // Patient tries to submit an unassigned exercise ID against a different prescription
  const swappedExercise = authorizePatientExerciseSession({
    actor: { id: 'pat-1', role: 'patient' },
    booking: BOOKING,
    prescription: PRESCRIPTION,
    requestedPrescriptionId: 'rx-1001',
    requestedExerciseId: 'shoulder_flexion',
  });
  assert.equal(swappedExercise.ok, false);
  if (!swappedExercise.ok) assert.equal(swappedExercise.status, 403);
});

test('buildRehabilitationSessionInsert matches exact public.rehabilitation_sessions columns with zero legacy mismatches', () => {
  const row = buildRehabilitationSessionInsert({
    booking: BOOKING,
    prescription: PRESCRIPTION,
    resolvedExerciseId: 'seated_knee_extension',
    body: {
      durationSec: 145.5,
      validRepetitions: 8,
      invalidRepetitions: 2,
      totalRepetitions: 10,
      cameraView: 'side',
      painLevel: 2,
      symptomsText: 'Mild stiffness at end range',
      warnings: [{ code: 'SLIGHT_TRUNK_LEAN' }],
    },
    aiEvaluation: {
      exercise_name: 'Seated Knee Extension',
      measured_rom_deg: 78.5,
      target_rom_deg: 85,
      rom_achievement_pct: 92.4,
      movement_quality_grade: 'good',
    },
  });

  // Exact schema columns present
  assert.equal(row.patient_id, 'pat-1');
  assert.equal(row.doctor_id, 'doc-1');
  assert.equal(row.booking_id, 'bk-1001');
  assert.equal(row.prescription_id, 'rx-1001');
  assert.equal(row.exercise_id, 'seated_knee_extension');
  assert.equal(row.total_repetitions, 10);
  assert.equal(row.valid_repetitions, 8);
  assert.equal(row.invalid_repetitions, 2);
  assert.equal(row.average_rom, 78.5);
  assert.equal(row.movement_consistency, 'good');
  assert.equal(row.tracking_quality, 'good');
  assert.equal(row.review_status, 'draft_pending_clinician_review');
  assert.equal(row.patient_reported.pain_level, 2);
  assert.equal(row.measured_and_estimated_cv.provenance, 'estimated_2d_cv');

  // Legacy mismatched columns MUST NOT exist
  for (const forbidden of [
    'exercise_code',
    'total_reps',
    'valid_reps',
    'average_rom_deg',
    'max_rom_deg',
    'movement_quality_grade',
    'pain_score_post',
    'ai_summary',
  ]) {
    assert.equal(forbidden in row, false, `Unexpected legacy column: ${forbidden}`);
  }
});

test('buildRomProgressPointInsert and buildExercisePrescriptionInsert match exact schema columns', () => {
  const rom = buildRomProgressPointInsert({
    bookingId: 'bk-1001',
    patientId: 'pat-1',
    sessionId: 'sess-1',
    sessionDate: '2026-12-03',
    sessionNumber: 3,
    measuredAngle: 82,
    targetAngle: 85,
    jointName: 'knee_right',
  });
  assert.equal(rom.session_date, '2026-12-03');
  assert.equal('recorded_date' in rom, false);
  assert.equal(rom.provenance, 'estimated_2d_cv');
  assert.equal(rom.session_id, 'sess-1');

  const rx = buildExercisePrescriptionInsert({
    bookingId: 'bk-1001',
    patientId: 'pat-1',
    doctorId: 'doc-1',
    body: {
      exerciseCode: 'seated_knee_extension',
      titleAr: 'مد الركبة',
      titleEn: 'Seated Knee Extension',
      targetRomAngle: 85,
    },
  });
  assert.equal(rx.canonical_exercise_id, 'seated_knee_extension');
  assert.equal('exercise_code' in rx, false);
});

test('assigned physiotherapist and patient can read saved sessions while unrelated users are blocked', () => {
  assert.equal(canReadBookingWorkspace({ id: 'pat-1', role: 'patient' }, BOOKING), true);
  assert.equal(canReadBookingWorkspace({ id: 'doc-1', role: 'doctor' }, BOOKING), true);
  assert.equal(canReadBookingWorkspace({ id: 'adm-1', role: 'admin' }, BOOKING), true);
  assert.equal(canReadBookingWorkspace({ id: 'doc-2', role: 'doctor' }, BOOKING), false);
  assert.equal(canReadBookingWorkspace({ id: 'pat-2', role: 'patient' }, BOOKING), false);

  const mapped = mapRehabilitationSessionRow({
    id: 'sess-1',
    booking_id: 'bk-1001',
    patient_id: 'pat-1',
    doctor_id: 'doc-1',
    prescription_id: 'rx-1001',
    exercise_id: 'seated_knee_extension',
    exercise_name: 'Seated Knee Extension',
    total_repetitions: 10,
    valid_repetitions: 9,
    invalid_repetitions: 1,
    average_rom: 82.5,
    movement_consistency: 'good',
    tracking_quality: 'fair',
    review_status: 'draft_pending_clinician_review',
    created_at: '2026-12-03T07:00:00Z',
  });

  assert.equal(mapped.prescriptionId, 'rx-1001');
  assert.equal(mapped.validRepetitions, 9);
  assert.equal(mapped.averageRom, 82.5);
  assert.equal(mapped.movementConsistency, 'good');
  assert.equal(mapped.trackingQuality, 'fair');
  assert.equal(normalizeQualityGrade('INVALID_GRADE'), 'unreliable');
});

test('ELBOW_EXTENSION prescription authorizes case-insensitively and persists canonical ELBOW_EXTENSION identifier', () => {
  const elbowRx = {
    ...PRESCRIPTION,
    id: 'rx-elbow-1',
    canonical_exercise_id: 'ELBOW_EXTENSION',
    title_en: 'Elbow Extension',
    title_ar: 'تمديد مفصل المرفق',
    target_joint: 'elbow',
  };
  const authz = authorizePatientExerciseSession({
    actor: { id: 'pat-1', role: 'patient' },
    booking: BOOKING,
    prescription: elbowRx,
    requestedPrescriptionId: 'rx-elbow-1',
    requestedExerciseId: 'elbow_extension',
  });
  assert.equal(authz.ok, true);
  if (authz.ok) {
    assert.equal(authz.resolvedExerciseId, 'ELBOW_EXTENSION');
    const row = buildRehabilitationSessionInsert({
      booking: BOOKING,
      prescription: elbowRx,
      resolvedExerciseId: authz.resolvedExerciseId,
      body: { validRepetitions: 10, totalRepetitions: 10, averageRom: 112 },
      aiEvaluation: { exercise_name: 'Elbow Extension', measured_rom_deg: 112 },
    });
    assert.equal(row.exercise_id, 'ELBOW_EXTENSION');
    assert.equal(row.review_status, 'draft_pending_clinician_review');
  }
});
