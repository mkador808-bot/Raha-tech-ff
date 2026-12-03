import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createManagedUserAsAdmin,
  validateAdminCreateUserInput,
} from '../src/lib/supabase/admin-users.ts';
import {
  getRouteAccessRequirement,
  isRoleAuthorized,
} from '../src/lib/supabase/auth-rules.ts';
import { bootstrapFirstAdmin, parseEnvContent } from './bootstrap-first-admin.mjs';

function createMockAdminClient(options = {}) {
  const tables = {
    profiles: [...(options.profiles ?? [])],
    patients: [...(options.patients ?? [])],
    doctors: [...(options.doctors ?? [])],
  };
  const authUsers = [...(options.authUsers ?? [])];
  const deletedAuthIds = [];
  let seq = 1;

  const client = {
    tables,
    authUsers,
    deletedAuthIds,
    auth: {
      admin: {
        async createUser({ email, password, user_metadata }) {
          if (authUsers.some((u) => u.email === email)) {
            return { data: null, error: { code: 'email_exists', message: 'Email already exists' } };
          }
          const user = {
            id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
            email,
            password,
            user_metadata,
          };
          authUsers.push(user);
          return { data: { user }, error: null };
        },
        async inviteUserByEmail(email, { data }) {
          if (authUsers.some((u) => u.email === email)) {
            return { data: null, error: { code: 'email_exists', message: 'Email already exists' } };
          }
          const user = {
            id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
            email,
            invited: true,
            user_metadata: data,
          };
          authUsers.push(user);
          return { data: { user }, error: null };
        },
        async deleteUser(id) {
          deletedAuthIds.push(id);
          const idx = authUsers.findIndex((u) => u.id === id);
          if (idx >= 0) authUsers.splice(idx, 1);
          // Simulate ON DELETE CASCADE
          for (const tbl of ['profiles', 'patients', 'doctors']) {
            const rIdx = tables[tbl].findIndex((r) => r.id === id);
            if (rIdx >= 0) tables[tbl].splice(rIdx, 1);
          }
          return { data: {}, error: null };
        },
      },
    },
    from(table) {
      return {
        select() {
          return {
            ilike(col, val) {
              return {
                async maybeSingle() {
                  const row =
                    tables[table].find(
                      (r) => String(r[col] ?? '').toLowerCase() === String(val).toLowerCase()
                    ) ?? null;
                  return { data: row, error: null };
                },
              };
            },
            eq(col, val) {
              return {
                limit() {
                  return Promise.resolve({
                    data: tables[table].filter((r) => r[col] === val),
                    error: null,
                  });
                },
              };
            },
          };
        },
        async insert(payload) {
          if (options.failTable === table) {
            return { error: { code: '23514', message: `Simulated ${table} insert failure` } };
          }
          if (
            tables[table].some(
              (r) =>
                r.id === payload.id ||
                (payload.email && String(r.email ?? '').toLowerCase() === payload.email.toLowerCase())
            )
          ) {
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

test('Admin dashboard routes reject unauthenticated, patient, and doctor roles', () => {
  for (const route of ['/admin', '/admin/verifications']) {
    const req = getRouteAccessRequirement(route);
    assert.deepEqual(req, { required: true, allowedRoles: ['admin'] });
    assert.equal(isRoleAuthorized(null, req.allowedRoles), false);
    assert.equal(isRoleAuthorized('patient', req.allowedRoles), false);
    assert.equal(isRoleAuthorized('doctor', req.allowedRoles), false);
    assert.equal(isRoleAuthorized('admin', req.allowedRoles), true);
  }
});

test('validateAdminCreateUserInput forbids creating admin accounts through user management API', () => {
  const res = validateAdminCreateUserInput({
    role: 'admin',
    email: 'evil@raha-tech.com',
    phone: '+201000000000',
    fullName: 'Fake Admin',
  });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.status, 400);
});

test('creates patient account with linked Auth UUID across auth.users, profiles, and patients', async () => {
  const adminClient = createMockAdminClient();
  const res = await createManagedUserAsAdmin(adminClient, {
    role: 'patient',
    email: 'Patient.One@Raha-Tech.com',
    fullName: 'أحمد علي',
    phone: '+201001112223',
    age: 34,
    gender: 'male',
    governorate: 'cairo',
    provisioningMode: 'temp_password',
  });

  assert.equal(res.ok, true);
  assert.equal(res.status, 201);
  assert.ok(res.user?.temporaryPassword && res.user.temporaryPassword.length >= 14);
  assert.equal(adminClient.authUsers.length, 1);
  assert.equal(adminClient.tables.profiles.length, 1);
  assert.equal(adminClient.tables.patients.length, 1);
  assert.equal(adminClient.tables.doctors.length, 0);

  const uid = res.user.id;
  assert.equal(adminClient.tables.profiles[0].id, uid);
  assert.equal(adminClient.tables.patients[0].id, uid);
  assert.equal(adminClient.tables.profiles[0].email, 'patient.one@raha-tech.com');
});

test('creates doctor account as unverified by default via invite flow with linked UUID', async () => {
  const adminClient = createMockAdminClient();
  const res = await createManagedUserAsAdmin(adminClient, {
    role: 'doctor',
    email: 'dr.mona@raha-tech.com',
    nameAr: 'د. منى حسن',
    nameEn: 'Dr. Mona Hassan',
    phone: '+201099887766',
    age: 39,
    gender: 'female',
    governorate: 'alexandria',
    primarySpecialty: 'neurological',
    classification: 'specialized',
    provisioningMode: 'invite',
  });

  assert.equal(res.ok, true);
  assert.equal(res.status, 201);
  assert.equal(res.user?.isVerifiedAdmin, false);
  assert.equal(adminClient.tables.profiles.length, 1);
  assert.equal(adminClient.tables.doctors.length, 1);
  assert.equal(adminClient.tables.doctors[0].id, res.user.id);
  assert.equal(adminClient.tables.doctors[0].is_verified_admin, false);
  assert.equal(adminClient.tables.doctors[0].rating, 0);
  assert.equal(adminClient.tables.doctors[0].reviews_count, 0);
});

test('rejects duplicate emails with 409 without creating duplicate Auth users or profiles', async () => {
  const adminClient = createMockAdminClient({
    profiles: [
      {
        id: 'existing-id-1',
        role: 'doctor',
        email: 'dr.unique@raha-tech.com',
        full_name: 'Existing Doctor',
      },
    ],
  });

  const res = await createManagedUserAsAdmin(adminClient, {
    role: 'doctor',
    email: 'DR.UNIQUE@raha-tech.com',
    nameAr: 'د. مكرر',
    nameEn: 'Dr. Duplicate',
    phone: '+201000000001',
    provisioningMode: 'temp_password',
  });

  assert.equal(res.ok, false);
  assert.equal(res.status, 409);
  assert.equal(adminClient.authUsers.length, 0);
  assert.equal(adminClient.tables.doctors.length, 0);
});

test('rolls back Auth user and profile if doctor insert fails (zero orphaned records)', async () => {
  const adminClient = createMockAdminClient({ failTable: 'doctors' });

  const res = await createManagedUserAsAdmin(adminClient, {
    role: 'doctor',
    email: 'rollback.test@raha-tech.com',
    nameAr: 'د. اختبار',
    nameEn: 'Dr. Rollback',
    phone: '+201055555555',
    provisioningMode: 'temp_password',
  });

  assert.equal(res.ok, false);
  assert.equal(adminClient.deletedAuthIds.length, 1);
  assert.equal(adminClient.authUsers.length, 0);
  assert.equal(adminClient.tables.profiles.length, 0);
  assert.equal(adminClient.tables.doctors.length, 0);
});

test('bootstrapFirstAdmin succeeds once and refuses to bootstrap a second admin', async () => {
  const adminClient = createMockAdminClient();

  const first = await bootstrapFirstAdmin(adminClient, {
    email: 'admin@raha-tech.com',
    fullName: 'Primary Admin',
  });
  assert.equal(first.ok, true);
  assert.equal(adminClient.tables.profiles.length, 1);
  assert.equal(adminClient.tables.profiles[0].role, 'admin');

  const second = await bootstrapFirstAdmin(adminClient, {
    email: 'second.admin@raha-tech.com',
    fullName: 'Second Admin',
  });
  assert.equal(second.ok, false);
  assert.match(second.error, /already exists/i);
  assert.equal(adminClient.tables.profiles.length, 1);
});

test('parseEnvContent strips UTF-8 BOM, quotes, and comments cleanly', () => {
  const parsed = parseEnvContent(
    '\uFEFF# comment\r\nNEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co"\r\nSUPABASE_SERVICE_ROLE_KEY=\'test_key_value\'\r\n'
  );
  assert.equal(parsed.NEXT_PUBLIC_SUPABASE_URL, 'https://example.supabase.co');
  assert.equal(parsed.SUPABASE_SERVICE_ROLE_KEY, 'test_key_value');
});
