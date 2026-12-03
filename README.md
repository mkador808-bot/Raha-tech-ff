# Raha تك — From First Diagnosis to Full Recovery
### من التشخيص الأول حتى التعافي التام
#### Orange – Build with AI Hackathon

![Raha تك Logo](/public/images/raha-logo.png)

---

## 🌟 Overview & Identity

**Raha تك** is a specialized digital platform dedicated exclusively to physiotherapists, physical rehabilitation specialists, and their patients.

- **Official Platform Name:** Raha تك
- **Official Slogan:** From First Diagnosis to Full Recovery / من التشخيص الأول حتى التعافي التام
- **Focus:** Exclusively Physiotherapy & Musculoskeletal / Neurological Physical Rehabilitation.
- **Geographical Accessibility:** Connects patients across Egyptian governorates (e.g., Cairo, Giza, Alexandria, Aswan, etc.). A patient can attend an initial in-clinic appointment and seamlessly continue remote online follow-up for exercises and condition monitoring.

---

## 🛡️ Strict Medical Safety Mandate

1. **AI is a clinical assistant and supporting tool** for physiotherapists, NOT a replacement for medical professionals.
2. **AI never independently diagnoses patients.**
3. **AI never independently prescribes or modifies treatment plans or medications.**
4. **Final medical decisions always belong to the treating physiotherapist.**
5. **AI-generated medical information is strictly presented as preliminary advisory drafts** requiring professional doctor review and approval before delivery to the patient.

---

## 🩺 The Nine Official Rehabilitation Specialties

1. **Orthopedic Rehabilitation** — عظام ومفاصل
2. **Neurological Rehabilitation** — أعصاب
3. **Sports Rehabilitation** — إصابات الملاعب والرياضيين
4. **Pediatric Rehabilitation** — علاج طبيعي أطفال
5. **Geriatric Rehabilitation** — علاج طبيعي مسنين
6. **Cardiopulmonary Rehabilitation** — علاج طبيعي قلب وتنفس
7. **Pelvic Health Rehabilitation** — صحة الحوض
8. **Vestibular Rehabilitation** — اتزان ودهليز
9. **Hand Rehabilitation** — علاج طبيعي اليد والأطراف العلوية

---

## 👨‍⚕️ Doctor Professional Classification System

During registration, doctors select one of three official classifications:

- **A. General Physiotherapist (علاج طبيعي عام):** Treats a comprehensive spectrum of physical rehabilitation cases.
- **B. Specialized Physiotherapist (أخصائي علاج طبيعي متخصص):** Focuses dedicatedly on one or more of the nine supported specialties.
- **C. General + Specialized (علاج طبيعي عام + تخصصي):** Treats general cases alongside dedicated areas of practice.

*Search Logic:* When a patient searches for a specialty or condition (e.g. *Lower back pain* or *ACL rehabilitation*), results display relevant specialists as well as General Physiotherapists, clearly distinguished.

---

## 🚀 Key Phase 1 Features

### 1. Separate Authentication & Role Journeys
- Initial selection: **"Are you a Patient or a Doctor?" / "هل أنت مريض أم طبيب؟"**
- Doctor registration collects:
  - Full Name, Phone (for Call & WhatsApp), Age, Gender, Governorate
  - Detailed clinic location (Area, Street, Building)
  - Online consultation availability
  - Professional classification & specialties
  - Personal photo upload
  - **AI-Assisted Professional Document Verification** (License card / Degree inspection with official stamp & signature check)
  - **Doctor-Defined Pricing** for In-Clinic, Online, Session, and Follow-up.
- Patient registration & instant login.

### 2. Doctor Discovery & Booking System
- Search by specialty or clinical condition.
- Filters by governorate, rating, classification, and price.
- Online Video appointment selection OR Physical Clinic visit selection.
- Unique booking reference number generation (e.g. `RAHA-849201`).
- Doctor booking notifications & approval workflow.

### 3. Direct Doctor-Patient Communication
- Working **Direct Phone Call** button (`tel:...`) using the doctor's registered phone number.
- Working **WhatsApp Chat** button (`https://wa.me/...`) with pre-filled booking inquiries.

### 4. Shared Follow-Up Workspace
- Unlocked upon doctor approval.
- **Sequential Exercise Instructional Images:** 5–6 step-by-step images per exercise (no complicated 3D animation bottlenecks).
- **Repetition Quality Logic:** Semantic green indicator and audio chime for correct reps; semantic red warning indicator explaining movement errors for faulty reps.
- **Smart Pain Guard:** Early warning mechanism that pauses exercises when elevated pain is detected and notifies the doctor.
- **ROM Progress Chart:** Tracks joint Range of Motion improvements across sessions.
- **AI Smart Scan & Doctor Review:** Patients upload X-Rays / MRIs / Reports; AI drafts preliminary observations; doctor reviews, comments, and officially approves before delivery.
- **Post-Session AI Follow-Up Questions:** AI surveys patient post-exercise regarding pain and difficulty, organizing answers into clinical reports for the doctor.

---

## 💻 Tech Stack & Architecture

- **Framework:** Next.js 14/15 App Router (TypeScript)
- **Styling & Design:** Tailwind CSS, Lucide React, Canvas Confetti
- **Design System:** Clean white backgrounds, accessible high-contrast typography, warm golden accents (`#D99427`), green for recovery success, red for warnings
- **Internationalization (i18n):** 100% Arabic (RTL) & English (LTR)
- **Themes:** Fully responsive Light & Dark Mode
- **Backend & Persistence:** Next.js Server Actions, REST API Routes, persistent database repository (`src/lib/db.ts`) with Supabase readiness.

---

## 📦 Getting Started (Local Development)

```bash
# 1. Install dependencies
npm install

# 2. Start local development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## ☁️ Deployment (GitHub → Vercel)

1. Initialize git and commit:
```bash
git init
git add .
git commit -m "feat: complete Raha تك Phase 1 release"
```
2. Push to your GitHub repository:
```bash
git remote add origin https://github.com/<your-username>/raha-tech.git
git push -u origin main
```
3. Import the repository directly in [Vercel](https://vercel.com).
4. Vercel automatically detects Next.js and builds using `npm run build`.

---

**Raha تك — From First Diagnosis to Full Recovery.**
*Developed for Orange – Build with AI Hackathon.*
