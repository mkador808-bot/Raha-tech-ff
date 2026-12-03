-- =============================================================================
-- Raha Tech — Migration 004: Least-Privilege Table Grants for Auth & Profiles
--
-- Root cause:
-- Supabase PostgreSQL 17 default privileges omitted DML grants (SELECT, INSERT,
-- UPDATE) for the `authenticated` role on tables created via migrations, causing
-- `permission denied for table profiles` (and subsequently `patients`/`doctors`)
-- even though RLS policies are enabled and properly configured.
--
-- Security guarantees:
-- - Grants ONLY SELECT, INSERT, UPDATE (no DELETE/TRUNCATE) to `authenticated`
--   on `public.profiles`, `public.patients`, and `public.doctors`.
-- - Grants NO privileges to `anon`.
-- - Does NOT modify RLS policies, immutability triggers, or prior migrations.
-- - Every operation remains strictly enforced by existing RLS policies
--   (self-ownership `id = auth.uid()`, role immutability, and doctor defaults).
-- =============================================================================

grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update on table public.patients to authenticated;
grant select, insert, update on table public.doctors to authenticated;
