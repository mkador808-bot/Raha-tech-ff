-- =============================================================================
-- Raha Tech — Migration 008: Allow `anon` to Evaluate `current_user_role()` in RLS
--
-- Root cause:
-- Public directory & availability RLS policies on `public.doctors`,
-- `public.doctor_availability_rules`, and `public.doctor_availability_exceptions`
-- reference `public.current_user_role() = 'admin'`. When `anon` queries those
-- tables, PostgreSQL checks EXECUTE permission on `current_user_role()` and
-- failed with `42501: permission denied for function current_user_role`.
--
-- Security:
-- For `anon`, `auth.uid()` is NULL so `current_user_role()` safely returns NULL.
-- Zero RLS policies are weakened and no additional table data is exposed.
-- =============================================================================

grant execute on function public.current_user_role() to anon;
