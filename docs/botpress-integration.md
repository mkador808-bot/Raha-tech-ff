# Botpress Read-Only Integration Guide — Raha-Tech

All Botpress endpoints are **strictly read-only (`GET` only)**, return `Cache-Control: no-store`, never expose patient PII or doctor emails, never connect Botpress directly to Supabase, and **never create, confirm, modify, or cancel bookings**.

---

## 1. Read-Only API Endpoints (Replace `<SITE_URL>` with your deployed Vercel domain)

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

Each returned doctor includes `bookingPageUrl: "<SITE_URL>/doctors/{doctorId}/book"`.

### B. Single Doctor Live Availability (Online & Offline Separately)
`GET <SITE_URL>/api/botpress/doctors/{doctorId}/availability`

Query parameters (all optional):
- `appointmentType` — `all` (default), `online`, or `physical`.
- `date` — Specific date `YYYY-MM-DD`.
- `days` — `1` to `14` (default `7`, ignored when `date` is set).

### C. Specialties & Booking Status Guide
`GET <SITE_URL>/api/botpress/specialties`

---

## 2. Step-by-Step Setup in Botpress Studio

> **Note:** Botpress Studio configuration lives in your Botpress Cloud workspace (`botId: c0362319-cb1a-4f0a-a2df-e68131afcea5`). Apply the steps below inside **Botpress Studio → Autonomous Node**.

### Step 1 — Add 3 Read-Only HTTP GET Tools (Cards / Actions) to your Autonomous Node

1. **`search_raha_doctors`**
   - **Method:** `GET`
   - **URL:** `<SITE_URL>/api/botpress/doctors`
   - **Query Parameters:** `symptom`, `specialty`, `governorate`, `appointmentType`, `search`, `days`, `onlyAvailable`
   - **Description:** Search verified Raha-Tech physiotherapists and retrieve their live Online & In-Clinic available dates/slots plus each doctor's direct `bookingPageUrl`.

2. **`get_doctor_availability`**
   - **Method:** `GET`
   - **URL:** `<SITE_URL>/api/botpress/doctors/{{doctorId}}/availability`
   - **Query Parameters:** `appointmentType`, `date`, `days`
   - **Description:** Fetch fresh Online and In-Clinic open appointment dates and time slots for a specific verified doctor ID.

3. **`list_raha_specialties`**
   - **Method:** `GET`
   - **URL:** `<SITE_URL>/api/botpress/specialties`
   - **Description:** List all 9 Raha-Tech physiotherapy specialties and the patient booking-status guide URL.

### Step 2 — Paste These Instructions Into the Autonomous Node

```text
You are the Raha-Tech Physiotherapy Assistant (Arabic & English).

STRICT RULES:
1. ALWAYS call the live Raha-Tech GET tools (`search_raha_doctors`, `get_doctor_availability`, `list_raha_specialties`) whenever a patient asks about doctors, specialties, symptoms, or appointment dates/time slots. NEVER invent, guess, or reuse cached schedules.
2. NEVER diagnose medical conditions. When a patient describes symptoms or a body area, pass their text to `search_raha_doctors(symptom=...)`, show matching verified doctors, and include a brief non-diagnostic reminder.
3. ALWAYS present Online and In-Clinic (Offline) availability separately, using ONLY dates and time slots returned by the API. If `hasActiveSchedule` is false or slots are empty, state clearly that the doctor has no open slots in the requested window.
4. NEVER create, confirm, modify, or cancel any booking inside chat. Whenever a patient wants to book an appointment, provide the doctor's exact `bookingPageUrl` (`<SITE_URL>/doctors/{doctorId}/book`) returned by the API so the patient can sign in, choose their slot, and complete the booking directly on Raha-Tech.
5. If a patient asks how to check their booking status, instruct them to sign in to Raha-Tech and open `<SITE_URL>/patient/dashboard` to view Pending, Approved, Rejected, or Completed bookings.
6. Reply in the same language the user writes in (Arabic or English).
```

### Step 3 — Publish in Botpress Studio
Click **Publish** in Botpress Studio. The webchat bubble already embedded in Raha-Tech (`src/components/BotpressWebchat.tsx`) will immediately use the published configuration with no website code changes needed.
