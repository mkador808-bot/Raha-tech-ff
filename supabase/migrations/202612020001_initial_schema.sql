-- =============================================================================
-- Raha Tech — Migration 001: Initial Clinical & Rehabilitation Schema
-- Aligns existing Next.js models (src/lib/types.ts) with Raha AI Engine schemas.
-- Safe to run on a fresh Supabase PostgreSQL 15+ database.
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------
do $$ begin
  create type public.user_role as enum ('patient', 'doctor', 'admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.gender_type as enum ('male', 'female');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.specialty_id as enum (
    'orthopedic',
    'neurological',
    'sports',
    'pediatric',
    'geriatric',
    'cardiopulmonary',
    'pelvic',
    'vestibular',
    'hand'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.doctor_classification as enum (
    'general',
    'specialized',
    'general_specialized'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.appointment_type as enum ('online', 'physical');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.booking_status as enum ('pending', 'approved', 'rejected', 'completed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.medical_document_type as enum ('xray', 'mri', 'lab', 'prescription', 'report');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.review_status as enum (
    'draft_pending_clinician_review',
    'preliminary_pending_admin_review',
    'approved',
    'rejected'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.quality_grade as enum ('good', 'fair', 'poor', 'unreliable');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.difficulty_level as enum ('easy', 'moderate', 'hard');
exception when duplicate_object then null; end $$;

-- -----------------------------------------------------------------------------
-- Shared updated_at trigger
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. Profiles (1:1 with Supabase auth.users)
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.user_role not null,
  full_name text not null,
  email text not null unique,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Patients
-- -----------------------------------------------------------------------------
create table if not exists public.patients (
  id uuid primary key references public.profiles(id) on delete cascade,
  name text not null,
  email text not null unique,
  phone text not null,
  age integer check (age > 0 and age <= 120),
  gender public.gender_type,
  governorate text not null,
  medical_conditions text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_patients_updated_at
  before update on public.patients
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Doctors (Physiotherapists)
-- -----------------------------------------------------------------------------
create table if not exists public.doctors (
  id uuid primary key references public.profiles(id) on delete cascade,
  name_ar text not null,
  name_en text not null,
  email text not null unique,
  phone text not null,
  whatsapp text not null,
  age integer check (age >= 21 and age <= 100),
  gender public.gender_type,
  governorate text not null,
  clinic_address jsonb not null default '{}'::jsonb,
  online_available boolean not null default true,
  classification public.doctor_classification not null default 'general',
  primary_specialty public.specialty_id not null,
  additional_specialties public.specialty_id[] not null default '{}',
  profile_photo text,
  pricing jsonb not null default '{}'::jsonb,
  rating numeric(3, 2) not null default 0.00 check (rating >= 0 and rating <= 5),
  reviews_count integer not null default 0 check (reviews_count >= 0),
  years_of_experience integer not null default 0 check (years_of_experience >= 0),
  about_ar text not null default '',
  about_en text not null default '',
  supported_conditions_ar text[] not null default '{}',
  supported_conditions_en text[] not null default '{}',
  is_verified_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_doctors_updated_at
  before update on public.doctors
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Doctor Credential Verification Documents (Preliminary AI + Mandatory Admin)
-- -----------------------------------------------------------------------------
create table if not exists public.doctor_verification_documents (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.doctors(id) on delete cascade,
  document_type text not null check (
    document_type in ('practice_license', 'qualification_certificate', 'graduation_certificate')
  ),
  storage_path text not null,
  document_name text not null,
  ai_verification_confidence numeric(5, 2) check (
    ai_verification_confidence >= 0 and ai_verification_confidence <= 100
  ),
  stamp_or_signature_region_detected boolean not null default false,
  extracted_info jsonb not null default '{}'::jsonb,
  suspicious_indicators text[] not null default '{}',
  manual_review_required boolean not null default true,
  review_status public.review_status not null default 'preliminary_pending_admin_review',
  verified_by_admin_id uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 5. Bookings (Clinic & Online Appointments)
-- -----------------------------------------------------------------------------
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  booking_number text not null unique,
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id uuid not null references public.doctors(id) on delete restrict,
  appointment_type public.appointment_type not null,
  appointment_date date not null,
  time_slot text not null,
  price numeric(10, 2) not null check (price >= 0),
  status public.booking_status not null default 'pending',
  complaint_summary text not null default '',
  specialty_id public.specialty_id not null,
  meeting_link text,
  doctor_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_bookings_updated_at
  before update on public.bookings
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. Exercise Prescriptions (Clinician-Defined Plans & ROM Targets)
-- -----------------------------------------------------------------------------
create table if not exists public.exercise_prescriptions (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id uuid not null references public.doctors(id) on delete restrict,
  canonical_exercise_id text,
  title_ar text not null,
  title_en text not null,
  target_area text not null,
  target_joint text not null,
  repetitions integer not null check (repetitions > 0),
  sets integer not null check (sets > 0),
  frequency text not null,
  instruction_steps_ar text[] not null default '{}',
  instruction_steps_en text[] not null default '{}',
  image_urls text[] not null default '{}',
  target_rom_angle numeric(5, 2) check (target_rom_angle >= 0 and target_rom_angle <= 180),
  caution_notes_ar text not null default '',
  caution_notes_en text not null default '',
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 7. Rehabilitation Sessions (Aligned with Raha AI Engine SessionRecord)
-- -----------------------------------------------------------------------------
create table if not exists public.rehabilitation_sessions (
  id uuid primary key default gen_random_uuid(),
  external_session_id text unique,
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id uuid references public.doctors(id) on delete set null,
  booking_id uuid references public.bookings(id) on delete set null,
  prescription_id uuid references public.exercise_prescriptions(id) on delete set null,
  exercise_id text not null,
  exercise_name text not null,
  config_version text not null default '1.0.0',
  camera_view text not null default 'unknown',
  session_timestamp timestamptz not null default now(),
  duration_sec numeric(10, 2) not null default 0 check (duration_sec >= 0),

  -- Strictly separated provenance categories
  measured_and_estimated_cv jsonb not null default '{}'::jsonb,
  patient_reported jsonb not null default '{}'::jsonb,
  ai_generated_summary text not null default '',

  -- Indexed summary metrics (2D CV estimates)
  total_repetitions integer not null default 0 check (total_repetitions >= 0),
  valid_repetitions integer not null default 0 check (valid_repetitions >= 0),
  invalid_repetitions integer not null default 0 check (invalid_repetitions >= 0),
  average_rom numeric(5, 2) check (average_rom >= 0 and average_rom <= 180),
  movement_consistency public.quality_grade not null default 'unreliable',
  tracking_quality public.quality_grade not null default 'unreliable',
  warnings jsonb not null default '[]'::jsonb,
  review_status public.review_status not null default 'draft_pending_clinician_review',
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 8. ROM Progress Points (Charts & Longitudinal Tracking)
-- -----------------------------------------------------------------------------
create table if not exists public.rom_progress_points (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  session_id uuid references public.rehabilitation_sessions(id) on delete set null,
  session_date date not null default current_date,
  session_number integer not null check (session_number > 0),
  measured_angle numeric(5, 2) not null check (measured_angle >= 0 and measured_angle <= 180),
  target_angle numeric(5, 2) check (target_angle >= 0 and target_angle <= 180),
  joint_name text not null,
  provenance text not null default 'estimated_2d_cv',
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 9. Post-Session Patient Follow-Up Feedback
-- -----------------------------------------------------------------------------
create table if not exists public.post_session_feedback (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  session_id uuid references public.rehabilitation_sessions(id) on delete set null,
  session_date date not null default current_date,
  experienced_pain boolean not null default false,
  pain_location text,
  pain_level integer check (pain_level >= 0 and pain_level <= 10),
  difficulty_level public.difficulty_level,
  difficulty_score integer check (difficulty_score >= 1 and difficulty_score <= 10),
  fatigue_score integer check (fatigue_score >= 0 and fatigue_score <= 10),
  patient_comments text,
  doctor_reviewed boolean not null default false,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 10. Medical Reports (Uploaded Documents + Unapproved OCR Drafts)
-- -----------------------------------------------------------------------------
create table if not exists public.medical_reports (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id uuid not null references public.doctors(id) on delete restrict,
  document_type public.medical_document_type not null,
  storage_path text not null,
  file_name text not null,
  ocr_extracted_fields jsonb not null default '{}'::jsonb,
  ai_preliminary_analysis text not null default '',
  doctor_comments text,
  is_doctor_approved boolean not null default false,
  review_status public.review_status not null default 'draft_pending_clinician_review',
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 11. Clinical Draft Reports (Generated by ReportService)
-- -----------------------------------------------------------------------------
create table if not exists public.clinical_reports (
  id uuid primary key default gen_random_uuid(),
  external_report_id text unique,
  report_type text not null,
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id uuid references public.doctors(id) on delete set null,
  session_ids uuid[] not null default '{}',
  data_sources text[] not null default '{}',
  measurements jsonb not null default '{}'::jsonb,
  patient_reported_information jsonb not null default '{}'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  missing_information text[] not null default '{}',
  ai_generated_interpretation text not null default '',
  review_status public.review_status not null default 'draft_pending_clinician_review',
  approved_by_doctor_id uuid references public.doctors(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Indexes
-- -----------------------------------------------------------------------------
create index if not exists idx_doctors_specialty_gov
  on public.doctors (primary_specialty, governorate)
  where is_verified_admin = true;

create index if not exists idx_bookings_patient_status
  on public.bookings (patient_id, status, appointment_date desc);

create index if not exists idx_bookings_doctor_status
  on public.bookings (doctor_id, status, appointment_date desc);

create index if not exists idx_prescriptions_booking
  on public.exercise_prescriptions (booking_id);

create index if not exists idx_prescriptions_patient
  on public.exercise_prescriptions (patient_id);

create index if not exists idx_rehab_sessions_patient_exercise_time
  on public.rehabilitation_sessions (patient_id, exercise_id, session_timestamp desc);

create index if not exists idx_rehab_sessions_booking
  on public.rehabilitation_sessions (booking_id);

create index if not exists idx_rom_progress_booking_session
  on public.rom_progress_points (booking_id, session_number);

create index if not exists idx_rom_progress_patient
  on public.rom_progress_points (patient_id, session_date desc);

create index if not exists idx_feedback_booking
  on public.post_session_feedback (booking_id, created_at desc);

create index if not exists idx_feedback_patient
  on public.post_session_feedback (patient_id, created_at desc);

create index if not exists idx_medical_reports_booking
  on public.medical_reports (booking_id, created_at desc);

create index if not exists idx_medical_reports_patient
  on public.medical_reports (patient_id, is_doctor_approved);

create index if not exists idx_clinical_reports_patient
  on public.clinical_reports (patient_id, created_at desc);
