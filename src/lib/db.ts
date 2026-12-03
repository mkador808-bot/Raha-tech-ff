import {
  Doctor,
  Patient,
  Booking,
  ExercisePrescription,
  RomProgressPoint,
  MedicalReportRecord,
  PostSessionFeedback,
  VerificationDocument,
} from './types';
import { INITIAL_DOCTORS } from '@/data/mockDoctors';

// Persistent in-memory global cache across server requests
interface GlobalDatabase {
  doctors: Doctor[];
  patients: Patient[];
  bookings: Booking[];
  exercises: ExercisePrescription[];
  romPoints: Record<string, RomProgressPoint[]>;
  reports: MedicalReportRecord[];
  feedbacks: PostSessionFeedback[];
}

declare global {
  // eslint-disable-next-line no-var
  var __raha_db: GlobalDatabase | undefined;
}

function getDatabase(): GlobalDatabase {
  if (!global.__raha_db) {
    const initialPatient: Patient = {
      id: 'patient-demo-1',
      name: 'محمود أحمد عثمان',
      email: 'patient@raha-tech.com',
      phone: '+201005544332',
      age: 38,
      gender: 'male',
      governorate: 'aswan',
      medicalConditions: ['آلام أسفل الظهر', 'انزلاق غضروفي قطني L4-L5'],
      createdAt: new Date().toISOString(),
    };

    const initialBooking: Booking = {
      id: 'booking-seed-1',
      bookingNumber: 'RAHA-782194',
      patientId: initialPatient.id,
      patientName: initialPatient.name,
      patientPhone: initialPatient.phone,
      doctorId: 'doc-1',
      doctorName: 'د. كريم عبد الرحمن الهواري',
      appointmentType: 'physical',
      date: '2026-12-05',
      timeSlot: '05:30 PM',
      price: 450,
      status: 'approved', // already approved so workspace is live!
      complaintSummary: 'أعاني من آلام مبرحة أسفل الظهر تمتد للساق اليمنى منذ 3 أسابيع بعد رفع حمل ثقيل',
      specialtyId: 'orthopedic',
      createdAt: '2026-11-28T14:30:00Z',
      doctorNotes: 'كشف أولي بالعيادة: اشتباه انزلاق غضروفي L4-L5، المتابعة مستمرة أونلاين عبر المنصة.',
    };

    const initialExercises: ExercisePrescription[] = [
      {
        id: 'ex-1',
        bookingId: initialBooking.id,
        titleAr: 'تمرين إمالة الحوض لتخفيف الضغط القطني',
        titleEn: 'Pelvic Tilt Lumbar Decompression Exercise',
        targetArea: 'أسفل الظهر وعضلات الجذع العميقة',
        targetJoint: 'الفقرات القطنية والحوض',
        repetitions: 10,
        sets: 3,
        frequency: 'مرتين يومياً صباحاً ومساءً',
        instructionStepsAr: [
          'الاستلقاء على الظهر مع ثني الركبتين ووضع باطن القدمين مستوياً على الأرض',
          'شد عضلات البطن للداخل والضغط بأسفل الظهر برفق نحو الأرضية',
          'الثبات في هذه الوضعية لمدة 5 ثوانٍ مع التنفس المنتظم',
          'الاسترخاء والعودة لنقطة البداية ببطء',
          'تكرار الحركة 10 مرات متتالية',
        ],
        instructionStepsEn: [
          'Lie flat on your back with knees bent and feet flat on the floor',
          'Engage abdominal muscles and flatten lower back gently against the surface',
          'Hold the position for 5 seconds while breathing smoothly',
          'Release and slowly return to starting position',
          'Repeat for 10 controlled repetitions',
        ],
        imageUrls: [
          'https://images.unsplash.com/photo-1518611012118-696072aa579a?w=400&auto=format&fit=crop&q=80',
          'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?w=400&auto=format&fit=crop&q=80',
          'https://images.unsplash.com/photo-1506126613408-eca07ce68773?w=400&auto=format&fit=crop&q=80',
          'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=400&auto=format&fit=crop&q=80',
          'https://images.unsplash.com/photo-1599447421416-3414500d18a5?w=400&auto=format&fit=crop&q=80',
        ],
        targetRomAngle: 45,
        cautionNotesAr: 'توقف فوراً إذا شعرت بزيادة الألم أو تنميل مفاجئ أسفل الساق.',
        cautionNotesEn: 'Stop immediately if pain intensifies or numbness radiates down the leg.',
        createdAt: '2026-11-29T10:00:00Z',
      },
      {
        id: 'ex-2',
        bookingId: initialBooking.id,
        titleAr: 'تمرين جسر الحوض لتقوية عضلات الألوية والظهر',
        titleEn: 'Glute Bridge for Lumbo-Pelvic Stability',
        targetArea: 'عضلات الألوية وأوتار الركبة وأسفل الظهر',
        targetJoint: 'مفصل الفخذ والعمود الفقري القطني',
        repetitions: 12,
        sets: 3,
        frequency: 'يوم بعد يوم',
        instructionStepsAr: [
          'الاستلقاء على الظهر وثني الركبتين مع مباعدة القدمين بعرض الكتفين',
          'الضغط على الكعبين ورفع الحوض لأعلى حتى يشكل الجسم خطاً مستقيماً من الركبتين إلى الكتفين',
          'عصر عضلات الألوية في القمة لمدة 3 ثوانٍ دون تقويس الظهر بشكل مفرط',
          'النزول لأسفل ببطء وتحكم',
        ],
        instructionStepsEn: [
          'Lie on your back, knees bent, feet hip-width apart',
          'Drive through your heels to lift hips until knees, hips, and shoulders form a straight line',
          'Squeeze glutes at top for 3 seconds without overextending lower back',
          'Lower down with control',
        ],
        imageUrls: [
          'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?w=400&auto=format&fit=crop&q=80',
          'https://images.unsplash.com/photo-1518611012118-696072aa579a?w=400&auto=format&fit=crop&q=80',
          'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=400&auto=format&fit=crop&q=80',
          'https://images.unsplash.com/photo-1506126613408-eca07ce68773?w=400&auto=format&fit=crop&q=80',
          'https://images.unsplash.com/photo-1599447421416-3414500d18a5?w=400&auto=format&fit=crop&q=80',
        ],
        targetRomAngle: 60,
        cautionNotesAr: 'تجنب رفع الحوض أعلى من مستوى الصدر لمنع الضغط الزائد على الفقرات القطنية.',
        cautionNotesEn: 'Avoid overarching lower back beyond chest level.',
        createdAt: '2026-11-29T10:05:00Z',
      },
    ];

    const initialRom: RomProgressPoint[] = [
      { date: '2026-11-20', sessionNumber: 1, measuredAngle: 25, targetAngle: 75, jointName: 'ثني الجذع القطني (Lumbar Flexion)' },
      { date: '2026-11-23', sessionNumber: 2, measuredAngle: 35, targetAngle: 75, jointName: 'ثني الجذع القطني (Lumbar Flexion)' },
      { date: '2026-11-26', sessionNumber: 3, measuredAngle: 48, targetAngle: 75, jointName: 'ثني الجذع القطني (Lumbar Flexion)' },
      { date: '2026-11-29', sessionNumber: 4, measuredAngle: 62, targetAngle: 75, jointName: 'ثني الجذع القطني (Lumbar Flexion)' },
    ];

    const initialReports: MedicalReportRecord[] = [
      {
        id: 'rep-1',
        bookingId: initialBooking.id,
        patientId: initialPatient.id,
        doctorId: 'doc-1',
        documentType: 'mri',
        fileUrl: '/docs/sample_lumbar_mri.jpg',
        fileName: 'MRI_Lumbar_Spine_L4_L5.jpg',
        aiPreliminaryAnalysis: 'تحليل أولي بالذكاء الاصطناعي (مسودة غير نهائية):\n- يُظهر الفحص انزلاقاً غضروفياً خلفياً جانبياً أيسر بين الفقرتين القطنيتين L4-L5 مع ضغط خفيف على الجذر العصبي L5.\n- المفاصل الوجيهية تظهر سلامة نسبية دون تزحزح فقاري.\n- تنبيه طبي: هذا التحليل أولي استرشادي ويتطلب مراجعة واعتماد دكتور العلاج الطبيعي المعالج.',
        doctorComments: 'تمت مراجعة صور الرنين واعتماد التقرير. الحالة مناسبة جداً لبروتوكول العلاج الطبيعي التحفظي وتقوية عضلات الكور دون الحاجة لأي تدخل جراحي.',
        isDoctorApproved: true,
        createdAt: '2026-11-28T16:00:00Z',
        approvedAt: '2026-11-28T17:30:00Z',
      },
    ];

    const initialFeedbacks: PostSessionFeedback[] = [
      {
        id: 'fb-1',
        bookingId: initialBooking.id,
        sessionDate: '2026-11-29',
        experiencedPain: false,
        painLevel: 2,
        difficultyLevel: 'moderate',
        patientComments: 'شعرت بتحسن خفيف في حركة أسفل الظهر بعد انتهاء تمرين إمالة الحوض.',
        doctorReviewed: true,
        createdAt: '2026-11-29T18:00:00Z',
      },
    ];

    global.__raha_db = {
      doctors: [...INITIAL_DOCTORS],
      patients: [initialPatient],
      bookings: [initialBooking],
      exercises: initialExercises,
      romPoints: { [initialBooking.id]: initialRom },
      reports: initialReports,
      feedbacks: initialFeedbacks,
    };
  }
  return global.__raha_db;
}

