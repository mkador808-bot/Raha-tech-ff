'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useLanguage } from '@/context/LanguageContext';
import { SPECIALTIES } from '@/data/specialties';
import SpecialtyCard from '@/components/SpecialtyCard';
import {
  CalendarCheck,
  Stethoscope,
  Activity,
  ShieldCheck,
  Video,
  MapPin,
  Clock,
  Sparkles,
  Award,
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  ChevronLeft,
  Heart,
  TrendingUp,
  Users,
  CheckCircle2,
} from 'lucide-react';

export default function HomePage() {
  const { t, language, direction } = useLanguage();

  return (
    <div className="space-y-20 pb-20 overflow-hidden">
      {/* HERO SECTION */}
      <section className="relative pt-12 pb-20 sm:pt-20 sm:pb-28 overflow-hidden bg-gradient-to-b from-raha-warm-50/80 via-white to-white dark:from-slate-950 dark:via-slate-900 dark:to-slate-900 transition-colors">
        {/* Soft Background Warm Glow Circles */}
        <div className="absolute top-0 start-1/2 -translate-x-1/2 w-[600px] h-[600px] bg-amber-400/10 dark:bg-amber-500/5 rounded-full blur-3xl pointer-events-none -z-10" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            {/* Left/Start Column: Slogan, Value Prop, CTAs */}
            <div className="lg:col-span-7 space-y-6 text-start">
              {/* Slogan Pill Badge */}
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amber-100/80 dark:bg-amber-950/60 border border-amber-300/80 dark:border-amber-700/60 text-xs font-bold text-raha-gold-800 dark:text-raha-gold-300 shadow-sm animate-pulse">
                <Sparkles className="w-4 h-4 text-raha-gold-600" />
                <span>{t('brandSlogan')}</span>
                <span className="opacity-50">•</span>
                <span>Orange Build with AI</span>
              </div>

              {/* Main Headline */}
              <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black text-slate-900 dark:text-white tracking-tight leading-[1.2]">
                {language === 'ar' ? (
                  <>
                    رحلتك نحو التعافي{' '}
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-raha-gold-600 to-amber-500">
                      تبدأ هنا
                    </span>
                  </>
                ) : (
                  <>
                    Your Journey to Full Recovery{' '}
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-raha-gold-600 to-amber-500">
                      Starts Here
                    </span>
                  </>
                )}
              </h1>

              {/* Subheading */}
              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                {t('tagline')}.{' '}
                {language === 'ar'
                  ? 'سواء كنت في أسوان أو القاهرة أو الإسكندرية؛ احجز كشفك بالعيادة أو استشارتك أونلاين، وتابع خطتك العلاجية وتمارينك الحركية عن بعد مع طبيبك المعالج حتى الشفاء التام.'
                  : 'Connect with certified physiotherapists regardless of location. Attend in-clinic physical evaluations, then seamlessly continue your supervised exercise recovery from the comfort of home.'}
              </p>

              {/* Value Highlights Pill Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>{language === 'ar' ? '٩ تخصصات تأهيلية معتمدة' : '9 Certified Specialties'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>{language === 'ar' ? 'مرونة (عيادة أو أونلاين)' : 'In-Clinic & Remote'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>{language === 'ar' ? 'متابعة ذكية وتقييم ROM' : 'Smart CV & ROM Tracking'}</span>
                </div>
              </div>

              {/* Primary Call to Action Buttons */}
              <div className="pt-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <Link
                  href="/doctors"
                  className="flex items-center justify-center gap-2.5 px-8 py-4 rounded-2xl text-base font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 shadow-lg shadow-raha-gold-500/25 hover:shadow-raha-gold-500/35 transition-all transform active:scale-95"
                >
                  <CalendarCheck className="w-5 h-5" />
                  <span>{t('bookNow')}</span>
                  {direction === 'rtl' ? <ChevronLeft className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
                </Link>

                <Link
                  href="/register/doctor"
                  className="flex items-center justify-center gap-2 px-6 py-4 rounded-2xl text-sm font-bold bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-2 border-slate-200 dark:border-slate-700 hover:border-raha-gold-400 transition-all active:scale-95 shadow-sm"
                >
                  <Stethoscope className="w-5 h-5 text-raha-gold-500" />
                  <span>{t('joinAsDoctor')}</span>
                </Link>
              </div>

              {/* Remote Continuity Reassurance */}
              <div className="pt-2 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                <span>
                  {language === 'ar'
                    ? 'مثال واقعي: يمكن لمريض في أسوان بدء كشفه بالقاهرة ثم استكمال المتابعة الحركية أونلاين.'
                    : 'Real-world ease: A patient in Aswan can visit a Cairo clinic and continue remote follow-up online.'}
                </span>
              </div>
            </div>

            {/* Right/End Column: Interactive Hero Card Display with Official Logo & Warm Aesthetics */}
            <div className="lg:col-span-5 relative flex justify-center">
              <div className="relative w-full max-w-md bg-white dark:bg-slate-800/90 rounded-3xl p-6 sm:p-8 shadow-2xl border border-amber-100 dark:border-slate-700/80 space-y-6">
                {/* Official Logo Banner */}
                <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-700/60">
                  <div className="flex items-center gap-3">
                    <div className="relative w-14 h-14 rounded-full overflow-hidden bg-white shadow-md border-2 border-amber-300 p-0.5 shrink-0">
                      <Image
                        src="/images/raha-logo.png"
                        alt="Raha تك Official Logo"
                        width={56}
                        height={56}
                        className="object-contain w-full h-full"
                        priority
                      />
                    </div>
                    <div>
                      <span className="text-xl font-black text-slate-900 dark:text-white">
                        Raha <span className="text-raha-gold-500">تك</span>
                      </span>
                      <p className="text-[11px] text-raha-gold-600 dark:text-raha-gold-400 font-bold">
                        {t('brandSlogan')}
                      </p>
                    </div>
                  </div>

                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    {language === 'ar' ? 'فريق طبي معتمد' : 'Verified Staff'}
                  </span>
                </div>

                {/* Patient Journey Progression Flow */}
                <div className="space-y-3">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {language === 'ar' ? 'رحلة التعافي الكاملة خطوة بخطوة:' : 'Full Recovery Progression:'}
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 flex items-center gap-3">
                      <div className="w-7 h-7 rounded-full bg-raha-gold-500 text-slate-950 font-bold flex items-center justify-center shrink-0">
                        1
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {language === 'ar' ? 'التشخيص الأول (عيادة أو أونلاين)' : 'First Diagnosis (In-Clinic or Online)'}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {language === 'ar' ? 'فحص دقيق لتحديد مصدر الألم' : 'Precise physical assessment'}
                        </div>
                      </div>
                    </div>

                    <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-3">
                      <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold flex items-center justify-center shrink-0">
                        2
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {language === 'ar' ? 'خطة التمارين ومسح الأشعة AI' : 'Rehab Exercises & AI Smart Scan'}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {language === 'ar' ? 'تمارين مصورة خطوة بخطوة' : 'Sequential instructional images'}
                        </div>
                      </div>
                    </div>

                    <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3">
                      <div className="w-7 h-7 rounded-full bg-emerald-500 text-white font-bold flex items-center justify-center shrink-0">
                        3
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {language === 'ar' ? 'التعافي التام والمتابعة عن بعد' : 'Full Recovery & Continuous Follow-up'}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {language === 'ar' ? 'مراقبة المدى الحركي ROM واستعادة النشاط' : 'ROM progression to 100% recovery'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Direct Doctor Contact Highlight */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60 flex items-center justify-between text-xs">
                  <span className="text-slate-500">
                    {language === 'ar' ? 'تواصل فوري مع الطبيب:' : 'Direct Contact:'}
                  </span>
                  <div className="flex items-center gap-1.5 font-bold text-emerald-600 dark:text-emerald-400">
                    <span>📞 اتصال</span>
                    <span>•</span>
                    <span>💬 واتساب</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: THE NINE PHYSIOTHERAPY SPECIALTIES */}
      <section id="specialties" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="text-center space-y-3 max-w-3xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-100 text-raha-gold-800 dark:bg-amber-950/60 dark:text-amber-300 text-xs font-bold">
            <Activity className="w-4 h-4 text-raha-gold-600" />
            <span>{t('specialties')}</span>
          </div>

          <h2 className="text-2xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tight">
            {language === 'ar'
              ? 'تغطية شاملة لكافة تخصصات التأهيل الحركي'
              : 'Complete Coverage Across All 9 Rehabilitation Specialties'}
          </h2>

          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {language === 'ar'
              ? 'منصة Raha تك مخصصة حصرياً للعلاج الطبيعي والتأهيل الحركي، وتدعم رسمياً التخصصات التسعة لضمان وصولك لأكثر الأطباء خبرة بحالتك.'
              : 'Dedicated exclusively to physiotherapy & physical rehabilitation, supporting the nine official sub-specialties.'}
          </p>
        </div>

        {/* 9 Specialties Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {SPECIALTIES.map((spec) => (
            <SpecialtyCard key={spec.id} specialty={spec} />
          ))}
        </div>
      </section>

      {/* SECTION 3: DOCTOR CLASSIFICATION SYSTEM EXPLAINED */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-gradient-to-br from-amber-500/10 via-raha-warm-100/50 to-amber-500/5 dark:from-slate-800 dark:via-slate-800/80 dark:to-slate-900 rounded-4xl p-8 sm:p-12 border border-amber-200/80 dark:border-slate-700/80 space-y-8">
          <div className="max-w-2xl space-y-2">
            <span className="text-xs font-bold text-raha-gold-700 dark:text-raha-gold-400 block">
              {language === 'ar' ? 'نظام التصنيف المهني للأطباء' : 'Doctor Classification Architecture'}
            </span>
            <h3 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
              {language === 'ar' ? 'تصنيف واضح بدون التباس للمريض' : 'Transparent Doctor Classification'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {language === 'ar'
                ? 'يحدد كل طبيب تصنيفه المهني بوضوح، مع إظهار أطباء العلاج الطبيعي العام إلى جانب المتخصصين في نتائج البحث لتوفير أوسع خيارات علاجية.'
                : 'Accurate classification between General, Specialized, and General+Specialized physiotherapists.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* General */}
            <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800 inline-block">
                A. {t('classificationGeneral')}
              </span>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {t('classificationGeneralDesc')}
              </p>
              <div className="text-[11px] text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                ✓ {language === 'ar' ? 'يظهر في مختلف نتائج البحث العامة والمتخصصة' : 'Appears alongside specialized queries'}
              </div>
            </div>

            {/* Specialized */}
            <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800 inline-block">
                B. {t('classificationSpecialized')}
              </span>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {t('classificationSpecializedDesc')}
              </p>
              <div className="text-[11px] text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                ✓ {language === 'ar' ? 'تركيز دقيق في الحالات التخصصية المتقدمة' : 'Focused in-depth clinical mastery'}
              </div>
            </div>

            {/* General + Specialized */}
            <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 inline-block">
                C. {t('classificationGeneralSpecialized')}
              </span>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {t('classificationGeneralSpecializedDesc')}
              </p>
              <div className="text-[11px] text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                ✓ {language === 'ar' ? 'يجمع بين شمولية الحالات وخبرة التخصص' : 'Combines broad scope with dedicated specialty'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 4: WHY CHOOSE RAHA تك */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="text-center space-y-3 max-w-2xl mx-auto">
          <h2 className="text-2xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tight">
            {language === 'ar' ? 'لماذا تختار منصة Raha تك؟' : 'Why Choose Raha تك?'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {language === 'ar'
              ? 'صممت المنصة لتقديم تجربة علاجية سلسة ومريحة للمرضى وكبار السن مع التزام صارم بالأمان الطبي.'
              : 'Engineered for patient comfort, accessibility, and strict clinical safety.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {/* Card 1: Official Syndicate License */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-raha-gold-600 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {language === 'ar' ? 'أطباء معتمدون رسمياً' : 'Verified Professionals'}
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              {language === 'ar'
                ? 'فحص ذكي لوثائق مزاولة المهنة وكارنيهات النقابة بالذكاء الاصطناعي لمنع انتحال الصفة.'
                : 'AI-assisted examination of practice licenses and official syndicate stamps.'}
            </p>
          </div>

          {/* Card 2: Remote follow-up */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center">
              <Video className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {language === 'ar' ? 'متابعة عن بعد بدون سفر' : 'Remote Recovery'}
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              {language === 'ar'
                ? 'استكمل جلساتك وتمارينك أونلاين حتى لو كان كشفك الأول بالعيادة، لتوفير عناء التنقل.'
                : 'Continue online follow-up even after in-clinic physical evaluations.'}
            </p>
          </div>

          {/* Card 3: Sequential images & Smart Repetitions */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 flex items-center justify-center">
              <Activity className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {language === 'ar' ? 'تمارين مصورة متسلسلة' : 'Sequential Imagery'}
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              {language === 'ar'
                ? 'صور خطوات واضحة (5-6 صور لكل تمرين) بدون محاكاة ثلاثية الأبعاد معقدة.'
                : 'Clean 5-6 sequential instructional images tailored for patient clarity.'}
            </p>
          </div>

          {/* Card 4: Doctor Direct Access */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-purple-100 dark:bg-purple-950/60 text-purple-600 flex items-center justify-center">
              <Stethoscope className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {language === 'ar' ? 'تواصل مباشر واتساب واتصال' : 'Direct Call & WhatsApp'}
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              {language === 'ar'
                ? 'بمجرد اعتماد الحجز يتوفر زر اتصال مباشر ومحادثة واتساب سريعة برقم الطبيب.'
                : 'Active direct phone call and WhatsApp chat links with the treating doctor.'}
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 5: STRICT MEDICAL SAFETY DISCLOSURE */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="p-8 rounded-4xl bg-amber-500/10 border-2 border-amber-500/30 flex flex-col sm:flex-row items-center gap-6">
          <div className="w-16 h-16 rounded-3xl bg-raha-gold-500 text-slate-950 flex items-center justify-center shrink-0 shadow-md">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <div className="space-y-2 text-start flex-1">
            <h3 className="text-lg font-black text-amber-950 dark:text-amber-200">
              {language === 'ar' ? 'معايير الأمان الطبي الصارمة في Raha تك' : 'Strict Medical Safety Mandate'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {t('safeMedicalDisclaimer')}
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 6: CALL TO ACTION FOOTER BANNER */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="relative rounded-4xl bg-gradient-to-r from-raha-gold-500 via-amber-500 to-raha-gold-600 text-slate-950 p-8 sm:p-14 shadow-2xl overflow-hidden flex flex-col md:flex-row items-center justify-between gap-8">
          <div className="space-y-3 text-start max-w-xl">
            <h2 className="text-2xl sm:text-4xl font-black tracking-tight">
              {language === 'ar' ? 'ابدأ رحلة استعادة الحركة والتخلص من الألم' : 'Begin Your Recovery Journey Today'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-900/90 font-medium leading-relaxed">
              {language === 'ar'
                ? 'انضم إلى آلاف المرضى الذين استعادوا حركتهم وصحتهم الطبيعية مع نخبة أطباء العلاج الطبيعي والتأهيل في مصر.'
                : 'Join patients regaining mobility with premier physical rehabilitation specialists across Egypt.'}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3 shrink-0">
            <Link
              href="/doctors"
              className="px-8 py-4 rounded-2xl bg-slate-950 hover:bg-slate-900 text-white font-bold text-sm shadow-xl active:scale-95 transition-all"
            >
              {t('bookNow')}
            </Link>
            <Link
              href="/login"
              className="px-6 py-4 rounded-2xl bg-white/90 hover:bg-white text-slate-950 font-bold text-xs sm:text-sm shadow-md active:scale-95 transition-all"
            >
              {t('roleQuestion')}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
