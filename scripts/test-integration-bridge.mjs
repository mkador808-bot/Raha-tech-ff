import test from 'node:test';
import assert from 'node:assert/strict';
import { invokePythonAI } from '../src/lib/ai/python-bridge.ts';
import {
  buildDoctorCredentialStoragePath,
  buildMedicalReportStoragePath,
  validateUploadFile,
} from '../src/lib/supabase/storage.ts';
import {
  getRouteAccessRequirement,
  isRoleAuthorized,
} from '../src/lib/supabase/auth-rules.ts';

test('Node -> Python AI Engine bridge returns 20 exercises and health status', async () => {
  const health = await invokePythonAI('health');
  assert.equal(health.ok, true);
  assert.equal(health.data?.exercise_count, 20);

  const exercises = await invokePythonAI('list_exercises');
  assert.equal(exercises.ok, true);
  assert.equal(exercises.data?.count, 20);
});

test('Node -> Python AI Engine Smart Pain Guard flags red-flag symptoms', async () => {
  const res = await invokePythonAI('pain_guard', {
    pain_level: 7,
    symptoms_text: 'sharp pain with numbness',
  });
  assert.equal(res.ok, true);
  assert.equal(res.data?.should_stop_session, true);
  assert.equal(res.data?.notify_doctor_immediately, true);
  assert.equal(res.data?.review_status, 'draft_pending_clinician_review');
});

test('Node -> Python AI Engine RAG returns grounded citations and disclaimer', async () => {
  const res = await invokePythonAI('rag_query', {
    question: 'camera setup for seated knee extension',
  });
  assert.equal(res.ok, true);
  assert.equal(res.data?.grounded, true);
  assert.ok(Array.isArray(res.data?.citations) && res.data.citations.length >= 1);
});

test('Node -> Python AI Engine session evaluation and draft clinical report generation', async () => {
  const evalRes = await invokePythonAI('evaluate_session', {
    exercise_id: 'seated_knee_extension',
    angles: [10, 45, 78, 40, 12],
    reps_completed: 10,
    pain_level: 2,
  });
  assert.equal(evalRes.ok, true);
  assert.equal(evalRes.data?.measured_rom_deg, 68);
  assert.equal(evalRes.data?.review_status, 'draft_pending_clinician_review');

  const repRes = await invokePythonAI('generate_report', {
    patient_id: 'pat-integration-1',
    exercise_id: 'seated_knee_extension',
    total_reps: 10,
    valid_reps: 9,
    average_rom: 68,
    max_rom: 78,
    movement_quality_grade: 'good',
  });
  assert.equal(repRes.ok, true);
  assert.equal(repRes.data?.review_status, 'draft_pending_clinician_review');
});

test('Private storage upload validation enforces MIME types, size limits, and RLS folder prefixes', () => {
  assert.equal(
    validateUploadFile({ size: 1024, mimeType: 'application/pdf', fileName: 'mri.pdf' }).ok,
    true
  );
  assert.equal(
    validateUploadFile({ size: 1024, mimeType: 'application/x-msdownload', fileName: 'bad.exe' }).ok,
    false
  );
  assert.equal(
    validateUploadFile({ size: 20 * 1024 * 1024, mimeType: 'application/pdf', fileName: 'huge.pdf' }).ok,
    false
  );

  const medPath = buildMedicalReportStoragePath('uid-patient-1', 'book-99', '../evil path/mri scan.pdf', 1700000000000);
  assert.ok(medPath.startsWith('uid-patient-1/book-99/'));
  assert.ok(!medPath.includes('..'));

  const credPath = buildDoctorCredentialStoragePath('uid-doc-1', 'license (1).png', 1700000000000);
  assert.ok(credPath.startsWith('uid-doc-1/'));
});

test('Admin verification route is strictly restricted to admin role', () => {
  const req = getRouteAccessRequirement('/admin/verifications');
  assert.deepEqual(req, { required: true, allowedRoles: ['admin'] });
  assert.equal(isRoleAuthorized('patient', req.allowedRoles), false);
  assert.equal(isRoleAuthorized('doctor', req.allowedRoles), false);
  assert.equal(isRoleAuthorized('admin', req.allowedRoles), true);
});
