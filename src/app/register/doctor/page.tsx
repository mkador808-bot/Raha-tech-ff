'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import {
  EMAIL_RATE_LIMIT_COOLDOWN_SECONDS,
  getDuplicateEmailMessage,
  getEmailRateLimitMessage,
} from '@/lib/supabase/auth-errors';
import { SPECIALTIES, GOVERNORATES } from '@/data/specialties';
import { DoctorClassification, SpecialtyId, VerificationDocument } from '@/lib/types';
import DocumentUploadAI from '@/components/DocumentUploadAI';
import {
  Stethoscope,
  Building,
  DollarSign,
  ShieldCheck,
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  Sparkles,
  Video,
} from 'lucide-react';

export default function DoctorRegisterPage() {
  const { t, language, direction } = useLanguage();
  const { signUpDoctor } = useAuth();
  const router = useRouter();

  // Basic Information
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('+2010');
  const [age, setAge] = useState<number>(38);
  const [gender, setGender] = useState<'male' | 'female'>('male');
  const [governorate, setGovernorate] = useState('cairo');

  // Clinic Details
  const [clinicArea, setClinicArea] = useState('');
  const [clinicStreet, setClinicStreet] = useState('');
  const [clinicDetails, setClinicDetails] = useState('');

  // Online Availability
  const [onlineAvailable, setOnlineAvailable] = useState<boolean>(true);

  // Professional Classification
  const [classification, setClassification] = useState<DoctorClassification>('general_specialized');
  const [primarySpecialty, setPrimarySpecialty] = useState<SpecialtyId>('orthopedic');
  const [additionalSpecialties, setAdditionalSpecialties] = useState<SpecialtyId[]>(['sports']);

  // Pricing
  const [inClinicPrice, setInClinicPrice] = useState<number>(450);
  const [onlinePrice, setOnlinePrice] = useState<number>(350);
  const [sessionPrice, setSessionPrice] = useState<number>(400);
  const [followUpPrice, setFollowUpPrice] = useState<number>(250);

  // Verification
  const [verification, setVerification] = useState<VerificationDocument | null>(null);

  // Profile photo
  const [profilePhoto] = useState(
    'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=400&auto=format&fit=crop&q=80'
  );

  const [aboutAr] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmationSent, setConfirmationSent] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const toggleAdditionalSpecialty = (id: SpecialtyId) => {
    if (additionalSpecialties.includes(id)) {
      setAdditionalSpecialties(additionalSpecialties.filter((s) => s !== id));
    } else {
      setAdditionalSpecialties([...additionalSpecialties, id]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || confirmationSent || cooldownSeconds > 0) return;
    if (!verification) {
      setErrorMsg(
        language === 'ar'
          ? 'يرجى رفع وفحص وثيقة مزاولة المهنة أو الشهادة الرسمية أولاً قبل التسجيل.'
          : 'Please upload and verify your professional license or certificate first.'
      );
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setConfirmationSent(false);

    try {
      const cleanPhone = phone.trim();
      const whatsapp = cleanPhone.replace(/[^0-9]/g, '');

      const result = await signUpDoctor({
        nameAr: nameAr || 'د. طبيب علاج طبيعي',
        nameEn: nameEn || 'Dr. Physical Therapist',
        email,
        password,
        phone: cleanPhone,
        whatsapp,
        age: Number(age),
        gender,
        governorate,
        clinicAddress: {
          address: `${clinicArea}، ${clinicStreet}`,
          area: clinicArea || 'وسط المدينة',
          street: clinicStreet || 'الشارع الرئيسي',
          details: clinicDetails || 'العيادة التخصصية',
        },
        onlineAvailable,
        classification,
        primarySpecialty,
        additionalSpecialties,
        profilePhoto,
        pricing: {
          inClinic: Number(inClinicPrice),
          online: Number(onlinePrice),
          session: Number(sessionPrice),
          followUp: Number(followUpPrice),
        },
        yearsOfExperience: Math.max(1, age - 24),
        aboutAr: aboutAr || 'أخصائي علاج طبيعي معتمد متخصص في التأهيل الحركي المتقدم.',
        aboutEn: 'Certified Physiotherapist specializing in evidence-based musculoskeletal rehabilitation.',
        supportedConditionsAr: ['آلام المفاصل', 'إعادة التأهيل الحركي', 'آلام الظهر والرقبة'],
        supportedConditionsEn: ['Joint pain', 'Motor rehabilitation', 'Spine therapy'],
      });

      if (!result.success) {
        if (result.errorCode === 'duplicate_email') {
          setErrorMsg(getDuplicateEmailMessage(language, 'doctor'));
        } else if (result.errorCode === 'email_rate_limit') {
          const waitSeconds =
            result.retryAfterSeconds ?? EMAIL_RATE_LIMIT_COOLDOWN_SECONDS;
          setCooldownSeconds(waitSeconds);
          setErrorMsg(getEmailRateLimitMessage(language, waitSeconds));
        } else {
          setErrorMsg(result.error || 'Failed to register doctor');
        }
        return;
      }

      if (result.needsEmailConfirmation) {
        setConfirmationSent(true);
        return;
      }

      router.push('/doctor/dashboard');
      router.refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error submitting registration';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-amber-50/40 to-white dark:from-slate-950 dark:to-slate-900 py-16 px-4 sm:px-6 lg:px-8 flex items-center justify-center transition-colors">
      <div className="w-full max-w-3xl space-y-8">
        {/* Header */}
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center gap-2">
            <div className="relative w-12 h-12 rounded-full overflow-hidden bg-white shadow-md border border-amber-200 p-0.5">
              <Image
                src="/images/raha-logo.png"
                alt="Raha تك"
                width={48}
                height={48}
                className="object-contain w-full h-full"
              />
            </div>
            <span className="text-2xl font-black text-slate-900 dark:text-white">
              Raha <span className="text-raha-gold-500">تك</span>
            </span>
          </Link>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
            {t('doctorRegistrationTitle')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {t('doctorRegistrationSubtitle')}
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-10 border border-slate-200 dark:border-slate-800 shadow-xl space-y-8"
        >
          {/* SECTION 1: Personal Details */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <Stethoscope className="w-4 h-4 text-raha-gold-500" />
              <span>{language === 'ar' ? '١. البيانات الشخصية ومعلومات الاتصال' : '1. Personal Information & Contact'}</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {language === 'ar' ? 'الاسم باللغة العربية' : 'Full Name (Arabic)'} *
                </label>
                <input
                  type="text"
                  required
                  value={nameAr}
                  onChange={(e) => setNameAr(e.target.value)}
                  placeholder="د. حسام الدين السيد"
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {language === 'ar' ? 'الاسم بالإنجليزية' : 'Full Name (English)'} *
                </label>
                <input
                  type="text"
                  required
                  value={nameEn}
                  onChange={(e) => setNameEn(e.target.value)}
                  placeholder="Dr. Hossam El-Sayed"
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('phoneNumber')} *
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+201012345678"
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  {language === 'ar' ? 'يُستخدم هذا الرقم للأزرار المباشرة (اتصال هاتفي + واتساب)' : 'Used directly for Phone Call and WhatsApp links'}
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('email')} *
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="doctor@example.com"
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('password')} *
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('age')} *
                </label>
                <input
                  type="number"
                  required
                  min={24}
                  max={90}
                  value={age}
                  onChange={(e) => setAge(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('gender')} *
                </label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'male' | 'female')}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
                >
                  <option value="male">{t('male')}</option>
                  <option value="female">{t('female')}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('governorate')} *
                </label>
                <select
                  value={governorate}
                  onChange={(e) => setGovernorate(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
                >
                  {GOVERNORATES.map((g) => (
                    <option key={g.id} value={g.id}>
                      {language === 'ar' ? g.nameAr : g.nameEn}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* SECTION 2: Clinic Location & Online Availability */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <Building className="w-4 h-4 text-raha-gold-500" />
              <span>{language === 'ar' ? '٢. بيانات العيادة والإتاحة عن بعد' : '2. Clinic Location & Remote Availability'}</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('clinicArea')} *
                </label>
                <input
                  type="text"
                  required
                  value={clinicArea}
                  onChange={(e) => setClinicArea(e.target.value)}
                  placeholder="مثال: المعادي / الدقي / سموحة"
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('clinicStreet')} *
                </label>
                <input
                  type="text"
                  required
                  value={clinicStreet}
                  onChange={(e) => setClinicStreet(e.target.value)}
                  placeholder="مثال: شارع النصر، برج الأطباء"
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('clinicDetails')}
              </label>
              <input
                type="text"
                value={clinicDetails}
                onChange={(e) => setClinicDetails(e.target.value)}
                placeholder="الدور الثالث، شقة 6، أعلى صيدلية..."
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
              />
            </div>

            {/* Online Availability Toggle */}
            <div className="p-4 rounded-2xl bg-amber-50/50 dark:bg-slate-800/80 border border-amber-200/80 dark:border-slate-700 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Video className="w-5 h-5 text-emerald-600 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    {t('onlineAvailableLabel')}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {onlineAvailable ? t('onlineAvailableYes') : t('onlineAvailableNo')}
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={onlineAvailable}
                onChange={(e) => setOnlineAvailable(e.target.checked)}
                className="w-5 h-5 accent-raha-gold-500 rounded cursor-pointer"
              />
            </div>
          </div>

          {/* SECTION 3: Professional Classification & Specialties */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-raha-gold-500" />
              <span>{language === 'ar' ? '٣. التصنيف المهني والتخصصات التسعة' : '3. Professional Classification & Specialties'}</span>
            </h3>

            {/* Three Classification Choices */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                {t('doctorClassificationLabel')} *
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* General */}
                <div
                  onClick={() => setClassification('general')}
                  className={`p-3.5 rounded-2xl border-2 cursor-pointer transition-all ${
                    classification === 'general'
                      ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/30 font-bold'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="text-xs font-bold text-blue-700 dark:text-blue-300">
                    A. {t('classificationGeneral')}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                    {t('classificationGeneralDesc')}
                  </div>
                </div>

                {/* Specialized */}
                <div
                  onClick={() => setClassification('specialized')}
                  className={`p-3.5 rounded-2xl border-2 cursor-pointer transition-all ${
                    classification === 'specialized'
                      ? 'border-purple-500 bg-purple-50/60 dark:bg-purple-950/30 font-bold'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="text-xs font-bold text-purple-700 dark:text-purple-300">
                    B. {t('classificationSpecialized')}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                    {t('classificationSpecializedDesc')}
                  </div>
                </div>

                {/* General + Specialized */}
                <div
                  onClick={() => setClassification('general_specialized')}
                  className={`p-3.5 rounded-2xl border-2 cursor-pointer transition-all ${
                    classification === 'general_specialized'
                      ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-950/30 font-bold'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="text-xs font-bold text-amber-800 dark:text-amber-300">
                    C. {t('classificationGeneralSpecialized')}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                    {t('classificationGeneralSpecializedDesc')}
                  </div>
                </div>
              </div>
            </div>

            {/* Primary Specialty */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('primarySpecialtyLabel')} *
              </label>
              <select
                value={primarySpecialty}
                onChange={(e) => setPrimarySpecialty(e.target.value as SpecialtyId)}
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
              >
                {SPECIALTIES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {language === 'ar' ? s.nameAr : s.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {/* Additional Specialties Checkboxes */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t('additionalSpecialtiesLabel')}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {SPECIALTIES.filter((s) => s.id !== primarySpecialty).map((s) => {
                  const isChecked = additionalSpecialties.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleAdditionalSpecialty(s.id)}
                      className={`p-2 rounded-xl text-[11px] border text-start transition-all ${
                        isChecked
                          ? 'border-raha-gold-500 bg-amber-50 dark:bg-amber-950/40 text-raha-gold-800 dark:text-raha-gold-200 font-bold'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {isChecked ? '✓ ' : '+ '}
                      {language === 'ar' ? s.nameAr : s.nameEn}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* SECTION 4: Doctor-Defined Pricing */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-raha-gold-500" />
              <span>{t('pricingTitle')}</span>
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('inClinicPrice')} *
                </label>
                <input
                  type="number"
                  required
                  min={50}
                  value={inClinicPrice}
                  onChange={(e) => setInClinicPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('onlinePrice')} *
                </label>
                <input
                  type="number"
                  required
                  min={50}
                  value={onlinePrice}
                  onChange={(e) => setOnlinePrice(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('sessionPrice')} *
                </label>
                <input
                  type="number"
                  required
                  min={50}
                  value={sessionPrice}
                  onChange={(e) => setSessionPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('followUpPrice')} *
                </label>
                <input
                  type="number"
                  required
                  min={50}
                  value={followUpPrice}
                  onChange={(e) => setFollowUpPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none font-bold"
                />
              </div>
            </div>
          </div>

          {/* SECTION 5: AI-Assisted Document Verification */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-raha-gold-500" />
              <span>{language === 'ar' ? '٥. الفحص الذكي لوثيقة مزاولة المهنة (AI Verification)' : '5. AI-Assisted Professional Document Verification'}</span>
            </h3>

            <DocumentUploadAI
              doctorName={nameAr || nameEn}
              onVerificationComplete={(v) => setVerification(v)}
            />
          </div>

          {/* Email Confirmation Banner */}
          {confirmationSent && (
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <div className="space-y-1">
                <p className="font-bold">
                  {language === 'ar'
                    ? 'تم إنشاء حساب الطبيب بنجاح! يرجى تأكيد بريدك الإلكتروني.'
                    : 'Doctor account created! Please confirm your email.'}
                </p>
                <p>
                  {language === 'ar'
                    ? 'أرسلنا رابط التفعيل إلى بريدك الإلكتروني. بعد الضغط عليه سيتم إنشاء ملفك المهني وتوجيهك للوحة التحكم.'
                    : 'We sent a confirmation link to your email. Click it to provision your doctor profile and enter your dashboard.'}
                </p>
              </div>
            </div>
          )}

          {/* Error Message */}
          {errorMsg && (
            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {/* Submit Button */}
          <button
            type="submit"
            disabled={loading || confirmationSent || cooldownSeconds > 0}
            className="w-full py-3.5 rounded-2xl font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 shadow-lg shadow-raha-gold-500/20 text-sm flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-50"
          >
            {loading ? (
              <span>{t('loading')}</span>
            ) : confirmationSent ? (
              <span>
                {language === 'ar'
                  ? 'تم إرسال رابط التفعيل — تفقد بريدك الإلكتروني'
                  : 'Confirmation Email Sent — Check Your Inbox'}
              </span>
            ) : cooldownSeconds > 0 ? (
              <span>
                {language === 'ar'
                  ? `يرجى الانتظار ${cooldownSeconds} ثانية قبل إعادة المحاولة`
                  : `Please wait ${cooldownSeconds}s before retrying`}
              </span>
            ) : (
              <>
                <span>{language === 'ar' ? 'اعتماد التسجيل والدخول للوحة التحكم' : 'Submit & Enter Doctor Dashboard'}</span>
                {direction === 'rtl' ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </>
            )}
          </button>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
            <span>{t('alreadyHaveAccount')} </span>
            <Link href="/login" className="font-bold text-raha-gold-600 dark:text-raha-gold-400 hover:underline">
              {t('login')}
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
