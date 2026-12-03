-- =============================================================================
-- Raha Tech — Migration 006: Service-Role Table Grants on Public Schema
--
-- Root cause:
-- Supabase PostgreSQL 17.12 default privileges omitted DML grants (SELECT,
-- INSERT, UPDATE, DELETE) for `service_role` on tables created via migrations.
-- Because PostgreSQL `BYPASSRLS` does not bypass missing SQL table privileges,
-- server-only admin operations using `SUPABASE_SERVICE_ROLE_KEY` (such as
-- `bootstrap-first-admin.mjs` and `/api/admin/users`) failed with
-- `permission denied for table profiles`.
--
-- Security guarantees:
-- - Grants privileges ONLY to PostgreSQL `service_role` (server-only).
-- - Grants NO new privileges to `anon` or `authenticated`.
-- - Preserves all RLS policies, immutability triggers, and prior migrations.
-- =============================================================================

grant select, insert, update, delete on table public.profiles to service_role;
grant select, insert, update, delete on table public.patients to service_role;
grant select, insert, update, delete on table public.doctors to service_role;
grant select, insert, update, delete on table public.doctor_verification_documents to service_role;
grant select, insert, update, delete on table public.bookings to service_role;
grant select, insert, update, delete on table public.exercise_prescriptions to service_role;
grant select, insert, update, delete on table public.rehabilitation_sessions to service_role;
grant select, insert, update, delete on table public.rom_progress_points to service_role;
grant select, insert, update, delete on table public.post_session_feedback to service_role;
grant select, insert, update, delete on table public.medical_reports to service_role;
grant select, insert, update, delete on table public.clinical_reports to service_role;
