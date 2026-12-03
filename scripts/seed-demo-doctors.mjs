import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(path.join(process.cwd(), 'package.json'));
const { createClient } = require('@supabase/supabase-js');

/**
 * 9 diverse verified demo physiotherapists covering all 9 Raha-Tech specialties.
 * Uses clearly labeled `@demo.raha-tech.com` / `@raha-tech.com` emails and safe
 * placeholder Egyptian contact numbers (`+20100000010x`).
 * Completely idempotent: never duplicates or overwrites existing doctors/schedules.
 */
export const DEMO_DOCTORS = [
  {
    email: 'doctor.demo@raha-tech.com',
    nameAr: 'د. كريم عبد الرحمن الهواري',
    nameEn: 'Dr. Karim El-Hawary',
    phone: '+201000000101',
    whatsapp: '201000000101',
    age: 40,
    gender: 'male',
    governorate: 'cairo',
    clinicAddress: {
      address: 'القاهرة، المعادي، شارع 9',
      area: 'المعادي',
      street: 'شارع 9',
      details: 'مركز راحة للعلاج الطبيعي (حساب تجريبي)',
    },
    onlineAvailable: true,
    classification: 'general_specialized',
    primarySpecialty: 'orthopedic',
    additionalSpecialties: ['sports'],
    profilePhoto: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=400&auto=format&fit=crop&q=80',
    pricing: { inClinic: 450, online: 350, session: 400, followUp: 250 },
    rating: 4.9,
    reviewsCount: 32,
    yearsOfExperience: 14,
    aboutAr: 'استشاري العلاج الطبيعي وتأهيل إصابات العظام والعمود الفقري (ملف تجريبي).',
    aboutEn: 'Consultant Physiotherapist specializing in orthopedic and spine rehabilitation (Demo Profile).',
    supportedConditionsAr: ['آلام أسفل الظهر', 'خشونة الركبة', 'الانزلاق الغضروفي'],
    supportedConditionsEn: ['Lower back pain', 'Knee osteoarthritis', 'Herniated disc'],
    workingDays: [6, 0, 1, 2, 3, 4],
    physicalRange: ['16:00', '21:00'],
    onlineRange: ['16:00', '20:00'],
  },
  {
    email: 'neuro.demo@demo.raha-tech.com',
    nameAr: 'د. سارة محمود الشناوي',
    nameEn: 'Dr. Sara El-Shenawy',
    phone: '+201000000102',
    whatsapp: '201000000102',
    age: 37,
    gender: 'female',
    governorate: 'giza',
    clinicAddress: {
      address: 'الجيزة، الدقي، شارع التحرير',
      area: 'الدقي',
      street: 'شارع التحرير',
      details: 'برج الأطباء، الدور الرابع (حساب تجريبي)',
    },
    onlineAvailable: true,
    classification: 'specialized',
    primarySpecialty: 'neurological',
    additionalSpecialties: ['geriatric'],
    profilePhoto: 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?w=400&auto=format&fit=crop&q=80',
    pricing: { inClinic: 500, online: 350, session: 450, followUp: 250 },
    rating: 4.9,
    reviewsCount: 28,
    yearsOfExperience: 11,
    aboutAr: 'أخصائية التأهيل العصبي بعد الجلطات الدماغية وشلل العصب السابع (ملف تجريبي).',
    aboutEn: 'Neurological Rehabilitation Specialist for post-stroke recovery and Bell’s palsy (Demo Profile).',
    supportedConditionsAr: ['الجلطات الدماغية', 'شلل العصب السابع', 'التصلب المتعدد MS'],
    supportedConditionsEn: ['Stroke recovery', 'Bell’s palsy', 'Multiple Sclerosis'],
    workingDays: [6, 0, 1, 2, 3, 4],
    physicalRange: ['15:00', '20:00'],
    onlineRange: ['17:00', '21:00'],
  },
  {
    email: 'sports.demo@demo.raha-tech.com',
    nameAr: 'د. طارق حسام المنصوري',
    nameEn: 'Dr. Tarek El-Mansoury',
    phone: '+201000000103',
    whatsapp: '201000000103',
    age: 35,
    gender: 'male',
    governorate: 'cairo',
    clinicAddress: {
      address: 'القاهرة، مدينة نصر، شارع عباس العقاد',
      area: 'مدينة نصر',
      street: 'شارع عباس العقاد',
      details: 'مركز الأداء الرياضي والتأهيل (حساب تجريبي)',
    },
    onlineAvailable: true,
    classification: 'specialized',
    primarySpecialty: 'sports',
    additionalSpecialties: ['orthopedic'],
    profilePhoto: 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=400&auto=format&fit=crop&q=80',
    pricing: { inClinic: 550, online: 400, session: 500, followUp: 300 },
    rating: 4.8,
    reviewsCount: 41,
    yearsOfExperience: 10,
    aboutAr: 'أخصائي تأهيل إصابات الملاعب والرباط الصليبي والعودة للمنافسات (ملف تجريبي).',
    aboutEn: 'Sports Physiotherapist specializing in ACL rehabilitation and athletic recovery (Demo Profile).',
    supportedConditionsAr: ['تأهيل الرباط الصليبي ACL', 'تمزق الغضروف الهلالي', 'التواء الكاحل'],
    supportedConditionsEn: ['ACL rehabilitation', 'Meniscus tear', 'Ankle sprain'],
    workingDays: [6, 0, 1, 2, 3, 4],
    physicalRange: ['16:00', '21:00'],
    onlineRange: ['16:00', '20:00'],
  },
  {
    email: 'pediatric.demo@demo.raha-tech.com',
    nameAr: 'د. ندى خالد عبد العزيز',
    nameEn: 'Dr. Nada Abdel-Aziz',
    phone: '+201000000104',
    whatsapp: '201000000104',
    age: 34,
    gender: 'female',
    governorate: 'alexandria',
    clinicAddress: {
      address: 'الإسكندرية، سموحة، شارع فوزي معاذ',
      area: 'سموحة',
      street: 'شارع فوزي معاذ',
      details: 'عيادة تأهيل الأطفال (حساب تجريبي)',
    },
    onlineAvailable: true,
    classification: 'specialized',
    primarySpecialty: 'pediatric',
    additionalSpecialties: ['neurological'],
    profilePhoto: 'https://images.unsplash.com/photo-1594824476967-48c8b964273f?w=400&auto=format&fit=crop&q=80',
    pricing: { inClinic: 400, online: 300, session: 350, followUp: 200 },
    rating: 4.9,
    reviewsCount: 24,
    yearsOfExperience: 9,
    aboutAr: 'أخصائية العلاج الطبيعي للأطفال وتأخر النمو الحركي والشلل الدماغي (ملف تجريبي).',
    aboutEn: 'Pediatric Physiotherapist for motor developmental delay and cerebral palsy (Demo Profile).',
    supportedConditionsAr: ['تأخر النمو الحركي', 'الشلل الدماغي للأطفال', 'ملخ الولادة'],
    supportedConditionsEn: ['Motor developmental delay', 'Pediatric Cerebral Palsy', 'Erb’s Palsy'],
    workingDays: [6, 0, 1, 2, 3],
    physicalRange: ['14:00', '19:00'],
    onlineRange: ['16:00', '20:00'],
  },
  {
    email: 'geriatric.demo@demo.raha-tech.com',
    nameAr: 'د. أشرف مصطفى الجندي',
    nameEn: 'Dr. Ashraf El-Gendy',
    phone: '+201000000105',
    whatsapp: '201000000105',
    age: 46,
    gender: 'male',
    governorate: 'mansoura',
    clinicAddress: {
      address: 'المنصورة، حي الجامعة، شارع جيهان',
      area: 'حي الجامعة',
      street: 'شارع جيهان',
      details: 'مركز رعاية وتأهيل كبار السن (حساب تجريبي)',
    },
    onlineAvailable: true,
    classification: 'general_specialized',
    primarySpecialty: 'geriatric',
    additionalSpecialties: ['orthopedic'],
    profilePhoto: 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?w=400&auto=format&fit=crop&q=80',
    pricing: { inClinic: 380, online: 280, session: 350, followUp: 200 },
    rating: 4.8,
    reviewsCount: 19,
    yearsOfExperience: 18,
    aboutAr: 'استشاري تأهيل كبار السن وتحسين التوازن والوقاية من السقوط (ملف تجريبي).',
    aboutEn: 'Geriatric Rehabilitation Consultant for balance training and fall prevention (Demo Profile).',
    supportedConditionsAr: ['اضطرابات التوازن والسقوط', 'تأهيل ما بعد استبدال المفصل', 'خشونة المفاصل المتقدمة'],
    supportedConditionsEn: ['Balance & fall prevention', 'Post-joint replacement rehab', 'Advanced arthritis'],
    workingDays: [6, 0, 1, 2, 3, 4],
    physicalRange: ['16:00', '20:30'],
    onlineRange: ['16:00', '20:00'],
  },
  {
    email: 'cardio.demo@demo.raha-tech.com',
    nameAr: 'د. هاني سمير فؤاد',
    nameEn: 'Dr. Hany Fouad',
    phone: '+201000000106',
    whatsapp: '201000000106',
    age: 42,
    gender: 'male',
    governorate: 'cairo',
    clinicAddress: {
      address: 'القاهرة، مصر الجديدة، ميدان روكسي',
      area: 'مصر الجديدة',
      street: 'ميدان روكسي',
      details: 'مركز التأهيل القلبي والتنفسي (حساب تجريبي)',
    },
    onlineAvailable: true,
    classification: 'specialized',
    primarySpecialty: 'cardiopulmonary',
    additionalSpecialties: ['geriatric'],
    profilePhoto: 'https://images.unsplash.com/photo-1582750433449-648ed127bb54?w=400&auto=format&fit=crop&q=80',
    pricing: { inClinic: 480, online: 350, session: 420, followUp: 250 },
    rating: 4.7,
    reviewsCount: 17,
    yearsOfExperience: 15,
    aboutAr: 'أخصائي التأهيل القلبي والتنفسي وتمارين كفاءة الرئة بعد الجراحات (ملف تجريبي).',
    aboutEn: 'Cardiopulmonary Physiotherapist for post-cardiac surgery and pulmonary rehab (Demo Profile).',
    supportedConditionsAr: ['تأهيل ما بعد جراحات القلب المفتوح', 'الانسداد الرئوي المزمن COPD', 'تمارين توسيع الرئة'],
    supportedConditionsEn: ['Post-open heart rehab', 'COPD recovery', 'Lung expansion exercises'],
    workingDays: [6, 0, 1, 2, 3, 4],
    physicalRange: ['16:00', '20:00'],
    onlineRange: ['17:00', '21:00'],
  },
  {
    email: 'pelvic.demo@demo.raha-tech.com',
    nameAr: 'د. ياسمين عادل الشرقاوي',
    nameEn: 'Dr. Yasmine El-Sharkawy',
    phone: '+201000000107',
    whatsapp: '201000000107',
    age: 36,
    gender: 'female',
    governorate: 'giza',
    clinicAddress: {
      address: 'الجيزة، الشيخ زايد، المحور المركزي',
      area: 'الشيخ زايد',
      street: 'المحور المركزي',
      details: 'عيادة صحة المرأة والحوض (حساب تجريبي)',
    },
    onlineAvailable: true,
    classification: 'specialized',
    primarySpecialty: 'pelvic',
    additionalSpecialties: ['orthopedic'],
    profilePhoto: 'https://images.unsplash.com/photo-1651008376811-b90baee60c1f?w=400&auto=format&fit=crop&q=80',
    pricing: { inClinic: 500, online: 380, session: 450, followUp: 260 },
    rating: 4.9,
    reviewsCount: 30,
    yearsOfExperience: 11,
    aboutAr: 'أخصائية العلاج الطبيعي لصحة الحوض وتأهيل ما قبل وبعد الولادة (ملف تجريبي).',
    aboutEn: 'Pelvic Health Physiotherapist specializing in postpartum and pelvic floor rehab (Demo Profile).',
    supportedConditionsAr: ['ضعف عضلات قاع الحوض بعد الولادة', 'سلس البول الإجهادي', 'انفصال العضلات البطنية'],
    supportedConditionsEn: ['Postpartum pelvic floor weakness', 'Stress urinary incontinence', 'Diastasis recti'],
    workingDays: [6, 0, 1, 2, 3, 4],
    physicalRange: ['15:00', '20:00'],
    onlineRange: ['16:00', '20:00'],
  },
  {
    email: 'vestibular.demo@demo.raha-tech.com',
    nameAr: 'د. مروة سامي الدسوقي',
    nameEn: 'Dr. Marwa El-Desouky',
    phone: '+201000000108',
    whatsapp: '201000000108',
    age: 38,
    gender: 'female',
    governorate: 'alexandria',
    clinicAddress: {
      address: 'الإسكندرية، سيدي جابر، طريق الحرية',
      area: 'سيدي جابر',
      street: 'طريق الحرية',
      details: 'مركز الاتزان والتأهيل الدهليزي (حساب تجريبي)',
    },
    onlineAvailable: true,
    classification: 'specialized',
    primarySpecialty: 'vestibular',
    additionalSpecialties: ['neurological'],
    profilePhoto: 'https://images.unsplash.com/photo-1614608682850-e0d6ed316d47?w=400&auto=format&fit=crop&q=80',
    pricing: { inClinic: 420, online: 320, session: 380, followUp: 220 },
    rating: 4.8,
    reviewsCount: 21,
    yearsOfExperience: 12,
    aboutAr: 'أخصائية التأهيل الدهليزي وعلاج الدوار الموضعي الحركي واضطرابات التوازن (ملف تجريبي).',
    aboutEn: 'Vestibular Rehabilitation Specialist for BPPV vertigo and balance disorders (Demo Profile).',
    supportedConditionsAr: ['الدوار الموضعي الحركي BPPV', 'الدوخة وعدم الاتزان المزمن', 'التهاب العصب الدهليزي'],
    supportedConditionsEn: ['BPPV vertigo', 'Chronic disequilibrium', 'Vestibular neuritis'],
    workingDays: [6, 0, 1, 2, 3, 4],
    physicalRange: ['16:00', '20:30'],
    onlineRange: ['16:00', '20:00'],
  },
  {
    email: 'hand.demo@demo.raha-tech.com',
    nameAr: 'د. عمر نبيل السعدني',
    nameEn: 'Dr. Omar El-Saadany',
    phone: '+201000000109',
    whatsapp: '201000000109',
    age: 39,
    gender: 'male',
    governorate: 'gharbia',
    clinicAddress: {
      address: 'طنطا، شارع البحر، برج النخبة الطبي',
      area: 'شارع البحر',
      street: 'برج النخبة الطبي',
      details: 'الدور الخامس — عيادة تأهيل اليد (حساب تجريبي)',
    },
    onlineAvailable: true,
    classification: 'specialized',
    primarySpecialty: 'hand',
    additionalSpecialties: ['orthopedic'],
    profilePhoto: 'https://images.unsplash.com/photo-1622902046580-2b47f47f5471?w=400&auto=format&fit=crop&q=80',
    pricing: { inClinic: 360, online: 260, session: 320, followUp: 180 },
    rating: 4.8,
    reviewsCount: 16,
    yearsOfExperience: 13,
    aboutAr: 'أخصائي تأهيل اليد والأطراف العلوية ومتلازمة النفق الرسغي وإصابات الأوتار (ملف تجريبي).',
    aboutEn: 'Hand & Upper Limb Physiotherapist for carpal tunnel and tendon repair rehab (Demo Profile).',
    supportedConditionsAr: ['متلازمة النفق الرسغي CTS', 'إصابات أوتار اليد والرسغ', 'الإصبع الزنادي'],
    supportedConditionsEn: ['Carpal tunnel syndrome', 'Tendon lacerations & repairs', 'Trigger finger'],
    workingDays: [6, 0, 1, 2, 3, 4],
    physicalRange: ['16:00', '21:00'],
    onlineRange: ['17:00', '20:30'],
  },
];

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), '.env.local');
  const env = { ...process.env };
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '');
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i).trim();
      let v = t.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (!env[k]) env[k] = v;
    }
  }
  return env;
}

