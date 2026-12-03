-- =============================================================================
-- Raha Tech — Migration 003: Security Hardening (RLS, FK Ownership, Immutability,
-- Function Grants, Pending-Report Metadata RPC, and Private Storage Policies)
--
-- Preserves migration history (001 & 002 untouched) and preserves legitimate
-- server-side `service_role` backend/AI worker operations.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Harden Function search_path & EXECUTE Grants
-- -----------------------------------------------------------------------------
alter function public.set_updated_at() set search_path = public;

revoke all on function public.current_user_role() from public;
grant execute on function public.current_user_role() to authenticated;

revoke all on function public.doctor_has_patient_access(uuid) from public;
grant execute on function public.doctor_has_patient_access(uuid) to authenticated;

create or replace function public.is_service_role()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    or current_user in ('postgres', 'service_role', 'supabase_admin');
$$;

revoke all on function public.is_service_role() from public;
grant execute on function public.is_service_role() to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Enforce Patient/Doctor Roles During Registration
-- -----------------------------------------------------------------------------
drop policy if exists "patients_insert_own" on public.patients;
create policy "patients_insert_own"
  on public.patients for insert
  with check (
    id = auth.uid()
    and public.current_user_role() = 'patient'
  );

drop policy if exists "doctors_insert_own" on public.doctors;
create policy "doctors_insert_own"
  on public.doctors for insert
  with check (
    id = auth.uid()
    and public.current_user_role() = 'doctor'
    and is_verified_admin = false
    and rating = 0.00
    and reviews_count = 0
  );

-- -----------------------------------------------------------------------------
-- 3. Foreign-Key Ownership Validation on INSERT & Restrictive WITH CHECK on UPDATE
-- -----------------------------------------------------------------------------

-- 3a. Bookings: patient may only book admin-verified doctors; assigned doctor updates safely
drop policy if exists "bookings_insert_patient" on public.bookings;
create policy "bookings_insert_patient"
  on public.bookings for insert
  with check (
    patient_id = auth.uid()
    and public.current_user_role() = 'patient'
    and status = 'pending'
    and exists (
      select 1
      from public.doctors d
      where d.id = bookings.doctor_id
        and d.is_verified_admin = true
    )
  );

drop policy if exists "bookings_update_assigned_doctor" on public.bookings;
create policy "bookings_update_assigned_doctor"
  on public.bookings for update
  using (doctor_id = auth.uid() or public.current_user_role() = 'admin')
  with check (doctor_id = auth.uid() or public.current_user_role() = 'admin');

-- 3b. Exercise Prescriptions: booking must match (patient_id, doctor_id = auth.uid())
drop policy if exists "prescriptions_insert_treating_doctor" on public.exercise_prescriptions;
create policy "prescriptions_insert_treating_doctor"
  on public.exercise_prescriptions for insert
  with check (
    doctor_id = auth.uid()
    and public.current_user_role() = 'doctor'
    and exists (
      select 1
      from public.bookings b
      where b.id = exercise_prescriptions.booking_id
        and b.patient_id = exercise_prescriptions.patient_id
        and b.doctor_id = auth.uid()
        and b.status in ('approved', 'completed')
    )
  );

drop policy if exists "prescriptions_update_treating_doctor" on public.exercise_prescriptions;
create policy "prescriptions_update_treating_doctor"
  on public.exercise_prescriptions for update
  using (doctor_id = auth.uid())
  with check (
    doctor_id = auth.uid()
    and exists (
      select 1
      from public.bookings b
      where b.id = exercise_prescriptions.booking_id
        and b.patient_id = exercise_prescriptions.patient_id
        and b.doctor_id = auth.uid()
    )
  );

-- 3c. Rehabilitation Sessions: validate booking, doctor, and prescription ownership
drop policy if exists "sessions_insert_patient" on public.rehabilitation_sessions;
create policy "sessions_insert_patient"
  on public.rehabilitation_sessions for insert
  with check (
    patient_id = auth.uid()
    and public.current_user_role() = 'patient'
    and review_status = 'draft_pending_clinician_review'
    and (
      booking_id is null
      or exists (
        select 1
        from public.bookings b
        where b.id = rehabilitation_sessions.booking_id
          and b.patient_id = auth.uid()
          and (
            rehabilitation_sessions.doctor_id is null
            or b.doctor_id = rehabilitation_sessions.doctor_id
          )
      )
    )
    and (
      doctor_id is null
      or exists (
        select 1
        from public.bookings b
        where b.patient_id = auth.uid()
          and b.doctor_id = rehabilitation_sessions.doctor_id
          and b.status in ('approved', 'completed')
      )
    )
    and (
      prescription_id is null
      or exists (
        select 1
        from public.exercise_prescriptions ep
        where ep.id = rehabilitation_sessions.prescription_id
          and ep.patient_id = auth.uid()
      )
    )
  );

