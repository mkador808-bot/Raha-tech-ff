/**
 * Raha تك - Clinical Rehabilitation RAG Architecture Foundation
 * Prepares integration boundaries for Phase 2:
 * - Evidence-based Physiotherapy Knowledge Base (Cochrane, APTA, WCPT guidelines)
 * - Safe Medical Guardrails (Never prescribe, strictly assist doctor)
 * - Preliminary report summarization embeddings
 */

export interface ClinicalProtocolGuideline {
  conditionId: string;
  specialtyId: string;
  recommendedRomTrajectory: string;
  contraindications: string[];
  safeExerciseProgressions: string[];
  clinicalCitation: string;
}

export const CLINICAL_PROTOCOLS: Record<string, ClinicalProtocolGuideline> = {
  lumbar_disc_herniation: {
    conditionId: 'lumbar_disc_herniation',
    specialtyId: 'orthopedic',
    recommendedRomTrajectory: 'Initial flexion avoidance; prioritize neutral spine extension & core stabilization.',
    contraindications: [
      'High-velocity spinal rotation under axial load',
      'Loaded deep forward flexion',
      'Ballistic stretching during acute radicular pain',
    ],
    safeExerciseProgressions: [
      'Pelvic tilts & abdominal bracing',
      'Bird-Dog & quadruped lumbar stabilization',
      'Prone on elbows / McKenzie progressive extension',
    ],
    clinicalCitation: 'Clinical Practice Guidelines Linked to the ICF: Low Back Pain (JOSPT)',
  },
  acl_reconstruction: {
    conditionId: 'acl_reconstruction',
    specialtyId: 'sports',
    recommendedRomTrajectory: 'Week 1-2: Full passive extension (0°), flexion to 90°. Week 6+: Flexion to 120-135°.',
    contraindications: [
      'Open kinetic chain knee extension (40°-0°) in early phase',
      'Uncontrolled pivoting or cutting drills before quadriceps symmetry index > 90%',
    ],
    safeExerciseProgressions: [
      'Quad sets & patellar mobilizations',
      'Straight leg raises in neutral',
      'Closed-kinetic chain shallow squats & mini-leg presses',
    ],
    clinicalCitation: 'Rehabilitation Protocol for ACL Reconstruction: MOON Knee Group Consensus',
  },
};

/**
 * Validates generated content against strict medical safety rules:
 * - AI must never independently diagnose
 * - AI must never independently prescribe
 * - AI must flag all communications as requiring treating physiotherapist approval
 */
export function enforceMedicalSafetyGuardrails(content: string): {
  isSafe: boolean;
  sanitizedContent: string;
  warningNotice: string;
} {
  const containsUnauthorizedPrescription = /أصف لك دواء|تناول عقار|prescribe medication/i.test(content);
  const containsDefinitiveDiagnosis = /أنت مصاب نهائياً بـ|definitive diagnosis confirms/i.test(content);

  let sanitized = content;
  if (containsUnauthorizedPrescription || containsDefinitiveDiagnosis) {
    sanitized = sanitized
      .replace(/أصف لك دواء|prescribe medication/gi, '[توجيه طبي محذوف - يتطلب استشارة الطبيب المعالج]')
      .replace(/تشخيص نهائي|definitive diagnosis/gi, '[تحليل أولي استرشادي يتطلب مراجعة الطبيب]');
  }

  return {
    isSafe: !containsUnauthorizedPrescription && !containsDefinitiveDiagnosis,
    sanitizedContent: sanitized,
    warningNotice:
      'Strict Medical Safety: Content is preliminary and strictly subject to treating physiotherapist review and confirmation.',
  };
}
