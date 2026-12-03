import { SpecialtyId } from '@/lib/types';

export interface SpecialtyDefinition {
  id: SpecialtyId;
  nameAr: string;
  nameEn: string;
  shortDescAr: string;
  shortDescEn: string;
  iconName: string;
  commonConditionsAr: string[];
  commonConditionsEn: string[];
}

export const SPECIALTIES: SpecialtyDefinition[] = [
  {
    id: 'orthopedic',
    nameAr: 'عظام ومفاصل',
    nameEn: 'Orthopedic Rehabilitation',
    shortDescAr: 'تأهيل آلام الظهر، الرقبة، خشونة الركبة، والكسور وجراحات العظام',
    shortDescEn: 'Rehabilitation for back & neck pain, knee osteoarthritis, fractures & joint surgeries',
    iconName: 'Bone',
    commonConditionsAr: ['آلام أسفل الظهر', 'خشونة الركبة', 'الانزلاق الغضروفي', 'تأهيل ما بعد الكسور', 'آلام الكتف والتجمد'],
    commonConditionsEn: ['Lower back pain', 'Knee osteoarthritis', 'Herniated disc', 'Post-fracture rehab', 'Frozen shoulder'],
  },
  {
    id: 'neurological',
    nameAr: 'أعصاب',
    nameEn: 'Neurological Rehabilitation',
    shortDescAr: 'إعادة التأهيل بعد السكتات الدماغية، التصلب المتعدد، وشلل العصب السابع',
    shortDescEn: 'Rehab for stroke recovery, Multiple Sclerosis (MS), Bell\'s palsy & Parkinson\'s',
    iconName: 'Brain',
    commonConditionsAr: ['الجلطات الدماغية', 'شلل العصب السابع', 'التصلب المتعدد MS', 'الشلل الرعاش باركنسون', 'اعتلال الأعصاب الطرفية'],
    commonConditionsEn: ['Stroke recovery', 'Bell\'s palsy', 'Multiple Sclerosis', 'Parkinson\'s disease', 'Peripheral neuropathy'],
  },
  {
    id: 'sports',
    nameAr: 'إصابات الملاعب والرياضيين',
    nameEn: 'Sports Rehabilitation',
    shortDescAr: 'تأهيل الرباط الصليبي، التمزقات العضلية، والعودة الآمنة للمنافسات',
    shortDescEn: 'ACL rehabilitation, muscle tears, sprains, and safe return to sports competition',
    iconName: 'Activity',
    commonConditionsAr: ['تأهيل الرباط الصليبي ACL', 'تمزق الغضروف الهلالي', 'التواء الكاحل', 'تمزق العضلة الخلفية', 'إصابات وتر أكيلس'],
    commonConditionsEn: ['ACL rehabilitation', 'Meniscus tear', 'Ankle sprain', 'Hamstring strain', 'Achilles tendon injury'],
  },
  {
    id: 'pediatric',
    nameAr: 'علاج طبيعي أطفال',
    nameEn: 'Pediatric Rehabilitation',
    shortDescAr: 'تأخر النمو الحركي، الشلل الدماغي، وتشوهات القوام عند الأطفال',
    shortDescEn: 'Motor development delay, Cerebral Palsy, torticollis & postural pediatric issues',
    iconName: 'Baby',
    commonConditionsAr: ['تأخر النمو الحركي', 'الشلل الدماغي للأطفال', 'ملخ الولادة Erb\'s Palsy', 'القدم المسطحة وتشوهات المشي', 'التواء الرقبة الخلقي'],
    commonConditionsEn: ['Motor developmental delay', 'Pediatric Cerebral Palsy', 'Erb\'s Palsy', 'Flat feet & gait disorders', 'Congenital muscular torticollis'],
  },
  {
    id: 'geriatric',
    nameAr: 'علاج طبيعي مسنين',
    nameEn: 'Geriatric Rehabilitation',
    shortDescAr: 'تحسين التوازن الحركي، الوقاية من السقوط، وتأهيل الحركة لكبار السن',
    shortDescEn: 'Fall prevention, mobility maintenance, balance training & independence for elderly patients',
    iconName: 'Users',
    commonConditionsAr: ['اضطرابات التوازن والسقوط', 'ضعف العضلات المرتبط بالتقدم في العمر', 'خشونة المفاصل المتقدمة', 'تأهيل ما بعد استبدال المفصل', 'صعوبات الحركة والمشي'],
    commonConditionsEn: ['Balance & fall prevention', 'Sarcopenia & age-related weakness', 'Advanced arthritis', 'Post-joint replacement rehab', 'Mobility & gait assistance'],
  },
  {
    id: 'cardiopulmonary',
    nameAr: 'علاج طبيعي قلب وتنفس',
    nameEn: 'Cardiopulmonary Rehabilitation',
    shortDescAr: 'تحسين كفاءة التنفس، تأهيل ما بعد جراحات القلب المفتوح والأمراض الصدرية',
    shortDescEn: 'Breathing optimization, post-open-heart surgery recovery & pulmonary rehabilitation',
    iconName: 'HeartPulse',
    commonConditionsAr: ['تأهيل ما بعد جراحات القلب المفتوح', 'الانسداد الرئوي المزمن COPD', 'الربو ومشاكل الشعب الهوائية', 'متلازمة ما بعد كوفيد-19', 'تمارين توسيع الرئة'],
    commonConditionsEn: ['Post-open heart rehab', 'COPD recovery', 'Chronic asthma', 'Post-COVID respiratory recovery', 'Lung expansion exercises'],
  },
  {
    id: 'pelvic',
    nameAr: 'صحة الحوض',
    nameEn: 'Pelvic Health Rehabilitation',
    shortDescAr: 'تقوية عضلات قاع الحوض، تأهيل ما قبل وبعد الولادة، وسلس البول',
    shortDescEn: 'Pelvic floor muscle training, pre/post-natal recovery & urinary incontinence therapy',
    iconName: 'ShieldPlus',
    commonConditionsAr: ['سلس البول الإجهادي', 'ضعف عضلات قاع الحوض بعد الولادة', 'آلام الحوض المزمنة', 'انفصال العضلات المستقيمة البطنية', 'تأهيل الحمل والولادة'],
    commonConditionsEn: ['Stress urinary incontinence', 'Postpartum pelvic floor weakness', 'Chronic pelvic pain', 'Diastasis recti', 'Pregnancy & delivery rehab'],
  },
  {
    id: 'vestibular',
    nameAr: 'اتزان ودهليز',
    nameEn: 'Vestibular Rehabilitation',
    shortDescAr: 'علاج الدوار الموضعي الحركي BPPV، والدوخة المزمنة، واختلال التوازن الدهليزي',
    shortDescEn: 'Therapy for BPPV vertigo, chronic dizziness, unsteadiness & vestibular labyrinth disorders',
    iconName: 'Compass',
    commonConditionsAr: ['الدوار الموضعي الحركي BPPV', 'التهاب العصب الدهليزي', 'الدوخة وعدم الاتزان المزمن', 'دوار الحركة', 'تأهيل التوازن البصري الحركي'],
    commonConditionsEn: ['BPPV vertigo', 'Vestibular neuritis', 'Chronic disequilibrium', 'Motion sickness', 'Vestibulo-ocular reflex rehab'],
  },
  {
    id: 'hand',
    nameAr: 'علاج طبيعي اليد والأطراف العلوية',
    nameEn: 'Hand Rehabilitation',
    shortDescAr: 'متلازمة النفق الرسغي، إصابات الأوتار والأصابع، وجراحات اليد الميكروسكوبية',
    shortDescEn: 'Carpal tunnel syndrome, tendon & finger injuries, micro-surgical hand rehabilitation',
    iconName: 'Hand',
    commonConditionsAr: ['متلازمة النفق الرسغي CTS', 'إصابات أوتار اليد والرسغ', 'الإصبع الزنادي Trigger Finger', 'تأهيل ما بعد جراحة اليد', 'التهاب أوتار دي كورفان'],
    commonConditionsEn: ['Carpal tunnel syndrome', 'Tendon lacerations & repairs', 'Trigger finger', 'Post-hand surgery rehab', 'De Quervain\'s tenosynovitis'],
  },
];

