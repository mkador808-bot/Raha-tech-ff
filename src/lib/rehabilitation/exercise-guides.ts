/**
 * Visual Guide & Camera Setup Metadata for the 4 Dedicated AI Physiotherapy Exercises.
 *
 * Guided directly by the reference images provided for each exercise.
 */

export interface CoreExerciseGuide {
  number: number;
  id: string;
  aliases: string[];
  nameEn: string;
  nameAr: string;
  cameraBadgeEn: string;
  cameraBadgeAr: string;
  targetSummaryEn: string;
  targetSummaryAr: string;
  setupEn: string;
  setupAr: string;
  referenceImageUrl?: string;
  stepsEn: {
    start: string;
    movement: string;
    finish: string;
  };
  stepsAr: {
    start: string;
    movement: string;
    finish: string;
  };
}

export const CORE_AI_EXERCISE_GUIDES: CoreExerciseGuide[] = [
  {
    number: 1,
    id: 'wall_push_ups',
    aliases: ['wall_push_ups', 'wall_pushups', 'WALL_PUSHUPS'],
    nameEn: 'Wall Push-Ups',
    nameAr: 'تمارين الضغط على الحائط',
    cameraBadgeEn: 'Side Profile',
    cameraBadgeAr: 'زاوية جانبية',
    targetSummaryEn: '85–110° Peak / > 155° Start',
    targetSummaryAr: 'الذروة 85–110° / البداية > 155°',
    setupEn: 'Place camera to your side showing shoulders, elbows, wrists, hips, and ankles.',
    setupAr: 'ضع الكاميرا إلى جانبك لإظهار الكتفين والمرفقين والوركين والكاحلين.',
    stepsEn: {
      start: 'Stand in a straight line with arms extended (> 155°).',
      movement: 'Bend elbows slowly to 85–110° while keeping back & hips straight.',
      finish: 'Press smoothly back to full arm extension.',
    },
    stepsAr: {
      start: 'قف بخط مستقيم والذراعان ممدودتان (> 155°).',
      movement: 'اثنِ المرفقين ببطء إلى 85–110° مع إبقاء الظهر والوركين مستقيمين.',
      finish: 'ادفع بسلاسة للعودة لمد الذراعين بالكامل.',
    },
  },
  {
    number: 2,
    id: 'shoulder_abduction',
    aliases: ['shoulder_abduction', 'SHOULDER_ABDUCTION'],
    nameEn: 'Shoulder Abduction',
    nameAr: 'إبعاد الكتف الجانبي',
    cameraBadgeEn: 'Front View',
    cameraBadgeAr: 'زاوية أمامية',
    targetSummaryEn: '80–105° Peak / < 25° Start',
    targetSummaryAr: 'الذروة 80–105° / البداية < 25°',
    setupEn: 'Face the camera directly with full arm span visible.',
    setupAr: 'واجه الكاميرا مباشرة مع ظهور امتداد الذراعين بالكامل.',
    stepsEn: {
      start: 'Stand upright with both arms relaxed at your sides (< 25°).',
      movement: 'Raise both straight arms smoothly out to your prescribed target height.',
      finish: 'Lower both arms evenly back to your sides.',
    },
    stepsAr: {
      start: 'قف معتدلاً مع إرخاء الذراعين بجانب الجسم (< 25°).',
      movement: 'ارفع الذراعين مستقيمتين بسلاسة حتى الارتفاع الموصوف.',
      finish: 'اخفض الذراعين بالتساوي للعودة للبداية.',
    },
  },
  {
    number: 3,
    id: 'standing_march',
    aliases: ['standing_march', 'STANDING_MARCH'],
    nameEn: 'Standing March',
    nameAr: 'المشي في المكان واقفاً',
    cameraBadgeEn: 'Front / 45° View',
    cameraBadgeAr: 'زاوية أمامية / 45°',
    targetSummaryEn: '85–110° Knee Raise / ≥ 160° Stand',
    targetSummaryAr: 'رفع الركبة 85–110° / الوقوف ≥ 160°',
    setupEn: 'Stand facing front or at a 45° angle with shoulders, hips, and knees visible.',
    setupAr: 'قف مواجهاً للكاميرا أو بزاوية 45° مع وضوح الكتفين والوركين والركبتين.',
    stepsEn: {
      start: 'Stand tall with torso upright and both hips extended.',
      movement: 'Lift one knee toward hip level (85–110°) without leaning.',
      finish: 'Return your foot slowly to standing before alternating legs.',
    },
    stepsAr: {
      start: 'قف معتدلاً مع استقامة الجذع ومفصل الورك.',
      movement: 'ارفع إحدى الركبتين نحو مستوى الورك (85–110°) دون ميل الجذع.',
      finish: 'أعد قدمك ببطء للأرض قبل التبديل للقدم الأخرى.',
    },
  },
  {
    number: 4,
    id: 'ELBOW_EXTENSION',
    aliases: ['ELBOW_EXTENSION', 'elbow_extension'],
    nameEn: 'Elbow Extension',
    nameAr: 'تمديد مفصل المرفق',
    cameraBadgeEn: 'Front / 3-4 View',
    cameraBadgeAr: 'زاوية أمامية / 3-4',
    targetSummaryEn: '< 65° Peak / > 155° Start',
    targetSummaryAr: 'الذروة < 65° / البداية > 155°',
    setupEn: 'Stand in a Front or 3-4 view with your shoulder, elbow, wrist, and hip clearly visible.',
    setupAr: 'قف بزاوية أمامية أو ثلاثية الأرباع مع وضوح الكتف والمرفق والمعصم والورك.',
    referenceImageUrl: '/images/exercises/elbow-extension-guide.png',
    stepsEn: {
      start: 'Stand upright with arms straight down at your sides (> 155°) and shoulders relaxed.',
      movement: 'Flex forearm up toward your shoulder (< 65°) while keeping the upper arm steady, then extend downward with control.',
      finish: 'Return smoothly to full downward extension (> 155°) without shrugging your shoulder.',
    },
    stepsAr: {
      start: 'قف معتدلاً والذراعان ممدودتان لأسفل (> 155°) مع إرخاء الكتفين.',
      movement: 'اثنِ الساعد للأعلى نحو الكتف (< 65°) مع تثبيت العضد، ثم مدّه لأسفل بتحكم.',
      finish: 'عد بسلاسة لوضع التمديد الكامل لأسفل (> 155°) دون رفع الكتف.',
    },
  },
];

export function findCoreExerciseGuide(canonicalId?: string | null): CoreExerciseGuide | null {
  if (!canonicalId) return null;
  const lower = canonicalId.trim().toLowerCase();
  return (
    CORE_AI_EXERCISE_GUIDES.find((g) => g.aliases.some((a) => a.toLowerCase() === lower)) ?? null
  );
}
