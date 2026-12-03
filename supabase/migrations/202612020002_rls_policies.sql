-- =============================================================================
-- Raha Tech — Migration 002: Row Level Security (RLS) Policies
-- Enforces least-privilege access between Patients, Treating Physiotherapists,
-- and Administrators across all clinical and rehabilitation tables.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helper Functions (SECURITY DEFINER with fixed search_path)
-- -----------------------------------------------------------------------------
create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.doctor_has_patient_access(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.bookings b
    where b.patient_id = p_patient_id
      and b.doctor_id = auth.uid()
      and b.status in ('approved', 'completed')
  );
$$;

-- -----------------------------------------------------------------------------
-- Enable RLS on every table
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.patients enable row level security;
alter table public.doctors enable row level security;
alter table public.doctor_verification_documents enable row level security;
alter table public.bookings enable row level security;
alter table public.exercise_prescriptions enable row level security;
alter table public.rehabilitation_sessions enable row level security;
alter table public.rom_progress_points enable row level security;
alter table public.post_session_feedback enable row level security;
alter table public.medical_reports enable row level security;
alter table public.clinical_reports enable row level security;

-- -----------------------------------------------------------------------------
-- 1. Profiles
-- -----------------------------------------------------------------------------
create policy "profiles_select_own"
  on public.profiles for select
  using (id = auth.uid() or public.current_user_role() = 'admin');

create policy "profiles_insert_own"
  on public.profiles for insert
  with check (id = auth.uid() and role in ('patient', 'doctor'));

create policy "profiles_update_own"
  on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid() and role = (select role from public.profiles where id = auth.uid()));

-- -----------------------------------------------------------------------------
-- 2. Patients
-- -----------------------------------------------------------------------------
create policy "patients_select_own_or_treating_doctor"
  on public.patients for select
  using (
    id = auth.uid()
    or public.doctor_has_patient_access(id)
    or public.current_user_role() = 'admin'
  );

create policy "patients_insert_own"
  on public.patients for insert
  with check (id = auth.uid());

create policy "patients_update_own"
  on public.patients for update
  using (id = auth.uid())
  with check (id = auth.uid());

-- -----------------------------------------------------------------------------
-- 3. Doctors (Public directory for verified doctors; self-update without self-verify)
-- -----------------------------------------------------------------------------
create policy "doctors_select_directory_or_self"
  on public.doctors for select
  using (
    is_verified_admin = true
    or id = auth.uid()
    or public.current_user_role() = 'admin'
  );

create policy "doctors_insert_own"
  on public.doctors for insert
  with check (id = auth.uid() and is_verified_admin = false);

create policy "doctors_update_own_without_self_verify"
  on public.doctors for update
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and is_verified_admin = (select is_verified_admin from public.doctors where id = auth.uid())
  );

create policy "doctors_admin_manage"
  on public.doctors for update
  using (public.current_user_role() = 'admin');

-- -----------------------------------------------------------------------------
-- 4. Doctor Verification Documents
-- -----------------------------------------------------------------------------
create policy "verification_docs_select_own_or_admin"
  on public.doctor_verification_documents for select
  using (doctor_id = auth.uid() or public.current_user_role() = 'admin');

create policy "verification_docs_insert_own"
  on public.doctor_verification_documents for insert
  with check (
    doctor_id = auth.uid()
    and review_status = 'preliminary_pending_admin_review'
    and manual_review_required = true
  );

create policy "verification_docs_admin_update"
  on public.doctor_verification_documents for update
  using (public.current_user_role() = 'admin');

-- -----------------------------------------------------------------------------
-- 5. Bookings
-- -----------------------------------------------------------------------------
create policy "bookings_select_participant"
  on public.bookings for select
  using (
    patient_id = auth.uid()
    or doctor_id = auth.uid()
    or public.current_user_role() = 'admin'
  );

create policy "bookings_insert_patient"
  on public.bookings for insert
  with check (patient_id = auth.uid() and status = 'pending');

create policy "bookings_update_assigned_doctor"
  on public.bookings for update
  using (doctor_id = auth.uid() or public.current_user_role() = 'admin');

