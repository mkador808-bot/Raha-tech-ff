import type { AvailableDaySlots } from '@/lib/scheduling/slots';
import type { Doctor, SpecialtyId } from '@/lib/types';

const SPECIALTY_LABELS: Record<SpecialtyId, { ar: string; en: string }> = {
  orthopedic: { ar: 'عظام ومفاصل', en: 'Orthopedic Rehabilitation' },
  neurological: { ar: 'أعصاب', en: 'Neurological Rehabilitation' },
  sports: { ar: 'إصابات الملاعب والرياضيين', en: 'Sports Rehabilitation' },
  pediatric: { ar: 'علاج طبيعي أطفال', en: 'Pediatric Rehabilitation' },
  geriatric: { ar: 'علاج طبيعي مسنين', en: 'Geriatric Rehabilitation' },
  cardiopulmonary: { ar: 'علاج طبيعي قلب وتنفس', en: 'Cardiopulmonary Rehabilitation' },
  pelvic: { ar: 'صحة الحوض', en: 'Pelvic Health Rehabilitation' },
  vestibular: { ar: 'اتزان ودهليز', en: 'Vestibular Rehabilitation' },
  hand: { ar: 'علاج طبيعي اليد والأطراف العلوية', en: 'Hand Rehabilitation' },
};

export const BOTPRESS_READ_ONLY_NOTICE_EN =
  'This assistant provides read-only doctor discovery and live availability only. To book, modify, or cancel an appointment, please visit Raha-Tech directly and complete the booking yourself.';

export const BOTPRESS_READ_ONLY_NOTICE_AR =
  'يقدم هذا المساعد معلومات للقراءة فقط حول الأطباء المعتمدين والمواعيد المتاحة. لإتمام الحجز أو تعديله، يرجى التوجه مباشرة إلى موقع راحة تك واختيار الموعد بنفسك.';

export const BOTPRESS_NON_DIAGNOSTIC_DISCLAIMER_EN =
  'Specialty suggestions are for physiotherapy navigation only and do not constitute a medical diagnosis. Please consult a licensed physiotherapist or physician.';

export const BOTPRESS_NON_DIAGNOSTIC_DISCLAIMER_AR =
  'اقتراحات التخصص تهدف لتسهيل اختيار أخصائي العلاج الطبيعي المناسب ولا تُعد تشخيصاً طبياً. يرجى استشارة أخصائي علاج طبيعي أو طبيب مختص.';

const SYMPTOM_KEYWORDS: Record<SpecialtyId, string[]> = {
  orthopedic: [
    'back',
    'lower back',
    'neck',
    'spine',
    'disc',
    'herniated',
    'knee',
    'shoulder',
    'frozen shoulder',
    'fracture',
    'joint',
    'osteoarthritis',
    'hip',
    'ظهر',
    'أسفل الظهر',
    'رقبة',
    'عمود فقري',
    'انزلاق',
    'غضروف',
    'ركبة',
    'خشونة',
    'كتف',
    'كسر',
    'مفاصل',
    'عظام',
  ],
  sports: [
    'acl',
    'meniscus',
    'sprain',
    'ankle',
    'hamstring',
    'achilles',
    'sports',
    'athlete',
    'muscle tear',
    'ligament',
    'رباط صليبي',
    'غضروف هلالي',
    'التواء',
    'كاحل',
    'تمزق',
    'ملاعب',
    'رياضي',
    'وتر أكيلس',
  ],
  neurological: [
    'stroke',
    'bell',
    'facial palsy',
    'multiple sclerosis',
    'parkinson',
    'neuropathy',
    'nerve',
    'paralysis',
    'numbness',
    'جلطة',
    'سكتة دماغية',
    'العصب السابع',
    'تصلب متعدد',
    'باركنسون',
    'شلل',
    'أعصاب',
    'تنميل',
  ],
  pediatric: [
    'child',
    'pediatric',
    'baby',
    'cerebral palsy',
    'developmental delay',
    'flat feet',
    'torticollis',
    'طفل',
    'أطفال',
    'تأخر حركي',
    'شلل دماغي',
    'ملخ ولادة',
    'قدم مسطحة',
  ],
  geriatric: [
    'elderly',
    'senior',
    'geriatric',
    'fall prevention',
    'joint replacement',
    'walking difficulty',
    'مسنين',
    'كبار السن',
    'سقوط',
    'استبدال المفصل',
    'صعوبة المشي',
  ],
  cardiopulmonary: [
    'heart',
    'cardiac',
    'breathing',
    'lung',
    'copd',
    'asthma',
    'post-covid',
    'chest',
    'قلب',
    'تنفس',
    'رئة',
    'ربو',
    'صدرية',
    'قلب مفتوح',
  ],
  pelvic: [
    'pelvic',
    'incontinence',
    'postpartum',
    'pregnancy',
    'diastasis',
    'حوض',
    'قاع الحوض',
    'سلس البول',
    'ولادة',
    'حمل',
  ],
  vestibular: [
    'vertigo',
    'bppv',
    'dizziness',
    'balance',
    'vestibular',
    'motion sickness',
    'دوار',
    'دوخة',
    'اتزان',
    'توازن',
    'دهليز',
  ],
  hand: [
    'hand',
    'wrist',
    'finger',
    'carpal tunnel',
    'trigger finger',
    'tendon',
    'يد',
    'رسغ',
    'أصابع',
    'النفق الرسغي',
    'أوتار اليد',
  ],
};

