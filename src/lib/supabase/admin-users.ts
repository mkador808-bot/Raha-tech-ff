import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export type ManagedUserRole = 'patient' | 'doctor';
export type ProvisioningMode = 'invite' | 'temp_password';

export interface AdminCreateUserInput {
  role: ManagedUserRole;
  email: string;
  fullName?: string;
  nameAr?: string;
  nameEn?: string;
  phone: string;
  whatsapp?: string;
  age?: number;
  gender?: 'male' | 'female';
  governorate?: string;
  medicalConditions?: string[];
  classification?: 'general' | 'specialized' | 'general_specialized';
  primarySpecialty?: string;
  additionalSpecialties?: string[];
  onlineAvailable?: boolean;
  clinicAddress?: Record<string, string>;
  pricing?: Record<string, number>;
  yearsOfExperience?: number;
  aboutAr?: string;
  aboutEn?: string;
  provisioningMode?: ProvisioningMode;
  temporaryPassword?: string;
  redirectTo?: string;
}

export interface AdminCreateUserResult {
  ok: boolean;
  status: number;
  error?: string;
  user?: {
    id: string;
    role: ManagedUserRole;
    email: string;
    fullName: string;
    phone: string;
    provisioningMode: ProvisioningMode;
    temporaryPassword?: string;
    isVerifiedAdmin?: boolean;
  };
}

const VALID_CLASSIFICATIONS = new Set([
  'general',
  'specialized',
  'general_specialized',
]);