-- -----------------------------------------------------------------------------
-- 6. Exercise Prescriptions (Only assigned treating doctor creates/updates)
-- -----------------------------------------------------------------------------
create policy "prescriptions_select_participant"
  on public.exercise_prescriptions for select
  using (
    patient_id = auth.uid()
    or doctor_id = auth.uid()
    or public.doctor_has_patient_access(patient_id)
  );

create policy "prescriptions_insert_treating_doctor"
  on public.exercise_prescriptions for insert
  with check (
    doctor_id = auth.uid()
    and public.doctor_has_patient_access(patient_id)
  );

create policy "prescriptions_update_treating_doctor"
  on public.exercise_prescriptions for update
  using (doctor_id = auth.uid());

-- -----------------------------------------------------------------------------
-- 7. Rehabilitation Sessions
-- -----------------------------------------------------------------------------
create policy "sessions_select_patient_or_treating_doctor"
  on public.rehabilitation_sessions for select
  using (
    patient_id = auth.uid()
    or doctor_id = auth.uid()
    or public.doctor_has_patient_access(patient_id)
  );

create policy "sessions_insert_patient"
  on public.rehabilitation_sessions for insert
  with check (
    patient_id = auth.uid()
    and review_status = 'draft_pending_clinician_review'
  );

create policy "sessions_update_treating_doctor"
  on public.rehabilitation_sessions for update
  using (
    doctor_id = auth.uid()
    or public.doctor_has_patient_access(patient_id)
  );

-- -----------------------------------------------------------------------------
-- 8. ROM Progress Points
-- -----------------------------------------------------------------------------
create policy "rom_select_patient_or_treating_doctor"
  on public.rom_progress_points for select
  using (
    patient_id = auth.uid()
    or public.doctor_has_patient_access(patient_id)
  );

create policy "rom_insert_patient_or_doctor"
  on public.rom_progress_points for insert
  with check (
    patient_id = auth.uid()
    or public.doctor_has_patient_access(patient_id)
  );

-- -----------------------------------------------------------------------------
-- 9. Post-Session Feedback
-- -----------------------------------------------------------------------------
create policy "feedback_select_patient_or_treating_doctor"
  on public.post_session_feedback for select
  using (
    patient_id = auth.uid()
    or public.doctor_has_patient_access(patient_id)
  );

create policy "feedback_insert_patient"
  on public.post_session_feedback for insert
  with check (patient_id = auth.uid() and doctor_reviewed = false);

create policy "feedback_update_treating_doctor"
  on public.post_session_feedback for update
  using (public.doctor_has_patient_access(patient_id));

-- -----------------------------------------------------------------------------
-- 10. Medical Reports (Patients only create unapproved drafts; doctors approve)
-- -----------------------------------------------------------------------------
create policy "medical_reports_select_participant"
  on public.medical_reports for select
  using (
    doctor_id = auth.uid()
    or public.doctor_has_patient_access(patient_id)
    or (patient_id = auth.uid() and is_doctor_approved = true)
  );

create policy "medical_reports_insert_patient_unapproved"
  on public.medical_reports for insert
  with check (
    patient_id = auth.uid()
    and is_doctor_approved = false
    and review_status = 'draft_pending_clinician_review'
  );

create policy "medical_reports_update_assigned_doctor"
  on public.medical_reports for update
  using (doctor_id = auth.uid());

-- -----------------------------------------------------------------------------
-- 11. Clinical Draft Reports (Only treating doctor approves; patients read approved)
-- -----------------------------------------------------------------------------
create policy "clinical_reports_select_participant"
  on public.clinical_reports for select
  using (
    doctor_id = auth.uid()
    or public.doctor_has_patient_access(patient_id)
    or (patient_id = auth.uid() and review_status = 'approved')
  );

create policy "clinical_reports_update_treating_doctor"
  on public.clinical_reports for update
  using (
    doctor_id = auth.uid()
    or public.doctor_has_patient_access(patient_id)
  );

-- -----------------------------------------------------------------------------
-- Storage Buckets (Configure as PRIVATE in Supabase Dashboard -> Storage)
--   1. `medical-reports`     (patient uploads, signed URLs for patient & treating doctor)
--   2. `doctor-credentials`  (doctor uploads, readable only by doctor & admin)
--   3. `exercise-media`      (public-read instructional images)
-- -----------------------------------------------------------------------------
