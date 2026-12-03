import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Booking,
  BookingStatus,
  Doctor,
  DoctorClassification,
  ExercisePrescription,
  MedicalReportRecord,
  PostSessionFeedback,
  RomProgressPoint,
  SpecialtyId,
} from '@/lib/types';

export function mapDoctorRow(row: Record<string, unknown>): Doctor {
  const clinicAddr = (row.clinic_address ?? {}) as Record<string, string>;
  const pricing = (row.pricing ?? {}) as Record<string, number>;
  return {
    id: String(row.id),
    nameAr: String(row.name_ar ?? ''),
    nameEn: String(row.name_en ?? ''),
    email: String(row.email ?? ''),
    phone: String(row.phone ?? ''),
    whatsapp: String(row.whatsapp ?? ''),
    age: Number(row.age ?? 35),
    gender: row.gender === 'female' ? 'female' : 'male',
    governorate: String(row.governorate ?? 'cairo'),
    clinicAddress: {
      address: String(clinicAddr.address ?? ''),
      area: String(clinicAddr.area ?? ''),
      street: String(clinicAddr.street ?? ''),
      details: String(clinicAddr.details ?? ''),
    },
    onlineAvailable: Boolean(row.online_available ?? true),
    classification: (row.classification as DoctorClassification) ?? 'general',
    primarySpecialty: (row.primary_specialty as SpecialtyId) ?? 'orthopedic',
    additionalSpecialties: Array.isArray(row.additional_specialties)
      ? (row.additional_specialties as SpecialtyId[])
      : [],
    profilePhoto:
      String(row.profile_photo ?? '') ||
      'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=400&auto=format&fit=crop&q=80',
    verification: {
      type: 'practice_license',
      documentUrl: '',
      documentName: 'Official Practice License',
      isVerified: Boolean(row.is_verified_admin),
      verificationConfidence: row.is_verified_admin ? 100 : 0,
      hasOfficialStampOrSignature: Boolean(row.is_verified_admin),
    },
    pricing: {
      inClinic: Number(pricing.inClinic ?? pricing.in_clinic ?? 400),
      online: Number(pricing.online ?? 300),
      session: Number(pricing.session ?? 350),
      followUp: Number(pricing.followUp ?? pricing.follow_up ?? 200),
    },
    rating: Number(row.rating ?? 0),
    reviewsCount: Number(row.reviews_count ?? 0),
    yearsOfExperience: Number(row.years_of_experience ?? 0),
    aboutAr: String(row.about_ar ?? ''),
    aboutEn: String(row.about_en ?? ''),
    supportedConditionsAr: Array.isArray(row.supported_conditions_ar)
      ? row.supported_conditions_ar.map(String)
      : [],
    supportedConditionsEn: Array.isArray(row.supported_conditions_en)
      ? row.supported_conditions_en.map(String)
      : [],
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

export function mapBookingRow(
  row: Record<string, unknown>,
  names?: { patientName?: string; patientPhone?: string; doctorName?: string }
): Booking {
  return {
    id: String(row.id),
    bookingNumber: String(row.booking_number ?? ''),
    patientId: String(row.patient_id),
    patientName: names?.patientName ?? String(row.patient_name ?? 'Patient'),
    patientPhone: names?.patientPhone ?? String(row.patient_phone ?? ''),
    doctorId: String(row.doctor_id),
    doctorName: names?.doctorName ?? String(row.doctor_name ?? 'Physiotherapist'),
    appointmentType: row.appointment_type === 'physical' ? 'physical' : 'online',
    date: String(row.appointment_date ?? row.scheduled_date ?? ''),
    timeSlot: String(row.time_slot ?? ''),
    price: Number(row.price ?? 0),
    status: (row.status as BookingStatus) ?? 'pending',
    complaintSummary: String(row.complaint_summary ?? ''),
    specialtyId: (row.specialty_id as SpecialtyId) ?? 'orthopedic',
    createdAt: String(row.created_at ?? new Date().toISOString()),
    meetingLink: row.meeting_link ? String(row.meeting_link) : undefined,
    doctorNotes: row.doctor_notes ? String(row.doctor_notes) : undefined,
  };
}

export function mapExerciseRow(row: Record<string, unknown>): ExercisePrescription {
  return {
    id: String(row.id),
    bookingId: String(row.booking_id),
    canonicalExerciseId: row.canonical_exercise_id ? String(row.canonical_exercise_id) : null,
    titleAr: String(row.title_ar ?? ''),
    titleEn: String(row.title_en ?? ''),
    targetArea: String(row.target_area ?? ''),
    targetJoint: String(row.target_joint ?? ''),
    repetitions: Number(row.repetitions ?? 10),
    sets: Number(row.sets ?? 3),
    frequency: String(row.frequency ?? ''),
    instructionStepsAr: Array.isArray(row.instruction_steps_ar)
      ? row.instruction_steps_ar.map(String)
      : [],
    instructionStepsEn: Array.isArray(row.instruction_steps_en)
      ? row.instruction_steps_en.map(String)
      : [],
    imageUrls: Array.isArray(row.image_urls) ? row.image_urls.map(String) : [],
    targetRomAngle: Number(row.target_rom_angle ?? 60),
    cautionNotesAr: String(row.caution_notes_ar ?? ''),
    cautionNotesEn: String(row.caution_notes_en ?? ''),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

export function mapRomPointRow(row: Record<string, unknown>): RomProgressPoint {
  return {
    date: String(row.session_date ?? row.recorded_date ?? ''),
    sessionNumber: Number(row.session_number ?? 1),
    measuredAngle: Number(row.measured_angle ?? 0),
    targetAngle: Number(row.target_angle ?? 0),
    jointName: String(row.joint_name ?? ''),
  };
}

export function mapMedicalReportRow(row: Record<string, unknown>): MedicalReportRecord {
  return {
    id: String(row.id),
    bookingId: String(row.booking_id),
    patientId: String(row.patient_id),
    doctorId: String(row.doctor_id),
    documentType: (row.document_type as MedicalReportRecord['documentType']) ?? 'report',
    fileUrl: String(row.storage_path ?? row.file_path ?? ''),
    fileName: String(row.file_name ?? ''),
    aiPreliminaryAnalysis: String(row.ai_preliminary_analysis ?? ''),
    doctorComments: row.doctor_comments ? String(row.doctor_comments) : undefined,
    isDoctorApproved: Boolean(row.is_doctor_approved),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    approvedAt: row.approved_at ? String(row.approved_at) : undefined,
  };
}

export function mapFeedbackRow(row: Record<string, unknown>): PostSessionFeedback {
  return {
    id: String(row.id),
    bookingId: String(row.booking_id),
    sessionDate: String(row.session_date ?? ''),
    experiencedPain: Boolean(row.experienced_pain),
    painLocation: row.pain_location ? String(row.pain_location) : undefined,
    painLevel: Number(row.pain_level ?? 0),
    difficultyLevel:
      row.difficulty_level === 'easy' || row.difficulty_level === 'hard'
        ? row.difficulty_level
        : 'moderate',
    patientComments: row.patient_comments ? String(row.patient_comments) : undefined,
    doctorReviewed: Boolean(row.doctor_reviewed),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

/**
 * Hydrates patient/doctor display names for a list of booking rows using RLS-permitted lookups.
 */
export async function hydrateBookings(
  supabase: SupabaseClient,
  rows: Record<string, unknown>[]
): Promise<Booking[]> {
  if (rows.length === 0) return [];

  const doctorIds = Array.from(new Set(rows.map((r) => String(r.doctor_id))));
  const patientIds = Array.from(new Set(rows.map((r) => String(r.patient_id))));

  const [{ data: doctors }, { data: patients }] = await Promise.all([
    supabase.from('doctors').select('id, name_ar, name_en').in('id', doctorIds),
    supabase.from('patients').select('id, name, phone').in('id', patientIds),
  ]);

  const docMap = new Map<string, string>();
  for (const d of doctors ?? []) {
    docMap.set(String(d.id), String(d.name_ar || d.name_en || 'Physiotherapist'));
  }

  const patMap = new Map<string, { name: string; phone: string }>();
  for (const p of patients ?? []) {
    patMap.set(String(p.id), {
      name: String(p.name || 'Patient'),
      phone: String(p.phone || ''),
    });
  }

  return rows.map((row) => {
    const pat = patMap.get(String(row.patient_id));
    return mapBookingRow(row, {
      patientName: pat?.name ?? 'Patient',
      patientPhone: pat?.phone ?? '',
      doctorName: docMap.get(String(row.doctor_id)) ?? 'Physiotherapist',
    });
  });
}

export function generateBookingNumber(): string {
  const digits = Math.floor(100000 + Math.random() * 900000);
  return `RAHA-${digits}`;
}