drop policy if exists "sessions_update_treating_doctor" on public.rehabilitation_sessions;
create policy "sessions_update_treating_doctor"
  on public.rehabilitation_sessions for update
  using (
    doctor_id = auth.uid()
    or (doctor_id is null and public.doctor_has_patient_access(patient_id))
  )
  with check (
    doctor_id = auth.uid()
    or (doctor_id is null and public.doctor_has_patient_access(patient_id))
  );

-- 3d. ROM Progress Points: validate booking & session ownership
drop policy if exists "rom_insert_patient_or_doctor" on public.rom_progress_points;
create policy "rom_insert_patient_or_doctor"
  on public.rom_progress_points for insert
  with check (
    (
      patient_id = auth.uid()
      and public.current_user_role() = 'patient'
      and exists (
        select 1
        from public.bookings b
        where b.id = rom_progress_points.booking_id
          and b.patient_id = auth.uid()
      )
      and (
        session_id is null
        or exists (
          select 1
          from public.rehabilitation_sessions s
          where s.id = rom_progress_points.session_id
            and s.patient_id = auth.uid()
        )
      )
    )
    or (
      public.current_user_role() = 'doctor'
      and exists (
        select 1
        from public.bookings b
        where b.id = rom_progress_points.booking_id
          and b.patient_id = rom_progress_points.patient_id
          and b.doctor_id = auth.uid()
          and b.status in ('approved', 'completed')
      )
      and (
        session_id is null
        or exists (
          select 1
          from public.rehabilitation_sessions s
          where s.id = rom_progress_points.session_id
            and s.patient_id = rom_progress_points.patient_id
        )
      )
    )
  );

-- 3e. Post-Session Feedback: validate booking & session ownership; scope doctor update to booking
drop policy if exists "feedback_insert_patient" on public.post_session_feedback;
create policy "feedback_insert_patient"
  on public.post_session_feedback for insert
  with check (
    patient_id = auth.uid()
    and public.current_user_role() = 'patient'
    and doctor_reviewed = false
    and reviewed_at is null
    and exists (
      select 1
      from public.bookings b
      where b.id = post_session_feedback.booking_id
        and b.patient_id = auth.uid()
    )
    and (
      session_id is null
      or exists (
        select 1
        from public.rehabilitation_sessions s
        where s.id = post_session_feedback.session_id
          and s.patient_id = auth.uid()
      )
    )
  );

drop policy if exists "feedback_update_treating_doctor" on public.post_session_feedback;
create policy "feedback_update_treating_doctor"
  on public.post_session_feedback for update
  using (
    exists (
      select 1
      from public.bookings b
      where b.id = post_session_feedback.booking_id
        and b.doctor_id = auth.uid()
        and b.status in ('approved', 'completed')
    )
  )
  with check (
    exists (
      select 1
      from public.bookings b
      where b.id = post_session_feedback.booking_id
        and b.doctor_id = auth.uid()
        and b.status in ('approved', 'completed')
    )
  );

-- -----------------------------------------------------------------------------
-- 4. Fix Cross-Doctor Access on medical_reports & clinical_reports
-- -----------------------------------------------------------------------------
drop policy if exists "medical_reports_select_participant" on public.medical_reports;
create policy "medical_reports_select_participant"
  on public.medical_reports for select
  using (
    doctor_id = auth.uid()
    or public.current_user_role() = 'admin'
    or (patient_id = auth.uid() and is_doctor_approved = true)
  );

drop policy if exists "medical_reports_insert_patient_unapproved" on public.medical_reports;
create policy "medical_reports_insert_patient_unapproved"
  on public.medical_reports for insert
  with check (
    patient_id = auth.uid()
    and public.current_user_role() = 'patient'
    and is_doctor_approved = false
    and approved_at is null
    and review_status = 'draft_pending_clinician_review'
    and exists (
      select 1
      from public.bookings b
      where b.id = medical_reports.booking_id
        and b.patient_id = auth.uid()
        and b.doctor_id = medical_reports.doctor_id
    )
  );