export const GOVERNORATES = [
  { id: 'cairo', nameAr: 'القاهرة', nameEn: 'Cairo' },
  { id: 'giza', nameAr: 'الجيزة', nameEn: 'Giza' },
  { id: 'alexandria', nameAr: 'الإسكندرية', nameEn: 'Alexandria' },
  { id: 'aswan', nameAr: 'أسوان', nameEn: 'Aswan' },
  { id: 'luxor', nameAr: 'الأقصر', nameEn: 'Luxor' },
  { id: 'mansoura', nameAr: 'الدقهلية (المنصورة)', nameEn: 'Dakahlia (Mansoura)' },
  { id: 'sharqia', nameAr: 'الشرقية (الزقازيق)', nameEn: 'Sharqia (Zagazig)' },
  { id: 'gharbia', nameAr: 'الغربية (طنطا)', nameEn: 'Gharbia (Tanta)' },
  { id: 'assiut', nameAr: 'أسيوط', nameEn: 'Assiut' },
  { id: 'sohag', nameAr: 'سوهاج', nameEn: 'Sohag' },
  { id: 'qena', nameAr: 'قنا', nameEn: 'Qena' },
  { id: 'ismailia', nameAr: 'الإسماعيلية', nameEn: 'Ismailia' },
  { id: 'portsaid', nameAr: 'بورسعيد', nameEn: 'Port Said' },
  { id: 'suez', nameAr: 'السويس', nameEn: 'Suez' },
  { id: 'redsea', nameAr: 'البحر الأحمر (الغردقة)', nameEn: 'Red Sea (Hurghada)' },
];