const VALID_SPECIALTY_IDS = new Set<string>(Object.keys(SPECIALTY_LABELS));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_RE.test(value.trim());
}

export function isValidSpecialtyId(value: string): value is SpecialtyId {
  return VALID_SPECIALTY_IDS.has(value.trim());
}

/**
 * Matches a reported symptom or affected body area to relevant physiotherapy
 * specialties for navigation only (never a medical diagnosis).
 */
export function matchSpecialtiesForSymptom(symptomText: string): SpecialtyId[] {
  const normalized = symptomText.trim().toLowerCase();
  if (!normalized) return [];

  const matched = new Set<SpecialtyId>();
  for (const [specId, keywords] of Object.entries(SYMPTOM_KEYWORDS) as [
    SpecialtyId,
    string[],
  ][]) {
    if (keywords.some((kw) => normalized.includes(kw.toLowerCase()))) {
      matched.add(specId);
    }
  }

  for (const [specId, labels] of Object.entries(SPECIALTY_LABELS) as [
    SpecialtyId,
    { ar: string; en: string },
  ][]) {
    if (
      normalized.includes(labels.en.toLowerCase()) ||
      normalized.includes(labels.ar.toLowerCase())
    ) {
      matched.add(specId);
    }
  }

  return Array.from(matched);
}

export interface BotpressPublicDoctor {
  id: string;
  nameAr: string;
  nameEn: string;
  primarySpecialty: SpecialtyId;
  primarySpecialtyAr: string;
  primarySpecialtyEn: string;
  additionalSpecialties: SpecialtyId[];
  classification: Doctor['classification'];
  governorate: string;
  clinicAddress: Doctor['clinicAddress'];
  onlineAvailable: boolean;
  pricing: Doctor['pricing'];
  rating: number;
  reviewsCount: number;
  yearsOfExperience: number;
  supportedConditionsAr: string[];
  supportedConditionsEn: string[];
  bookingPageUrl: string;
  availability?: {
    hasActiveSchedule: boolean;
    physical: AvailableDaySlots[];
    online: AvailableDaySlots[];
  };
}

/**
 * Projects a verified Doctor into a strictly public Botpress payload.
 * Never includes private fields such as email or internal metadata.
 */
export function toBotpressPublicDoctor(
  doctor: Doctor,
  siteOrigin: string,
  availability?: {
    hasActiveSchedule: boolean;
    physical: AvailableDaySlots[];
    online: AvailableDaySlots[];
  }
): BotpressPublicDoctor {
  const specDef = SPECIALTY_LABELS[doctor.primarySpecialty];
  const cleanOrigin = siteOrigin.replace(/\/+$/, '');
  return {
    id: doctor.id,
    nameAr: doctor.nameAr,
    nameEn: doctor.nameEn,
    primarySpecialty: doctor.primarySpecialty,
    primarySpecialtyAr: specDef?.ar ?? doctor.primarySpecialty,
    primarySpecialtyEn: specDef?.en ?? doctor.primarySpecialty,
    additionalSpecialties: doctor.additionalSpecialties ?? [],
    classification: doctor.classification,
    governorate: doctor.governorate,
    clinicAddress: doctor.clinicAddress,
    onlineAvailable: doctor.onlineAvailable,
    pricing: doctor.pricing,
    rating: doctor.rating,
    reviewsCount: doctor.reviewsCount,
    yearsOfExperience: doctor.yearsOfExperience,
    supportedConditionsAr: doctor.supportedConditionsAr,
    supportedConditionsEn: doctor.supportedConditionsEn,
    bookingPageUrl: `${cleanOrigin}/doctors?specialty=${encodeURIComponent(doctor.primarySpecialty)}`,
    ...(availability ? { availability } : {}),
  };
}

export const BOTPRESS_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store, max-age=0',
};