drop policy if exists "medical_reports_update_assigned_doctor" on public.medical_reports;
create policy "medical_reports_update_assigned_doctor"
  on public.medical_reports for update
  using (doctor_id = auth.uid())
  with check (
    doctor_id = auth.uid()
    and (
      (is_doctor_approved = true and review_status = 'approved')
      or (
        is_doctor_approved = false
        and review_status in ('draft_pending_clinician_review', 'rejected')
      )
    )
  );

-- Explicit policy note for `clinical_reports` INSERT:
--   `clinical_reports` intentionally has NO INSERT policy for `authenticated` or
--   `anon` users. Draft clinical reports are generated and inserted exclusively
--   by trusted server-side backend / AI Engine workers using `service_role`
--   (which bypasses RLS), preventing clients from forging AI report drafts.

drop policy if exists "clinical_reports_select_participant" on public.clinical_reports;
create policy "clinical_reports_select_participant"
  on public.clinical_reports for select
  using (
    doctor_id = auth.uid()
    or public.current_user_role() = 'admin'
    or (patient_id = auth.uid() and review_status = 'approved')
  );

drop policy if exists "clinical_reports_update_treating_doctor" on public.clinical_reports;
create policy "clinical_reports_update_treating_doctor"
  on public.clinical_reports for update
  using (doctor_id = auth.uid())
  with check (
    doctor_id = auth.uid()
    and (review_status <> 'approved' or approved_by_doctor_id = auth.uid())
  );

-- -----------------------------------------------------------------------------
-- 5. Immutability BEFORE UPDATE Triggers (Bypassed for service_role & admin)
-- -----------------------------------------------------------------------------
create or replace function public.guard_doctors_immutable_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_service_role() or public.current_user_role() = 'admin' then
    return new;
  end if;
  if new.is_verified_admin is distinct from old.is_verified_admin
     or new.rating is distinct from old.rating
     or new.reviews_count is distinct from old.reviews_count then
    raise exception 'Unauthorized modification of protected doctor fields (verification/rating).';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_doctors_immutable on public.doctors;
create trigger trg_guard_doctors_immutable
  before update on public.doctors
  for each row execute function public.guard_doctors_immutable_fields();

create or replace function public.guard_bookings_immutable_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_service_role() or public.current_user_role() = 'admin' then
    return new;
  end if;
  if new.patient_id is distinct from old.patient_id
     or new.doctor_id is distinct from old.doctor_id
     or new.booking_number is distinct from old.booking_number
     or new.price is distinct from old.price then
    raise exception 'Unauthorized modification of immutable booking ownership or price fields.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_bookings_immutable on public.bookings;
create trigger trg_guard_bookings_immutable
  before update on public.bookings
  for each row execute function public.guard_bookings_immutable_fields();

create or replace function public.guard_prescriptions_immutable_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_service_role() or public.current_user_role() = 'admin' then
    return new;
  end if;
  if new.booking_id is distinct from old.booking_id
     or new.patient_id is distinct from old.patient_id
     or new.doctor_id is distinct from old.doctor_id then
    raise exception 'Unauthorized modification of prescription ownership fields.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_prescriptions_immutable on public.exercise_prescriptions;
create trigger trg_guard_prescriptions_immutable
  before update on public.exercise_prescriptions
  for each row execute function public.guard_prescriptions_immutable_fields();

create or replace function public.guard_sessions_immutable_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_service_role() or public.current_user_role() = 'admin' then
    return new;
  end if;
  if new.patient_id is distinct from old.patient_id
     or new.doctor_id is distinct from old.doctor_id
     or new.booking_id is distinct from old.booking_id
     or new.measured_and_estimated_cv is distinct from old.measured_and_estimated_cv
     or new.patient_reported is distinct from old.patient_reported
     or new.total_repetitions is distinct from old.total_repetitions
     or new.valid_repetitions is distinct from old.valid_repetitions
     or new.invalid_repetitions is distinct from old.invalid_repetitions
     or new.average_rom is distinct from old.average_rom then
    raise exception 'Unauthorized modification of immutable session ownership or raw measurement data.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_sessions_immutable on public.rehabilitation_sessions;
create trigger trg_guard_sessions_immutable
  before update on public.rehabilitation_sessions
  for each row execute function public.guard_sessions_immutable_fields();

