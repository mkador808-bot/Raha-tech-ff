-- =============================================================================
-- Raha Tech — Migration 007: Doctor Availability & Appointment Scheduling
--
-- Adds:
-- 1. `public.doctor_availability_rules` (recurring working days, multiple time
--    ranges per day, 30/45/60 min durations, separate online/physical schedules,
--    inactive default-draft support).
-- 2. `public.doctor_availability_exceptions` (date-specific days off & breaks).
-- 3. Partial unique index `idx_bookings_no_double_booking` on `public.bookings`
--    preventing concurrent double booking for active (`pending`, `approved`)
--    appointments while allowing `rejected` slots to become available again.
-- 4. Least-privilege RLS policies and grants (doctors manage only their own
--    schedules; patients/public see only active schedules of verified doctors).
-- 5. PII-free read-only RPC `public.get_doctor_booked_slots(...)` returning
--    only occupied `(appointment_date, time_slot, appointment_type)` pairs.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Recurring Doctor Availability Rules
-- -----------------------------------------------------------------------------
create table if not exists public.doctor_availability_rules (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.doctors(id) on delete cascade,
  appointment_type public.appointment_type not null,
  day_of_week smallint not null check (day_of_week >= 0 and day_of_week <= 6),
  start_time time not null,
  end_time time not null,
  slot_duration_minutes smallint not null default 30 check (slot_duration_minutes in (30, 45, 60)),
  is_active boolean not null default false,
  is_default_draft boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_availability_time_range check (end_time > start_time)
);

create index if not exists idx_doctor_availability_rules_lookup
  on public.doctor_availability_rules (doctor_id, appointment_type, day_of_week, is_active);

drop trigger if exists trg_doctor_availability_rules_updated_at on public.doctor_availability_rules;
create trigger trg_doctor_availability_rules_updated_at
  before update on public.doctor_availability_rules
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Date-Specific Exceptions (Days Off & Breaks)
-- -----------------------------------------------------------------------------
create table if not exists public.doctor_availability_exceptions (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.doctors(id) on delete cascade,
  exception_date date not null,
  appointment_type public.appointment_type,
  exception_type text not null check (exception_type in ('day_off', 'break')),
  start_time time,
  end_time time,
  reason text,
  created_at timestamptz not null default now(),
  constraint chk_exception_time_bounds check (
    (exception_type = 'day_off' and start_time is null and end_time is null)
    or (
      exception_type = 'break'
      and start_time is not null
      and end_time is not null
      and end_time > start_time
    )
  )
);

create index if not exists idx_doctor_availability_exceptions_lookup
  on public.doctor_availability_exceptions (doctor_id, exception_date);

-- -----------------------------------------------------------------------------
-- 3. Database-Level Double-Booking Prevention (Concurrency-Safe)
-- -----------------------------------------------------------------------------
-- Treats both `pending` and `approved` bookings as occupying the slot.
-- `rejected` (and `completed`) bookings do not block the slot.
create unique index if not exists idx_bookings_no_double_booking
  on public.bookings (doctor_id, appointment_date, time_slot)
  where status in ('pending', 'approved');

create index if not exists idx_bookings_doctor_date_status
  on public.bookings (doctor_id, appointment_date, status);

-- -----------------------------------------------------------------------------
-- 4. Row Level Security & Least-Privilege Grants
-- -----------------------------------------------------------------------------
alter table public.doctor_availability_rules enable row level security;
alter table public.doctor_availability_exceptions enable row level security;

-- Rules: public/patients see ONLY active rules of admin-verified doctors;
-- doctors see all their own rules (including inactive drafts); admins see all.
create policy "availability_rules_select_active_or_own"
  on public.doctor_availability_rules for select
  using (
    doctor_id = auth.uid()
    or public.current_user_role() = 'admin'
    or (
      is_active = true
      and exists (
        select 1
        from public.doctors d
        where d.id = doctor_availability_rules.doctor_id
          and d.is_verified_admin = true
      )
    )
  );

create policy "availability_rules_insert_own_doctor"
  on public.doctor_availability_rules for insert
  with check (
    doctor_id = auth.uid()
    and public.current_user_role() = 'doctor'
  );

create policy "availability_rules_update_own_doctor"
  on public.doctor_availability_rules for update
  using (
    doctor_id = auth.uid()
    and public.current_user_role() = 'doctor'
  )
  with check (
    doctor_id = auth.uid()
    and public.current_user_role() = 'doctor'
  );

create policy "availability_rules_delete_own_doctor"
  on public.doctor_availability_rules for delete
  using (
    doctor_id = auth.uid()
    and public.current_user_role() = 'doctor'
  );

-- Exceptions: public/patients see exceptions of verified doctors (dates/breaks only, no PII);
-- doctors manage only their own exceptions.
create policy "availability_exceptions_select_verified_or_own"
  on public.doctor_availability_exceptions for select
  using (
    doctor_id = auth.uid()
    or public.current_user_role() = 'admin'
    or exists (
      select 1
      from public.doctors d
      where d.id = doctor_availability_exceptions.doctor_id
        and d.is_verified_admin = true
    )
  );

create policy "availability_exceptions_insert_own_doctor"
  on public.doctor_availability_exceptions for insert
  with check (
    doctor_id = auth.uid()
    and public.current_user_role() = 'doctor'
  );

create policy "availability_exceptions_update_own_doctor"
  on public.doctor_availability_exceptions for update
  using (
    doctor_id = auth.uid()
    and public.current_user_role() = 'doctor'
  )
  with check (
    doctor_id = auth.uid()
    and public.current_user_role() = 'doctor'
  );

create policy "availability_exceptions_delete_own_doctor"
  on public.doctor_availability_exceptions for delete
  using (
    doctor_id = auth.uid()
    and public.current_user_role() = 'doctor'
  );

-- Grants
grant select on table public.doctor_availability_rules to anon;
grant select, insert, update, delete on table public.doctor_availability_rules to authenticated;
grant select, insert, update, delete on table public.doctor_availability_rules to service_role;

grant select on table public.doctor_availability_exceptions to anon;
grant select, insert, update, delete on table public.doctor_availability_exceptions to authenticated;
grant select, insert, update, delete on table public.doctor_availability_exceptions to service_role;

-- -----------------------------------------------------------------------------
-- 5. PII-Free Occupied Slots RPC (Read-Only)
-- -----------------------------------------------------------------------------
create or replace function public.get_doctor_booked_slots(
  p_doctor_id uuid,
  p_start_date date,
  p_end_date date
)
returns table (
  appointment_date date,
  time_slot text,
  appointment_type public.appointment_type
)
language sql
stable
security definer
set search_path = public
as $$
  select b.appointment_date, b.time_slot, b.appointment_type
  from public.bookings b
  join public.doctors d on d.id = b.doctor_id
  where b.doctor_id = p_doctor_id
    and b.appointment_date >= p_start_date
    and b.appointment_date <= p_end_date
    and b.status in ('pending', 'approved')
    and (
      d.is_verified_admin = true
      or d.id = auth.uid()
      or public.current_user_role() = 'admin'
    );
$$;

revoke all on function public.get_doctor_booked_slots(uuid, date, date) from public;
grant execute on function public.get_doctor_booked_slots(uuid, date, date) to anon, authenticated;
