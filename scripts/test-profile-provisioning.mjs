import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveProvisioningRole,
  provisionAuthenticatedUserProfile,
} from '../src/lib/supabase/profile-provisioning.ts';

function createMockSupabase(initialTables = {}) {
  const tables = {
    profiles: [...(initialTables.profiles ?? [])],
    patients: [...(initialTables.patients ?? [])],
    doctors: [...(initialTables.doctors ?? [])],
  };

  const client = {
    tables,
    from(table) {
      return {
        select() {
          return {
            eq(col, val) {
              return {
                async maybeSingle() {
                  const row = tables[table].find((r) => r[col] === val) ?? null;
                  return { data: row, error: null };
                },
              };
            },
          };
        },
        async insert(payload) {
          const exists = tables[table].some((r) => r.id === payload.id);
          if (exists) {
            return { error: { code: '23505', message: 'duplicate key value' } };
          }
          tables[table].push({ ...payload });
          return { error: null };
        },
      };
    },
  };

  return client;
}

test('resolveProvisioningRole blocks role switching for existing profiles', () => {
  const res = resolveProvisioningRole({
    existingProfileRole: 'patient',
    metadataRole: 'patient',
    requestedRole: 'doctor',
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 403);
  }
});

test('resolveProvisioningRole blocks self-assigning admin role', () => {
  const res = resolveProvisioningRole({
    existingProfileRole: null,
    metadataRole: null,
    requestedRole: 'admin',
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 400);
  }
});

test('resolveProvisioningRole preserves sign-up metadata role even if login UI selected another role', () => {
  const res = resolveProvisioningRole({
    existingProfileRole: null,
    metadataRole: 'doctor',
    requestedRole: 'patient',
  });
  assert.deepEqual(res, { ok: true, role: 'doctor', isExisting: false });
});

test('provisions profile and patient row for authenticated user missing profile and metadata role', async () => {
  const supabase = createMockSupabase();
  const user = {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'existing.patient@raha-tech.com',
    user_metadata: {},
  };

  const result = await provisionAuthenticatedUserProfile(supabase, user, {
    role: 'patient',
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.profile.role, 'patient');
    assert.equal(result.profile.email, 'existing.patient@raha-tech.com');
  }
  assert.equal(supabase.tables.profiles.length, 1);
  assert.equal(supabase.tables.profiles[0].role, 'patient');
  assert.equal(supabase.tables.patients.length, 1);
  assert.equal(supabase.tables.patients[0].id, user.id);
  assert.equal(supabase.tables.doctors.length, 0);
});

test('provisions doctor profile from camelCase sign-up user_metadata in callback flow', async () => {
  const supabase = createMockSupabase();
  const user = {
    id: '00000000-0000-4000-8000-000000000002',
    email: 'dr.hossam@raha-tech.com',
    user_metadata: {
      role: 'doctor',
      full_name: 'د. حسام السيد',
      nameAr: 'د. حسام السيد',
      nameEn: 'Dr. Hossam El-Sayed',
      phone: '+201012345678',
      age: 38,
      gender: 'male',
      governorate: 'cairo',
      clinicAddress: { area: 'Maadi', street: 'Road 9' },
      onlineAvailable: true,
      classification: 'specialized',
      primarySpecialty: 'sports',
      additionalSpecialties: ['orthopedic'],
      pricing: { inClinic: 450, online: 350 },
    },
  };

  // Even if caller passes no body (email callback) or wrong requested role, metadata role wins
  const result = await provisionAuthenticatedUserProfile(supabase, user, {
    role: 'patient',
  });

  assert.equal(result.ok, true);
  assert.equal(supabase.tables.profiles.length, 1);
  assert.equal(supabase.tables.profiles[0].role, 'doctor');
  assert.equal(supabase.tables.doctors.length, 1);
  assert.equal(supabase.tables.doctors[0].name_ar, 'د. حسام السيد');
  assert.equal(supabase.tables.doctors[0].name_en, 'Dr. Hossam El-Sayed');
  assert.equal(supabase.tables.doctors[0].primary_specialty, 'sports');
  assert.equal(supabase.tables.doctors[0].is_verified_admin, false);
  assert.equal(supabase.tables.doctors[0].rating, 0);
  assert.equal(supabase.tables.doctors[0].reviews_count, 0);
});

test('recovers missing role-table row when profile already exists without changing role', async () => {
  const userId = '00000000-0000-4000-8000-000000000003';
  const supabase = createMockSupabase({
    profiles: [
      {
        id: userId,
        role: 'patient',
        full_name: 'Existing Patient',
        email: 'partial@raha-tech.com',
        phone: '+201099999999',
      },
    ],
  });

  const user = {
    id: userId,
    email: 'partial@raha-tech.com',
    user_metadata: {},
  };

  // Attempting to switch to doctor must fail with 403
  const switchAttempt = await provisionAuthenticatedUserProfile(supabase, user, {
    role: 'doctor',
  });
  assert.equal(switchAttempt.ok, false);
  if (!switchAttempt.ok) {
    assert.equal(switchAttempt.status, 403);
  }
  assert.equal(supabase.tables.doctors.length, 0);

  // Calling with matching role completes missing patients row idempotently
  const recovery = await provisionAuthenticatedUserProfile(supabase, user, {
    role: 'patient',
  });
  assert.equal(recovery.ok, true);
  assert.equal(supabase.tables.profiles.length, 1);
  assert.equal(supabase.tables.patients.length, 1);
  assert.equal(supabase.tables.patients[0].id, userId);
});