create or replace function public.guard_feedback_immutable_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_service_role() or public.current_user_role() = 'admin' then
    return new;
  end if;
  if new.patient_id is distinct from old.patient_id
     or new.booking_id is distinct from old.booking_id
     or new.session_id is distinct from old.session_id
     or new.experienced_pain is distinct from old.experienced_pain
     or new.pain_location is distinct from old.pain_location
     or new.pain_level is distinct from old.pain_level
     or new.difficulty_level is distinct from old.difficulty_level
     or new.difficulty_score is distinct from old.difficulty_score
     or new.fatigue_score is distinct from old.fatigue_score
     or new.patient_comments is distinct from old.patient_comments then
    raise exception 'Unauthorized modification of patient-reported feedback data; only review flags may be updated.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_feedback_immutable on public.post_session_feedback;
create trigger trg_guard_feedback_immutable
  before update on public.post_session_feedback
  for each row execute function public.guard_feedback_immutable_fields();

create or replace function public.guard_medical_reports_immutable_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_service_role() or public.current_user_role() = 'admin' then
    return new;
  end if;
  if new.booking_id is distinct from old.booking_id
     or new.patient_id is distinct from old.patient_id
     or new.doctor_id is distinct from old.doctor_id
     or new.storage_path is distinct from old.storage_path
     or new.file_name is distinct from old.file_name
     or new.ocr_extracted_fields is distinct from old.ocr_extracted_fields then
    raise exception 'Unauthorized modification of immutable medical report metadata or raw OCR fields.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_medical_reports_immutable on public.medical_reports;
create trigger trg_guard_medical_reports_immutable
  before update on public.medical_reports
  for each row execute function public.guard_medical_reports_immutable_fields();

create or replace function public.guard_clinical_reports_immutable_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_service_role() or public.current_user_role() = 'admin' then
    return new;
  end if;
  if new.patient_id is distinct from old.patient_id
     or new.doctor_id is distinct from old.doctor_id
     or new.report_type is distinct from old.report_type
     or new.measurements is distinct from old.measurements
     or new.patient_reported_information is distinct from old.patient_reported_information then
    raise exception 'Unauthorized modification of immutable clinical report data.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_clinical_reports_immutable on public.clinical_reports;
create trigger trg_guard_clinical_reports_immutable
  before update on public.clinical_reports
  for each row execute function public.guard_clinical_reports_immutable_fields();

-- -----------------------------------------------------------------------------
-- 6. Metadata-Only RPC for Patients to View Pending Medical Report Status
--    (Explicitly excludes unapproved ai_preliminary_analysis & ocr_extracted_fields)
-- -----------------------------------------------------------------------------
create or replace function public.get_my_medical_report_statuses()
returns table (
  id uuid,
  booking_id uuid,
  doctor_id uuid,
  document_type public.medical_document_type,
  file_name text,
  is_doctor_approved boolean,
  review_status public.review_status,
  created_at timestamptz,
  approved_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    mr.id,
    mr.booking_id,
    mr.doctor_id,
    mr.document_type,
    mr.file_name,
    mr.is_doctor_approved,
    mr.review_status,
    mr.created_at,
    mr.approved_at
  from public.medical_reports mr
  where mr.patient_id = auth.uid()
  order by mr.created_at desc;
$$;

revoke all on function public.get_my_medical_report_statuses() from public;
grant execute on function public.get_my_medical_report_statuses() to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Private Storage Buckets & storage.objects RLS Policies
--    Path conventions:
--      medical-reports:    <patient_uuid>/<booking_uuid>/<filename>
--      doctor-credentials: <doctor_uuid>/<filename>
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values
  ('medical-reports', 'medical-reports', false),
  ('doctor-credentials', 'doctor-credentials', false)
on conflict (id) do update set public = false;

drop policy if exists "storage_medical_reports_patient_insert" on storage.objects;
create policy "storage_medical_reports_patient_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'medical-reports'
    and public.current_user_role() = 'patient'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "storage_medical_reports_select_participant" on storage.objects;
create policy "storage_medical_reports_select_participant"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'medical-reports'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.current_user_role() = 'admin'
      or exists (
        select 1
        from public.bookings b
        where b.id::text = (storage.foldername(name))[2]
          and b.patient_id::text = (storage.foldername(name))[1]
          and b.doctor_id = auth.uid()
          and b.status in ('approved', 'completed')
      )
    )
  );

drop policy if exists "storage_doctor_credentials_insert_own" on storage.objects;
create policy "storage_doctor_credentials_insert_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'doctor-credentials'
    and public.current_user_role() = 'doctor'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "storage_doctor_credentials_select_own_or_admin" on storage.objects;
create policy "storage_doctor_credentials_select_own_or_admin"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'doctor-credentials'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.current_user_role() = 'admin'
    )
  );