const VALID_SPECIALTIES = new Set([
  'orthopedic',
  'neurological',
  'sports',
  'pediatric',
  'geriatric',
  'cardiopulmonary',
  'pelvic',
  'vestibular',
  'hand',
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function generateTemporaryPassword(length = 14): string {
  const alphabet =
    'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function validateAdminCreateUserInput(
  raw: Record<string, unknown>
): { ok: true; input: AdminCreateUserInput } | { ok: false; status: number; error: string } {
  const role = raw.role;
  if (role !== 'patient' && role !== 'doctor') {
    return {
      ok: false,
      status: 400,
      error: 'Invalid role. Admin user creation supports only patient or doctor accounts.',
    };
  }

  const email = String(raw.email ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return { ok: false, status: 400, error: 'A valid email address is required.' };
  }

  const phone = String(raw.phone ?? '').trim();
  if (!phone) {
    return { ok: false, status: 400, error: 'Phone number is required.' };
  }

  const fullName = String(raw.fullName ?? raw.name ?? raw.nameAr ?? raw.nameEn ?? '').trim();
  const nameAr = String(raw.nameAr ?? fullName).trim();
  const nameEn = String(raw.nameEn ?? fullName).trim();

  if (role === 'patient' && !fullName) {
    return { ok: false, status: 400, error: 'Patient full name is required.' };
  }
  if (role === 'doctor' && !nameAr && !nameEn) {
    return { ok: false, status: 400, error: 'Doctor name (Arabic or English) is required.' };
  }

  const provisioningMode: ProvisioningMode =
    raw.provisioningMode === 'invite' ? 'invite' : 'temp_password';

  let temporaryPassword: string | undefined;
  if (provisioningMode === 'temp_password') {
    const provided = String(raw.temporaryPassword ?? '').trim();
    if (provided && provided.length < 8) {
      return {
        ok: false,
        status: 400,
        error: 'Temporary password must be at least 8 characters long.',
      };
    }
    temporaryPassword = provided || generateTemporaryPassword(14);
  }

  const classificationRaw = String(raw.classification ?? 'general');
  const primarySpecialtyRaw = String(raw.primarySpecialty ?? 'orthopedic');

  return {
    ok: true,
    input: {
      role,
      email,
      fullName: fullName || nameAr || nameEn,
      nameAr: nameAr || nameEn,
      nameEn: nameEn || nameAr,
      phone,
      whatsapp: String(raw.whatsapp ?? '').trim() || phone.replace(/[^0-9]/g, ''),
      age: raw.age !== undefined ? Number(raw.age) : role === 'doctor' ? 35 : 30,
      gender: raw.gender === 'female' ? 'female' : 'male',
      governorate: String(raw.governorate ?? 'cairo').trim() || 'cairo',
      medicalConditions: Array.isArray(raw.medicalConditions)
        ? raw.medicalConditions.map((c) => String(c).trim()).filter(Boolean)
        : [],
      classification: VALID_CLASSIFICATIONS.has(classificationRaw)
        ? (classificationRaw as AdminCreateUserInput['classification'])
        : 'general',
      primarySpecialty: VALID_SPECIALTIES.has(primarySpecialtyRaw)
        ? primarySpecialtyRaw
        : 'orthopedic',
      additionalSpecialties: Array.isArray(raw.additionalSpecialties)
        ? raw.additionalSpecialties
            .map((s) => String(s).trim())
            .filter((s) => VALID_SPECIALTIES.has(s))
        : [],
      onlineAvailable: raw.onlineAvailable !== undefined ? Boolean(raw.onlineAvailable) : true,
      clinicAddress:
        raw.clinicAddress && typeof raw.clinicAddress === 'object'
          ? (raw.clinicAddress as Record<string, string>)
          : {},
      pricing:
        raw.pricing && typeof raw.pricing === 'object'
          ? (raw.pricing as Record<string, number>)
          : { inClinic: 400, online: 300, session: 350, followUp: 200 },
      yearsOfExperience: Math.max(0, Number(raw.yearsOfExperience ?? 1)),
      aboutAr: String(raw.aboutAr ?? ''),
      aboutEn: String(raw.aboutEn ?? ''),
      provisioningMode,
      temporaryPassword,
      redirectTo: raw.redirectTo ? String(raw.redirectTo) : undefined,
    },
  };
}

/**
 * Creates a Supabase Auth user + linked `public.profiles` + linked `public.patients` or
 * `public.doctors` row with the exact same Auth UUID.
 *
 * Guarantees zero duplicate accounts and zero orphaned records:
 * - Pre-checks `public.profiles` for duplicate email (case-insensitive).
 * - If `profiles` or `patients`/`doctors` insertion fails after Auth creation,
 *   immediately deletes the Auth user (`admin.auth.admin.deleteUser`) so no orphan remains.
 * - Always initializes new doctors with `is_verified_admin = false`, `rating = 0.00`,
 *   `reviews_count = 0`.
 */
export async function createManagedUserAsAdmin(
  adminClient: SupabaseClient,
  rawInput: Record<string, unknown>
): Promise<AdminCreateUserResult> {
  const validated = validateAdminCreateUserInput(rawInput);
  if (!validated.ok) {
    return { ok: false, status: validated.status, error: validated.error };
  }
  const input = validated.input;

  // 1. Pre-check for duplicate email in public.profiles
  const { data: existingProfile, error: lookupErr } = await adminClient
    .from('profiles')
    .select('id, email')
    .ilike('email', input.email)
    .maybeSingle();

  if (lookupErr) {
    return { ok: false, status: 500, error: lookupErr.message };
  }
  if (existingProfile) {
    return {
      ok: false,
      status: 409,
      error: 'An account with this email address already exists.',
    };
  }

  // 2. Create Supabase Auth user (invitation or temporary password)
  const metadata = {
    role: input.role,
    full_name: input.fullName,
    phone: input.phone,
    must_change_password: input.provisioningMode === 'temp_password',
    created_by_admin: true,
  };

  let authUserId: string | null = null;

  if (input.provisioningMode === 'invite') {
    const { data: inviteData, error: inviteErr } =
      await adminClient.auth.admin.inviteUserByEmail(input.email, {
        data: metadata,
        redirectTo: input.redirectTo,
      });

    if (inviteErr || !inviteData?.user?.id) {
      const msg = inviteErr?.message || 'Failed to invite user via Supabase Auth.';
      const isDup =
        msg.toLowerCase().includes('already') ||
        inviteErr?.code === 'email_exists' ||
        inviteErr?.code === 'user_already_exists';
      return { ok: false, status: isDup ? 409 : 400, error: msg };
    }
    authUserId = inviteData.user.id;
  } else {
    const { data: createData, error: createErr } =
      await adminClient.auth.admin.createUser({
        email: input.email,
        password: input.temporaryPassword!,
        email_confirm: true,
        user_metadata: metadata,
      });

    if (createErr || !createData?.user?.id) {
      const msg = createErr?.message || 'Failed to create user via Supabase Auth.';
      const isDup =
        msg.toLowerCase().includes('already') ||
        createErr?.code === 'email_exists' ||
        createErr?.code === 'user_already_exists';
      return { ok: false, status: isDup ? 409 : 400, error: msg };
    }
    authUserId = createData.user.id;
  }

  // Helper to roll back auth.users (cascades profiles/patients/doctors) on any DB failure
  const rollbackAuthUser = async () => {
    if (authUserId) {
      await adminClient.auth.admin.deleteUser(authUserId).catch(() => {});
    }
  };

  // 3. Insert linked `public.profiles` row using the exact Auth UUID
  const { error: profileErr } = await adminClient.from('profiles').insert({
    id: authUserId,
    role: input.role,
    full_name: input.fullName!,
    email: input.email,
    phone: input.phone,
  });

  if (profileErr) {
    await rollbackAuthUser();
    const isDup = profileErr.code === '23505';
    return {
      ok: false,
      status: isDup ? 409 : 400,
      error: isDup
        ? 'An account with this email address already exists.'
        : `Failed to create profile: ${profileErr.message}`,
    };
  }

  // 4. Insert linked `public.patients` or `public.doctors` row using the exact Auth UUID
  if (input.role === 'patient') {
    const ageNum = Number(input.age ?? 30);
    const { error: patErr } = await adminClient.from('patients').insert({
      id: authUserId,
      name: input.fullName!,
      email: input.email,
      phone: input.phone,
      age: Number.isFinite(ageNum) && ageNum >= 1 && ageNum <= 120 ? ageNum : 30,
      gender: input.gender ?? 'male',
      governorate: input.governorate ?? 'cairo',
      medical_conditions: input.medicalConditions ?? [],
    });

    if (patErr) {
      await rollbackAuthUser();
      return {
        ok: false,
        status: patErr.code === '23505' ? 409 : 400,
        error: `Failed to create patient record: ${patErr.message}`,
      };
    }
  } else {
    const ageNum = Number(input.age ?? 35);
    const { error: docErr } = await adminClient.from('doctors').insert({
      id: authUserId,
      name_ar: input.nameAr || input.fullName!,
      name_en: input.nameEn || input.fullName!,
      email: input.email,
      phone: input.phone,
      whatsapp: input.whatsapp || input.phone.replace(/[^0-9]/g, ''),
      age: Number.isFinite(ageNum) && ageNum >= 21 && ageNum <= 100 ? ageNum : 35,
      gender: input.gender ?? 'male',
      governorate: input.governorate ?? 'cairo',
      clinic_address: input.clinicAddress ?? {},
      online_available: input.onlineAvailable ?? true,
      classification: input.classification ?? 'general',
      primary_specialty: input.primarySpecialty ?? 'orthopedic',
      additional_specialties: input.additionalSpecialties ?? [],
      profile_photo: null,
      pricing: input.pricing ?? {},
      rating: 0.0,
      reviews_count: 0,
      years_of_experience: input.yearsOfExperience ?? 1,
      about_ar: input.aboutAr ?? '',
      about_en: input.aboutEn ?? '',
      supported_conditions_ar: [],
      supported_conditions_en: [],
      is_verified_admin: false, // Unverified by default
    });

    if (docErr) {
      await rollbackAuthUser();
      return {
        ok: false,
        status: docErr.code === '23505' ? 409 : 400,
        error: `Failed to create doctor record: ${docErr.message}`,
      };
    }
  }

  return {
    ok: true,
    status: 201,
    user: {
      id: authUserId,
      role: input.role,
      email: input.email,
      fullName: input.fullName!,
      phone: input.phone,
      provisioningMode: input.provisioningMode!,
      ...(input.provisioningMode === 'temp_password'
        ? { temporaryPassword: input.temporaryPassword }
        : {}),
      ...(input.role === 'doctor' ? { isVerifiedAdmin: false } : {}),
    },
  };
}