export const db = {
  // DOCTORS
  getDoctors: (): Doctor[] => {
    return getDatabase().doctors;
  },

  getDoctorById: (id: string): Doctor | undefined => {
    return getDatabase().doctors.find((d) => d.id === id);
  },

  createDoctor: (doctorData: Omit<Doctor, 'id' | 'createdAt'>): Doctor => {
    const newDoc: Doctor = {
      ...doctorData,
      id: `doc-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    getDatabase().doctors.unshift(newDoc);
    return newDoc;
  },

  // PATIENTS
  getPatientById: (id: string): Patient | undefined => {
    return getDatabase().patients.find((p) => p.id === id);
  },

  createPatient: (patientData: Omit<Patient, 'id' | 'createdAt'>): Patient => {
    const newPatient: Patient = {
      ...patientData,
      id: `pat-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    getDatabase().patients.unshift(newPatient);
    return newPatient;
  },

  // BOOKINGS
  getBookings: (): Booking[] => {
    return getDatabase().bookings;
  },

  getBookingById: (id: string): Booking | undefined => {
    return getDatabase().bookings.find((b) => b.id === id);
  },

  getBookingsByPatientId: (patientId: string): Booking[] => {
    return getDatabase().bookings.filter((b) => b.patientId === patientId);
  },

  getBookingsByDoctorId: (doctorId: string): Booking[] => {
    return getDatabase().bookings.filter((b) => b.doctorId === doctorId);
  },

  createBooking: (bookingData: Omit<Booking, 'id' | 'bookingNumber' | 'createdAt' | 'status'>): Booking => {
    // Generate unique booking number e.g. RAHA-592814
    const randNum = Math.floor(100000 + Math.random() * 900000);
    const bookingNumber = `RAHA-${randNum}`;

    const newBooking: Booking = {
      ...bookingData,
      id: `booking-${Date.now()}`,
      bookingNumber,
      status: 'pending',
      createdAt: new Date().toISOString(),
      meetingLink: bookingData.appointmentType === 'online' ? `https://meet.raha-tech.com/room/${bookingNumber}` : undefined,
    };

    getDatabase().bookings.unshift(newBooking);

    // Initialize ROM points array for this booking
    if (!getDatabase().romPoints[newBooking.id]) {
      getDatabase().romPoints[newBooking.id] = [
        {
          date: new Date().toISOString().split('T')[0],
          sessionNumber: 1,
          measuredAngle: 30,
          targetAngle: 80,
          jointName: 'المدى الحركي المستهدف (Target Joint ROM)',
        },
      ];
    }

    return newBooking;
  },

  updateBookingStatus: (id: string, status: Booking['status'], doctorNotes?: string): Booking | null => {
    const booking = getDatabase().bookings.find((b) => b.id === id);
    if (!booking) return null;
    booking.status = status;
    if (doctorNotes) {
      booking.doctorNotes = doctorNotes;
    }
    return booking;
  },

  // WORKSPACE (EXERCISES, ROM, REPORTS, FEEDBACK)
  getExercisesByBookingId: (bookingId: string): ExercisePrescription[] => {
    return getDatabase().exercises.filter((ex) => ex.bookingId === bookingId);
  },

  addExercise: (exercise: Omit<ExercisePrescription, 'id' | 'createdAt'>): ExercisePrescription => {
    const newEx: ExercisePrescription = {
      ...exercise,
      id: `ex-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    getDatabase().exercises.push(newEx);
    return newEx;
  },

  getRomPoints: (bookingId: string): RomProgressPoint[] => {
    return getDatabase().romPoints[bookingId] || [];
  },

  addRomPoint: (bookingId: string, point: RomProgressPoint): void => {
    if (!getDatabase().romPoints[bookingId]) {
      getDatabase().romPoints[bookingId] = [];
    }
    getDatabase().romPoints[bookingId].push(point);
  },

  getReportsByBookingId: (bookingId: string): MedicalReportRecord[] => {
    return getDatabase().reports.filter((r) => r.bookingId === bookingId);
  },

  addReportRecord: (report: Omit<MedicalReportRecord, 'id' | 'createdAt'>): MedicalReportRecord => {
    const newRecord: MedicalReportRecord = {
      ...report,
      id: `rep-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    getDatabase().reports.unshift(newRecord);
    return newRecord;
  },

  approveReportRecord: (reportId: string, doctorComments: string): MedicalReportRecord | null => {
    const report = getDatabase().reports.find((r) => r.id === reportId);
    if (!report) return null;
    report.isDoctorApproved = true;
    report.doctorComments = doctorComments;
    report.approvedAt = new Date().toISOString();
    return report;
  },

  getFeedbacksByBookingId: (bookingId: string): PostSessionFeedback[] => {
    return getDatabase().feedbacks.filter((f) => f.bookingId === bookingId);
  },

  addFeedback: (feedback: Omit<PostSessionFeedback, 'id' | 'createdAt'>): PostSessionFeedback => {
    const newFb: PostSessionFeedback = {
      ...feedback,
      id: `fb-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    getDatabase().feedbacks.unshift(newFb);
    return newFb;
  },

  // AI DOCUMENT VERIFICATION FOR DOCTORS
  verifyDoctorDocumentAI: async (
    docType: 'practice_license' | 'qualification_certificate',
    fileName: string,
    doctorName?: string
  ): Promise<VerificationDocument> => {
    // Simulate AI document examination with realistic delay
    await new Promise((resolve) => setTimeout(resolve, 1500));

    const isLicense = docType === 'practice_license';
    const randId = Math.floor(1000 + Math.random() * 9000);

    return {
      type: docType,
      documentUrl: `/uploads/${fileName}`,
      documentName: fileName,
      isVerified: true,
      verificationConfidence: 97,
      hasOfficialStampOrSignature: true,
      extractedInfo: {
        licenseNumber: isLicense ? `PT-EGY-2024-${randId}` : `CERT-DEG-2024-${randId}`,
        doctorName: doctorName || 'دكتور العلاج الطبيعي المعتمد',
        issuingAuthority: isLicense ? 'النقابة العامة لأطباء العلاج الطبيعي المصرية' : 'كلية العلاج الطبيعي - المجلس الأعلى للجامعات',
        issueDate: '2024-05-15',
        notes: 'تم فحص الوثيقة بالذكاء الاصطناعي: تم التحقق من سلامة الباركود والختم الرسمي وتطابق بيانات المزاولة بنسبة ثقة 97%.',
      },
    };
  },

  // AI SMART SCAN FOR MEDICAL REPORTS
  analyzeMedicalScanAI: async (
    fileType: 'xray' | 'mri' | 'lab' | 'prescription' | 'report',
    fileName: string
  ): Promise<{ preliminaryAnalysis: string; confidence: number }> => {
    await new Promise((resolve) => setTimeout(resolve, 1800));

    let analysis = '';
    if (fileType === 'mri') {
      analysis = `مسودة تقرير الذكاء الاصطناعي الاسترشادي (AI Smart Scan Draft):
• تقرير فحص الرنين المغناطيسي: وجود نتوء غضروفي خفيف إلى متوسط مع الحفاظ على ارتفاع المسافات بين الفقرات.
• الأوتار والأربطة المحيطة: سلامة الرباط الصليبي الخلفي مع إجهاد طفيف بالرباط الجانبي.
• التوجيه الطبي المبدئي: يوصى بتمارين تقوية العضلات الداعمة وتجنب الأحمال المحورية العالية.
• تنبيه أمان طبي: هذه مسودة تحليل أولي استرشادي، والقرار النهائي والتشخيص ملزم بمراجعة واعتماد أخصائي العلاج الطبيعي المعالج.`;
    } else if (fileType === 'xray') {
      analysis = `مسودة تقرير الذكاء الاصطناعي الاسترشادي (AI Smart Scan Draft):
• صورة الأشعة السينية X-Ray: كثافة عظمية مقبولة، ضيق طفيف بالمسافة المفصلية لا يتجاوز الدرجة الأولى (خشونة مبكرة).
• التوجيه الطبي المبدئي: الحفاظ على الحركة المنتظمة وتخفيف إجهاد المفاصل.
• تنبيه أمان طبي: هذه مسودة تحليل أولي استرشادي، والقرار النهائي والتشخيص ملزم بمراجعة واعتماد أخصائي العلاج الطبيعي المعالج.`;
    } else {
      analysis = `مسودة تقرير الذكاء الاصطناعي الاسترشادي (AI Smart Scan Draft):
• فحص المستند الطبي المرفق: تم استخراج البيانات والنتائج السريرية بنجاح وإعداد ملخص لحالة المفصل والأربطة.
• التوجيه الطبي المبدئي: عرض الملف على الطبيب لوضع الجرعة التدريبية المناسبة لمدى الحركة ROM.
• تنبيه أمان طبي: هذه مسودة تحليل أولي استرشادي، والقرار النهائي والتشخيص ملزم بمراجعة واعتماد أخصائي العلاج الطبيعي المعالج.`;
    }

    return {
      preliminaryAnalysis: analysis,
      confidence: 94,
    };
  },
};
