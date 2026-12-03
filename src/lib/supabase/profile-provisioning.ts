import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { AppUserRole } from './auth-rules';

export type SelfServiceRole = 'patient' | 'doctor';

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

export function parseSelfServiceRole(value: unknown): SelfServiceRole | null {
  return value === 'patient' || value === 'doctor' ? value : null;
}

export function parseAppUserRole(value: unknown): AppUserRole | null {
  return value === 'patient' || value === 'doctor' || value === 'admin'
    ? value
    : null;
}

export type RoleResolutionResult =
  | { ok: true; role: AppUserRole; isExisting: boolean }
  | { ok: false; status: 400 | 403; error: string };

/**
 * Pure server-side role resolution policy for profile provisioning:
 * 1. If a `public.profiles` row already exists, its role is authoritative and immutable.
 *    Any mismatched `requestedRole` is rejected with 403 (never allows role switching).
 * 2. If no `public.profiles` row exists yet, preserve `user_metadata.role` (set at sign-up)
 *    even if a different role tab was selected on the login form.
 * 3. Only when neither `public.profiles` nor `user_metadata.role` exists (e.g., a pre-existing
 *    Supabase Auth user created outside the registration form), allow `requestedRole`
 *    ('patient' or 'doctor') for initial one-time provisioning.
 */
export function resolveProvisioningRole(params: {
  existingProfileRole?: unknown;
  metadataRole?: unknown;
  requestedRole?: unknown;
}): RoleResolutionResult {
  const existing = parseAppUserRole(params.existingProfileRole);
  const requested = parseSelfServiceRole(params.requestedRole);
  const metadata = parseSelfServiceRole(params.metadataRole);

  if (existing) {
    if (params.requestedRole !== undefined && params.requestedRole !== null) {
      if (!requested || requested !== existing) {
        return {
          ok: false,
          status: 403,
          error: 'Role mismatch for existing profile. Users cannot change roles.',
        };
      }
    }
    return { ok: true, role: existing, isExisting: true };
  }

  if (metadata) {
    return { ok: true, role: metadata, isExisting: false };
  }

  if (requested) {
    return { ok: true, role: requested, isExisting: false };
  }

  return {
    ok: false,
    status: 400,
    error: 'Invalid role. Must be patient or doctor.',
  };
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item).trim()).filter(Boolean);
}

function readObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export interface ProvisionedProfile {
  id: string;
  role: AppUserRole;
  fullName: string;
  email: string;
  phone: string | null;
}

export type ProvisionProfileResult =
  | { ok: true; profile: ProvisionedProfile }
  | { ok: false; status: number; error: string };

/**
 * Idempotently provisions `public.profiles` and the matching role table
 * (`public.patients` or `public.doctors`) using ONLY the authenticated user's
 * RLS-scoped Supabase client. Never uses service-role credentials.
 */
