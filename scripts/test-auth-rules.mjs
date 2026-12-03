import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getRouteAccessRequirement,
  getDefaultDashboardForRole,
  isRoleAuthorized,
} from '../src/lib/supabase/auth-rules.ts';
import {
  isSupabaseConfigured,
  getSupabaseServiceRoleKey,
  isValidSupabasePublicKeyFormat,
} from '../src/lib/supabase/config.ts';
import {
  isEmailRateLimitError,
  getEmailRateLimitMessage,
  isDuplicateEmailSignUp,
  getDuplicateEmailMessage,
  isLoginRoleMismatch,
  getRoleMismatchMessage,
} from '../src/lib/supabase/auth-errors.ts';

test('getRouteAccessRequirement enforces role rules for protected routes', () => {
  assert.deepEqual(getRouteAccessRequirement('/patient/dashboard'), {
    required: true,
    allowedRoles: ['patient'],
  });
  assert.deepEqual(getRouteAccessRequirement('/patient'), {
    required: true,
    allowedRoles: ['patient'],
  });
  assert.deepEqual(getRouteAccessRequirement('/doctor/dashboard'), {
    required: true,
    allowedRoles: ['doctor'],
  });
  assert.deepEqual(getRouteAccessRequirement('/doctor'), {
    required: true,
    allowedRoles: ['doctor'],
  });
  assert.deepEqual(getRouteAccessRequirement('/workspace/booking-123'), {
    required: true,
    allowedRoles: ['patient', 'doctor'],
  });
});

test('getRouteAccessRequirement leaves public routes unprotected', () => {
  assert.deepEqual(getRouteAccessRequirement('/'), { required: false });
  assert.deepEqual(getRouteAccessRequirement('/login'), { required: false });
  assert.deepEqual(getRouteAccessRequirement('/register/patient'), { required: false });
  assert.deepEqual(getRouteAccessRequirement('/register/doctor'), { required: false });
  assert.deepEqual(getRouteAccessRequirement('/doctors'), { required: false });
});

test('isRoleAuthorized blocks unauthenticated and cross-role access', () => {
  assert.equal(isRoleAuthorized(null, ['patient']), false);
  assert.equal(isRoleAuthorized(null, ['doctor']), false);
  assert.equal(isRoleAuthorized('patient', ['doctor']), false);
  assert.equal(isRoleAuthorized('doctor', ['patient']), false);
  assert.equal(isRoleAuthorized('patient', ['patient']), true);
  assert.equal(isRoleAuthorized('doctor', ['doctor']), true);
  assert.equal(isRoleAuthorized('patient', ['patient', 'doctor']), true);
  assert.equal(isRoleAuthorized('doctor', ['patient', 'doctor']), true);
});

test('getDefaultDashboardForRole maps roles accurately', () => {
  assert.equal(getDefaultDashboardForRole('patient'), '/patient/dashboard');
  assert.equal(getDefaultDashboardForRole('doctor'), '/doctor/dashboard');
  assert.equal(getDefaultDashboardForRole('admin'), '/admin');
  assert.equal(getDefaultDashboardForRole(null), '/');
});

test('getSupabaseServiceRoleKey throws if accessed in a browser context', () => {
  const originalWindow = globalThis.window;
  try {
    globalThis.window = {};
    assert.throws(
      () => getSupabaseServiceRoleKey(),
      /cannot be accessed in browser code/
    );
  } finally {
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  }
});

test('isSupabaseConfigured returns false when env vars are empty', () => {
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  try {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    assert.equal(isSupabaseConfigured(), false);
  } finally {
    if (prevUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    if (prevKey !== undefined) process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevKey;
  }
});

test('isEmailRateLimitError detects Supabase rate-limit codes, status 429, and messages', () => {
  assert.equal(isEmailRateLimitError({ code: 'over_email_send_rate_limit' }), true);
  assert.equal(isEmailRateLimitError({ status: 429 }), true);
  assert.equal(isEmailRateLimitError({ message: 'email rate limit exceeded' }), true);
  assert.equal(isEmailRateLimitError({ message: 'Invalid login credentials' }), false);
  assert.equal(isEmailRateLimitError(null), false);
});

test('getEmailRateLimitMessage returns clear bilingual retry guidance', () => {
  const en = getEmailRateLimitMessage('en', 45);
  const ar = getEmailRateLimitMessage('ar', 45);
  assert.match(en, /45 seconds/);
  assert.match(en, /sign in/i);
  assert.match(ar, /45 ثانية/);
});

test('isDuplicateEmailSignUp detects explicit errors and obfuscated empty identities', () => {
  assert.equal(isDuplicateEmailSignUp(null, { code: 'user_already_exists' }), true);
  assert.equal(isDuplicateEmailSignUp(null, { message: 'User already registered' }), true);
  assert.equal(isDuplicateEmailSignUp(null, { code: '23505' }), true);
  assert.equal(isDuplicateEmailSignUp({ user: { identities: [] } }, null), true);
  assert.equal(isDuplicateEmailSignUp({ user: { identities: [{ id: '1' }] } }, null), false);
  assert.equal(isDuplicateEmailSignUp(null, { message: 'Weak password' }), false);

  assert.match(getDuplicateEmailMessage('en', 'doctor'), /only one account/i);
  assert.match(getDuplicateEmailMessage('ar', 'doctor'), /حساب واحد/);
});

test('isLoginRoleMismatch blocks doctor-on-patient and patient-on-doctor login', () => {
  assert.equal(isLoginRoleMismatch('doctor', 'patient'), true);
  assert.equal(isLoginRoleMismatch('patient', 'doctor'), true);
  assert.equal(isLoginRoleMismatch('doctor', 'doctor'), false);
  assert.equal(isLoginRoleMismatch('patient', 'patient'), false);
  assert.equal(isLoginRoleMismatch('admin', 'patient'), false);
  assert.equal(isLoginRoleMismatch('admin', 'doctor'), false);

  assert.match(getRoleMismatchMessage('en', 'doctor'), /doctor account/i);
  assert.match(getRoleMismatchMessage('en', 'patient'), /patient account/i);
  assert.match(getRoleMismatchMessage('ar', 'doctor'), /حساب طبيب/);
  assert.match(getRoleMismatchMessage('ar', 'patient'), /حساب مريض/);
});

test('isValidSupabasePublicKeyFormat rejects truncated keys and accepts JWT/publishable formats', () => {
  assert.equal(isValidSupabasePublicKeyFormat('short-24-char-truncated!'), false);
  assert.equal(isValidSupabasePublicKeyFormat(''), false);
  assert.equal(
    isValidSupabasePublicKeyFormat('sb_publishable_1234567890abcdefghijklmnop'),
    true
  );
  assert.equal(
    isValidSupabasePublicKeyFormat(`eyJ${'a'.repeat(40)}.${'b'.repeat(40)}.${'c'.repeat(40)}`),
    true
  );
});
