-- =============================================================================
-- Raha Tech — Migration 005: Least-Privilege Table Grants for Clinical Workflows
--
-- Extends Migration 004 (profiles/patients/doctors) to the remaining clinical
-- tables required for doctor discovery, booking, prescriptions, sessions,
-- ROM progress, feedback, medical reports, clinical reports, and doctor
-- credential verification.
--
-- Security guarantees:
-- - Every table already has RLS ENABLED and hardened policies (Migrations 002 & 003).
-- - `anon` receives ONLY `SELECT` on `public.doctors` (strictly filtered by RLS
--   `doctors_select_directory_or_self`: `is_verified_admin = true` only).
-- - `authenticated` receives ONLY the minimal DML grants (no `DELETE` / `TRUNCATE`).
-- - Does NOT modify prior migrations, RLS policies, or immutability triggers.
-- =============================================================================

-- Public directory discovery (RLS restricts anon to is_verified_admin = true)
grant select on table public.doctors to anon;

-- Doctor credential verification (RLS: own docs insert/select; admin review)
grant select, insert, update on table public.doctor_verification_documents to authenticated;

-- Bookings (RLS: participant select, patient insert pending, assigned doctor update)
grant select, insert, update on table public.bookings to authenticated;

-- Exercise prescriptions (RLS: participant select, treating doctor insert/update)
grant select, insert, update on table public.exercise_prescriptions to authenticated;

-- Rehabilitation sessions (RLS: participant select, patient insert draft, doctor review)
grant select, insert, update on table public.rehabilitation_sessions to authenticated;

-- ROM progress points (RLS: participant select, patient/treating doctor insert)
grant select, insert on table public.rom_progress_points to authenticated;

-- Post-session feedback (RLS: participant select, patient insert, doctor review update)
grant select, insert, update on table public.post_session_feedback to authenticated;

-- Medical reports (RLS: participant select with clinician-approval gate, patient insert, doctor approve)
grant select, insert, update on table public.medical_reports to authenticated;

-- Clinical reports (RLS: participant select with approval gate, doctor insert/update)
grant select, insert, update on table public.clinical_reports to authenticated;