export async function provisionAuthenticatedUserProfile(
  supabase: SupabaseClient,
  user: User,
  body: Record<string, unknown> = {}
): Promise<ProvisionProfileResult> {
  const meta = readObject(user.user_metadata);

  // 1. Inspect existing profile first (authoritative role)
  const { data: existingProfile, error: selectErr } = await supabase
    .from('profiles')
    .select('id, role, full_name, email, phone')
    .eq('id', user.id)
    .maybeSingle();

  if (selectErr) {
    return { ok: false, status: 500, error: selectErr.message };
  }

  const resolution = resolveProvisioningRole({
    existingProfileRole: existingProfile?.role,
    metadataRole: meta.role,
    requestedRole: body.role,
  });

  if (!resolution.ok) {
    return resolution;
  }

  const resolvedRole = resolution.role;
  const email = (user.email ?? String(body.email ?? existingProfile?.email ?? ''))
    .trim()
    .toLowerCase();
  const fullName = String(
    body.fullName ??
      body.name ??
      body.nameAr ??
      meta.full_name ??
      meta.name ??
      meta.nameAr ??
      meta.name_ar ??
      existingProfile?.full_name ??
      email.split('@')[0] ??
      'Raha User'
  ).trim();
  const rawPhone = String(
    body.phone ?? meta.phone ?? existingProfile?.phone ?? ''
  ).trim();

  // 2. Insert `public.profiles` if missing (handles concurrent insert race via 23505 re-read)
  if (!existingProfile) {
    const { error: profileInsertErr } = await supabase.from('profiles').insert({
      id: user.id,
      role: resolvedRole,
      full_name: fullName,
      email,
      phone: rawPhone || null,
    });

    if (profileInsertErr) {
      if (profileInsertErr.code === '23505') {
        const msg = (profileInsertErr.message ?? '').toLowerCase();
        if (msg.includes('email')) {
          return {
            ok: false,
            status: 409,
            error: 'An account with this email address already exists.',
          };
        }
      } else {
        return { ok: false, status: 400, error: profileInsertErr.message };
      }
    }
  }

  // 3. Ensure role-specific row exists (enforced by RLS `current_user_role()`)
  if (resolvedRole === 'patient') {
    const { data: existingPatient, error: patSelectErr } = await supabase
      .from('patients')
      .select('id')
      .eq('id', user.id)
      .maybeSingle();

    if (patSelectErr) {
      return { ok: false, status: 500, error: patSelectErr.message };
    }

    if (!existingPatient) {
      const ageNum = Number(body.age ?? meta.age ?? 30);
      const genderRaw = body.gender ?? meta.gender;
      const gender = genderRaw === 'female' ? 'female' : 'male';
      const governorate =
        String(body.governorate ?? meta.governorate ?? 'cairo').trim() || 'cairo';
      const medicalConditions = readStringArray(
        body.medicalConditions ?? meta.medicalConditions ?? meta.medical_conditions
      );

      const { error: patInsertErr } = await supabase.from('patients').insert({
        id: user.id,
        name: fullName,
        email,
        phone: rawPhone || '+201000000000',
        age: Number.isFinite(ageNum) && ageNum >= 1 && ageNum <= 120 ? ageNum : 30,
        gender,
        governorate,
        medical_conditions: medicalConditions,
      });

      if (patInsertErr && patInsertErr.code !== '23505') {
        return { ok: false, status: 400, error: patInsertErr.message };
      }
    }
  } else if (resolvedRole === 'doctor') {
    const { data: existingDoctor, error: docSelectErr } = await supabase
      .from('doctors')
      .select('id')
      .eq('id', user.id)
      .maybeSingle();

    if (docSelectErr) {
      return { ok: false, status: 500, error: docSelectErr.message };
    }

    if (!existingDoctor) {
      const ageNum = Number(body.age ?? meta.age ?? 35);
      const genderRaw = body.gender ?? meta.gender;
      const gender = genderRaw === 'female' ? 'female' : 'male';
      const cleanPhone = rawPhone || '+201000000000';
      const whatsapp =
        String(body.whatsapp ?? meta.whatsapp ?? '').trim() ||
        cleanPhone.replace(/[^0-9]/g, '') ||
        '201000000000';

      const classificationRaw = String(
        body.classification ?? meta.classification ?? 'general'
      );
      const classification = VALID_CLASSIFICATIONS.has(classificationRaw)
        ? classificationRaw
        : 'general';

      const primarySpecialtyRaw = String(
        body.primarySpecialty ?? meta.primarySpecialty ?? meta.primary_specialty ?? 'orthopedic'
      );
      const primarySpecialty = VALID_SPECIALTIES.has(primarySpecialtyRaw)
        ? primarySpecialtyRaw
        : 'orthopedic';

      const additionalSpecialties = readStringArray(
        body.additionalSpecialties ??
          meta.additionalSpecialties ??
          meta.additional_specialties
      ).filter((s) => VALID_SPECIALTIES.has(s));

      const yearsRaw = Number(
        body.yearsOfExperience ?? meta.yearsOfExperience ?? meta.years_of_experience ?? 1
      );

      const { error: docInsertErr } = await supabase.from('doctors').insert({
        id: user.id,
        name_ar: String(body.nameAr ?? meta.nameAr ?? meta.name_ar ?? fullName).trim(),
        name_en: String(body.nameEn ?? meta.nameEn ?? meta.name_en ?? fullName).trim(),
        email,
        phone: cleanPhone,
        whatsapp,
        age: Number.isFinite(ageNum) && ageNum >= 21 && ageNum <= 100 ? ageNum : 35,
        gender,
        governorate:
          String(body.governorate ?? meta.governorate ?? 'cairo').trim() || 'cairo',
        clinic_address: readObject(
          body.clinicAddress ?? meta.clinicAddress ?? meta.clinic_address
        ),
        online_available: Boolean(
          body.onlineAvailable ?? meta.onlineAvailable ?? meta.online_available ?? true
        ),
        classification,
        primary_specialty: primarySpecialty,
        additional_specialties: additionalSpecialties,
        profile_photo:
          (body.profilePhoto ?? meta.profilePhoto ?? meta.profile_photo ?? null) as
            | string
            | null,
        pricing: readObject(body.pricing ?? meta.pricing),
        rating: 0.0,
        reviews_count: 0,
        years_of_experience:
          Number.isFinite(yearsRaw) && yearsRaw >= 0 ? Math.floor(yearsRaw) : 1,
        about_ar: String(body.aboutAr ?? meta.aboutAr ?? meta.about_ar ?? ''),
        about_en: String(body.aboutEn ?? meta.aboutEn ?? meta.about_en ?? ''),
        supported_conditions_ar: readStringArray(
          body.supportedConditionsAr ??
            meta.supportedConditionsAr ??
            meta.supported_conditions_ar
        ),
        supported_conditions_en: readStringArray(
          body.supportedConditionsEn ??
            meta.supportedConditionsEn ??
            meta.supported_conditions_en
        ),
        is_verified_admin: false,
      });

      if (docInsertErr && docInsertErr.code !== '23505') {
        return { ok: false, status: 400, error: docInsertErr.message };
      }
    }
  }

  return {
    ok: true,
    profile: {
      id: user.id,
      role: resolvedRole,
      fullName,
      email,
      phone: rawPhone || null,
    },
  };
}