function randomPassword() {
  return `Demo!${crypto.randomBytes(10).toString('hex')}`;
}

export async function seedDemoDoctors(adminClient) {
  const { data: listed, error: listErr } = await adminClient.auth.admin.listUsers({
    perPage: 500,
  });
  if (listErr) throw listErr;
  const authByEmail = new Map(
    (listed.users ?? []).map((u) => [String(u.email ?? '').toLowerCase(), u])
  );

  let doctorsCreated = 0;
  let doctorsExisting = 0;
  let schedulesSeeded = 0;
  let schedulesExisting = 0;

  for (const doc of DEMO_DOCTORS) {
    const email = doc.email.toLowerCase();
    let uid = authByEmail.get(email)?.id;

    if (!uid) {
      const { data: created, error: cErr } = await adminClient.auth.admin.createUser({
        email,
        password: randomPassword(),
        email_confirm: true,
        user_metadata: {
          role: 'doctor',
          full_name: doc.nameAr,
          phone: doc.phone,
          is_demo_seed: true,
        },
      });
      if (cErr || !created?.user?.id) {
        throw new Error(`Failed creating auth user ${email}: ${cErr?.message}`);
      }
      uid = created.user.id;
    }

    // Ensure profile exists (never overwrite existing profile)
    const { data: existingProf } = await adminClient
      .from('profiles')
      .select('id')
      .eq('id', uid)
      .maybeSingle();

    if (!existingProf) {
      const { error: pErr } = await adminClient.from('profiles').insert({
        id: uid,
        role: 'doctor',
        full_name: doc.nameAr,
        email,
        phone: doc.phone,
      });
      if (pErr) throw pErr;
    }

    // Ensure doctor row exists (never overwrite existing real doctor record)
    const { data: existingDoc } = await adminClient
      .from('doctors')
      .select('id')
      .eq('id', uid)
      .maybeSingle();

    if (!existingDoc) {
      const { error: dErr } = await adminClient.from('doctors').insert({
        id: uid,
        name_ar: doc.nameAr,
        name_en: doc.nameEn,
        email,
        phone: doc.phone,
        whatsapp: doc.whatsapp,
        age: doc.age,
        gender: doc.gender,
        governorate: doc.governorate,
        clinic_address: doc.clinicAddress,
        online_available: doc.onlineAvailable,
        classification: doc.classification,
        primary_specialty: doc.primarySpecialty,
        additional_specialties: doc.additionalSpecialties,
        profile_photo: doc.profilePhoto,
        pricing: doc.pricing,
        rating: doc.rating,
        reviews_count: doc.reviewsCount,
        years_of_experience: doc.yearsOfExperience,
        about_ar: doc.aboutAr,
        about_en: doc.aboutEn,
        supported_conditions_ar: doc.supportedConditionsAr,
        supported_conditions_en: doc.supportedConditionsEn,
        is_verified_admin: true,
      });
      if (dErr) throw dErr;
      doctorsCreated++;
    } else {
      doctorsExisting++;
    }

    // Seed active Online & Offline schedules ONLY if doctor has 0 existing rules
    const { count: ruleCount } = await adminClient
      .from('doctor_availability_rules')
      .select('*', { count: 'exact', head: true })
      .eq('doctor_id', uid);

    if ((ruleCount ?? 0) === 0) {
      const rulesToInsert = [];
      for (const dayOfWeek of doc.workingDays) {
        rulesToInsert.push({
          doctor_id: uid,
          appointment_type: 'physical',
          day_of_week: dayOfWeek,
          start_time: doc.physicalRange[0],
          end_time: doc.physicalRange[1],
          slot_duration_minutes: 30,
          is_active: true,
          is_default_draft: false,
        });
        if (doc.onlineAvailable) {
          rulesToInsert.push({
            doctor_id: uid,
            appointment_type: 'online',
            day_of_week: dayOfWeek,
            start_time: doc.onlineRange[0],
            end_time: doc.onlineRange[1],
            slot_duration_minutes: 30,
            is_active: true,
            is_default_draft: false,
          });
        }
      }
      const { error: rErr } = await adminClient
        .from('doctor_availability_rules')
        .insert(rulesToInsert);
      if (rErr) throw rErr;
      schedulesSeeded++;
    } else {
      schedulesExisting++;
    }
  }

  return {
    totalConfigured: DEMO_DOCTORS.length,
    doctorsCreated,
    doctorsExisting,
    schedulesSeeded,
    schedulesExisting,
  };
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (isDirectRun) {
  const env = loadEnvLocal();
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
    process.exitCode = 1;
  } else {
    const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const summary = await seedDemoDoctors(client);
    console.log(JSON.stringify(summary, null, 2));
  }
}
