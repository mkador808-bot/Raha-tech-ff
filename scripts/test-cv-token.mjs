import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_LOCAL_CV_WS_URL,
  resolveCvWebSocketUrl,
  signCvSessionToken,
  verifyCvSummarySignature,
} from '../src/lib/rehabilitation/cv-token.ts';

const TEST_SECRET = 'phase3-cross-language-hmac-test-secret-32-chars';

test('resolveCvWebSocketUrl defaults to local 127.0.0.1:8001 and supports custom production URLs', () => {
  assert.equal(resolveCvWebSocketUrl(''), DEFAULT_LOCAL_CV_WS_URL);
  assert.equal(resolveCvWebSocketUrl('wss://cv.raha-tech.example.com'), 'wss://cv.raha-tech.example.com/ws/cv/session');
  assert.equal(
    resolveCvWebSocketUrl('wss://cv.raha-tech.example.com/ws/cv/session'),
    'wss://cv.raha-tech.example.com/ws/cv/session'
  );
});

test('signCvSessionToken rejects missing or too-short secrets', () => {
  assert.throws(() =>
    signCvSessionToken(
      {
        session_id: 's1',
        patient_id: 'p1',
        booking_id: 'b1',
        prescription_id: 'rx1',
        exercise_id: 'seated_knee_extension',
        iat: 1000,
        exp: 1600,
      },
      'too-short'
    )
  );
});

test('Node-signed CV session token is accepted by Python cv_api.verify_session_token', () => {
  const now = Math.floor(Date.now() / 1000);
  const token = signCvSessionToken(
    {
      session_id: 'cv-interop-001',
      patient_id: 'pat-interop-1',
      booking_id: 'bk-interop-1',
      prescription_id: 'rx-interop-1',
      exercise_id: 'seated_knee_extension',
      iat: now - 5,
      exp: now + 300,
      side: 'right',
      camera_view: 'unknown',
      target_fps: 6,
      clinician_target_rom: 85,
    },
    TEST_SECRET
  );

  const venvPython = path.join(process.cwd(), '.venv', 'Scripts', 'python.exe');
  if (!fs.existsSync(venvPython)) {
    return; // Skip cross-process check if local .venv is absent (e.g., CI)
  }

  const pyCode = [
    'import json, sys',
    'from raha_ai_engine.exercises.exercise_registry import ExerciseRegistry',
    'from raha_ai_engine.server.cv_api import verify_session_token',
    'claims = verify_session_token(sys.argv[1], secret=sys.argv[2], registry=ExerciseRegistry(load_builtin=True))',
    'print(json.dumps({"session_id": claims.session_id, "patient_id": claims.patient_id, "exercise_id": claims.exercise_id}))',
  ].join('\n');

  const out = execFileSync(venvPython, ['-c', pyCode, token, TEST_SECRET], {
    cwd: process.cwd(),
    env: { ...process.env, PYTHONPATH: process.cwd() },
    encoding: 'utf-8',
  });

  const parsed = JSON.parse(out.trim());
  assert.equal(parsed.session_id, 'cv-interop-001');
  assert.equal(parsed.patient_id, 'pat-interop-1');
  assert.equal(parsed.exercise_id, 'seated_knee_extension');
});

test('verifyCvSummarySignature validates canonical HMAC signature and rejects tampering', () => {
  const summary = {
    exercise_id: 'seated_knee_extension',
    patient_id: 'pat-1',
    session_id: 'sess-1',
    valid_frames: 12,
  };
  const canonical = JSON.stringify(summary);
  const sig = crypto
    .createHmac('sha256', TEST_SECRET)
    .update(canonical, 'utf-8')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  assert.equal(verifyCvSummarySignature(summary, sig, TEST_SECRET), true);
  assert.equal(
    verifyCvSummarySignature({ ...summary, valid_frames: 999 }, sig, TEST_SECRET),
    false
  );
  assert.equal(verifyCvSummarySignature(summary, 'invalid-sig', TEST_SECRET), false);
});
