export type SpecialtyId =
  | 'orthopedic'
  | 'neurological'
  | 'sports'
  | 'pediatric'
  | 'geriatric'
  | 'cardiopulmonary'
  | 'pelvic'
  | 'vestibular'
  | 'hand';

export type DoctorClassification =
  | 'general'
  | 'specialized'
  | 'general_specialized';

export type Gender = 'male' | 'female';

export type AppointmentType = 'online' | 'physical';

export type BookingStatus = 'pending' | 'approved' | 'rejected' | 'completed';

export interface DoctorPricing {
  inClinic: number;
  online: number;
  session: number;
  followUp: number;
}

export interface VerificationDocument {
  type: 'practice_license' | 'qualification_certificate';
  documentUrl: string;
  documentName: string;
  isVerified: boolean;
  verificationConfidence: number; // 0 to 100
  hasOfficialStampOrSignature: boolean;
  extractedInfo?: {
    licenseNumber?: string;
    doctorName?: string;
    issuingAuthority?: string;
    issueDate?: string;
    notes?: string;
  };
}

export interface Doctor {
  id: string;
  nameAr: string;
  nameEn: string;
  email: string;
  phone: string; // Used for Direct Call and WhatsApp!
  whatsapp: string;
  age: number;
  gender: Gender;
  governorate: string; // e.g., 'Cairo', 'Giza', 'Alexandria', 'Aswan', etc.
  clinicAddress: {
    address: string;
    area: string;
    street: string;
    details: string;
  };
  onlineAvailable: boolean;
  classification: DoctorClassification;
  primarySpecialty: SpecialtyId;
  additionalSpecialties?: SpecialtyId[];
  profilePhoto: string;
  verification: VerificationDocument;
  pricing: DoctorPricing;
  rating: number;
  reviewsCount: number;
  yearsOfExperience: number;
  aboutAr: string;
  aboutEn: string;
  supportedConditionsAr: string[];
  supportedConditionsEn: string[];
  createdAt: string;
}

export interface Patient {
  id: string;
  name: string;
  email: string;
  phone: string;
  age: number;
  gender: Gender;
  governorate: string;
  medicalConditions?: string[];
  createdAt: string;
}

export interface Booking {
  id: string;
  bookingNumber: string; // e.g. "RAHA-849201"
  patientId: string;
  patientName: string;
  patientPhone: string;
  doctorId: string;
  doctorName: string;
  appointmentType: AppointmentType;
  date: string;
  timeSlot: string;
  price: number;
  status: BookingStatus;
  complaintSummary: string;
  specialtyId: SpecialtyId;
  createdAt: string;
  meetingLink?: string;
  doctorNotes?: string;
}

export interface ExercisePrescription {
  id: string;
  bookingId: string;
  canonicalExerciseId?: string | null;
  titleAr: string;
  titleEn: string;
  targetArea: string;
  targetJoint: string;
  repetitions: number;
  sets: number;
  frequency: string;
  instructionStepsAr: string[];
  instructionStepsEn: string[];
  imageUrls: string[]; // 5-6 sequential images folder
  targetRomAngle: number;
  cautionNotesAr: string;
  cautionNotesEn: string;
  createdAt: string;
}

export interface RomProgressPoint {
  date: string;
  sessionNumber: number;
  measuredAngle: number;
  targetAngle: number;
  jointName: string;
}

export interface MedicalReportRecord {
  id: string;
  bookingId: string;
  patientId: string;
  doctorId: string;
  documentType: 'xray' | 'mri' | 'lab' | 'prescription' | 'report';
  fileUrl: string;
  fileName: string;
  aiPreliminaryAnalysis: string;
  doctorComments?: string;
  isDoctorApproved: boolean;
  createdAt: string;
  approvedAt?: string;
}

export interface PostSessionFeedback {
  id: string;
  bookingId: string;
  sessionDate: string;
  experiencedPain: boolean;
  painLocation?: string;
  painLevel: number; // 0 to 10
  difficultyLevel: 'easy' | 'moderate' | 'hard';
  patientComments?: string;
  doctorReviewed: boolean;
  createdAt: string;
}
