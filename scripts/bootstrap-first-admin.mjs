import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import { generateTemporaryPassword } from '../src/lib/supabase/admin-users.ts';

/**
 * Secure one-time First-Admin Bootstrap helper.
 *
 * Security rules:
 * - CLI / server-only (never exposed as an HTTP route).
 * - Aborts immediately if ANY `role = 'admin'` already exists in `public.profiles`.
 * - Preserves RLS, role immutability policies, and all database triggers.
 * - Rolls back Auth user creation if `public.profiles` insert fails (zero orphans).
 */
export async function bootstrapFirstAdmin(
  adminClient,
  { email, fullName = 'Raha Tech Administrator', password, phone = null }
) {
  const normalizedEmail = String(email ?? '').trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    return { ok: false, error: 'A valid ADMIN_EMAIL is required.' };
  }

  // 1. Refuse if any admin already exists
  const { data: existingAdmins, error: checkErr } = await adminClient
    .from('profiles')
    .select('id, email')
    .eq('role', 'admin')
    .limit(1);

  if (checkErr) {
    return { ok: false, error: checkErr.message };
  }
  if (Array.isArray(existingAdmins) && existingAdmins.length > 0) {
    return {
      ok: false,
      error: 'An admin account already exists. First-admin bootstrap is disabled.',
    };
  }

  // 2. Check if this email already has a profile (do not silently overwrite patient/doctor)
  const { data: existingProfile } = await adminClient
    .from('profiles')
    .select('id, role')
    .ilike('email', normalizedEmail)
    .maybeSingle();

  if (existingProfile) {
    return {
      ok: false,
      error: `Email ${normalizedEmail} already belongs to an existing ${existingProfile.role} profile. Use a dedicated admin email.`,
    };
  }

  const finalPassword =
    password && String(password).trim().length >= 10
      ? String(password).trim()
      : generateTemporaryPassword(16);

  const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
    email: normalizedEmail,
    password: finalPassword,
    email_confirm: true,
    user_metadata: {
      role: 'admin',
      full_name: fullName,
      must_change_password: true,
    },
  });

  if (createErr || !created?.user?.id) {
    return {
      ok: false,
      error: createErr?.message || 'Failed to create first admin in Supabase Auth.',
    };
  }

  const uid = created.user.id;
  const { error: profErr } = await adminClient.from('profiles').insert({
    id: uid,
    role: 'admin',
    full_name: fullName,
    email: normalizedEmail,
    phone,
  });

  if (profErr) {
    await adminClient.auth.admin.deleteUser(uid).catch(() => {});
    return { ok: false, error: `Failed to insert admin profile: ${profErr.message}` };
  }

  return {
    ok: true,
    admin: {
      id: uid,
      email: normalizedEmail,
      fullName,
      role: 'admin',
      temporaryPassword: password ? undefined : finalPassword,
    },
  };
}

export function parseEnvContent(content) {
  const parsed = {};
  const cleaned = content.replace(/^\uFEFF/, '');
  for (const rawLine of cleaned.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) {
      parsed[key] = val;
    }
  }
  return parsed;
}

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const parsed = parseEnvContent(fs.readFileSync(envPath, 'utf-8'));
  for (const [key, val] of Object.entries(parsed)) {
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

async function runCli() {
  loadEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const email = process.env.ADMIN_EMAIL?.trim() || process.argv[2];
  const fullName = process.env.ADMIN_FULL_NAME?.trim() || 'Raha Tech Administrator';
  const password = process.env.ADMIN_PASSWORD?.trim();

  if (!url || !serviceKey) {
    console.error(
      'Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment / .env.local.'
    );
    process.exitCode = 1;
    return;
  }
  if (anonKey && serviceKey === anonKey) {
    console.error(
      'Configuration error: SUPABASE_SERVICE_ROLE_KEY must not be the public anon key.'
    );
    process.exitCode = 1;
    return;
  }
  if (!email) {
    console.error('Usage: $env:ADMIN_EMAIL="admin@yourdomain.com"; node scripts/bootstrap-first-admin.mjs');
    process.exitCode = 1;
    return;
  }

  const client = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const res = await bootstrapFirstAdmin(client, { email, fullName, password });
  if (!res.ok) {
    console.error('Bootstrap aborted:', res.error);
    process.exitCode = 1;
    return;
  }
  console.log('First admin created successfully:', {
    id: res.admin.id,
    email: res.admin.email,
    role: res.admin.role,
    generatedTemporaryPassword: res.admin.temporaryPassword ? '[PRINTED BELOW]' : '[PROVIDED]',
  });
  if (res.admin.temporaryPassword) {
    console.log(
      'Temporary Password (save securely and change on first login):',
      res.admin.temporaryPassword
    );
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (isDirectRun) {
  await runCli();
}
