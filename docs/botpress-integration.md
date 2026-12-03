# Botpress Read-Only Integration Guide — Raha-Tech

All Botpress endpoints are **strictly read-only (`GET` only)**, return `Cache-Control: no-store`, never expose patient PII or doctor emails, and never create, confirm, modify, or cancel bookings.

## 1. Read-Only Endpoints (Replace `<SITE_URL>` with your Vercel URL)

### A. Search Verified Doctors & Live Availability
`GET <SITE_URL>/api/botpress/doctors`

Query parameters (all optional):
- `symptom` — Free-text Arabic or English symptom/body area (maps to relevant physiotherapy specialties without diagnosing).
- `specialty` — One of: `orthopedic`, `neurological`, `sports`, `pediatric`, `geriatric`, `cardiopulmonary`, `pelvic`, `vestibular`, `hand`.
- `governorate` — e.g., `cairo`, `giza`, `alexandria`.
- `appointmentType` — `all` (default), `online`, or `physical`.
- `search` — Doctor name or condition keyword.
- `days` — `1` to `14` (default `7`).
- `includeAvailability` — `true` (default) or `false`.
- `onlyAvailable` — `true` to return only doctors with open slots in the window.

### B. Single Doctor Live Availability (Online & Offline Separately)
`GET <SITE_URL>/api/botpress/doctors/{doctorId}/availability`

Query parameters (all optional):
- `appointmentType` — `all` (default), `online`, or `physical`.
- `date` — Specific date `YYYY-MM-DD`.
- `days` — `1` to `14` (default `7`, ignored when `date` is set).

### C. Specialties & Booking Status Guide
`GET <SITE_URL>/api/botpress/specialties`

---

## 2. Botpress Studio Autonomous Node / System Instructions

Paste these rules into your Botpress bot's **Instructions**:

1. **Always call the live Raha-Tech GET APIs** (`/api/botpress/doctors`, `/api/botpress/doctors/{id}/availability`, `/api/botpress/specialties`) whenever a user asks about doctors, specialties, symptoms, or appointment dates/slots. Never invent or cache schedules.
2. **Never diagnose medical conditions.** When a user reports symptoms or a body area, pass their text to `GET /api/botpress/doctors?symptom=...`, present matching verified physiotherapists, and include the non-diagnostic disclaimer.
3. **Respect Online vs Offline separately** and only show dates/slots returned by the API. If `hasActiveSchedule` is `false` or slots are empty, state clearly that the doctor has no currently active open slots.
4. **Never create, confirm, modify, or cancel bookings.** When a user wants to book, show the retrieved open options and direct them to `bookingPageUrl` on Raha-Tech so they can sign in, pick their slot, and complete the booking themselves.
5. **Booking status inquiries:** Direct patients to sign in and visit `/patient/dashboard` on Raha-Tech to check their booking status (Pending, Approved, Rejected, or Completed).
