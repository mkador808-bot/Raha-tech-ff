'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useLanguage } from '@/context/LanguageContext';
import { SPECIALTIES } from '@/data/specialties';
import { ShieldCheck, Heart, Award, Sparkles, MapPin, Phone, Mail } from 'lucide-react';

export default function Footer() {
  const { t, language } = useLanguage();

  return (
    <footer className="bg-slate-900 text-slate-300 border-t border-slate-800 transition-colors pt-16 pb-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Main Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10 pb-12 border-b border-slate-800">
          {/* Brand Col */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center gap-3">
              <div className="relative w-12 h-12 rounded-full overflow-hidden bg-white shadow-lg p-0.5 shrink-0">
                <Image
                  src="/images/raha-logo.png"
                  alt="Raha تك - Official Logo"
                  width={48}
                  height={48}
                  className="object-contain w-full h-full"
                />
              </div>
              <div>
                <span className="text-2xl font-black text-white tracking-tight">
                  Raha <span className="text-raha-gold-500">تك</span>
                </span>
                <p className="text-xs text-raha-gold-400 font-semibold">{t('brandSlogan')}</p>
              </div>
            </div>

            <p className="text-sm text-slate-400 leading-relaxed max-w-sm">
              {t('tagline')} — {language === 'ar' ? 'المنصة الرقمية المتخصصة في تنظيم وإدارة رحلة التأهيل الحركي من التشخيص والزيارة الأولى وحتى التعافي الكامل عن بعد.' : 'The dedicated platform organizing physical rehabilitation from first diagnosis through full recovery.'}
            </p>

            <div className="pt-2 flex flex-col gap-2 text-xs text-slate-400">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-raha-gold-500 shrink-0" />
                <span>
                  {language === 'ar'
                    ? 'أطباء معتمدون رسمياً بنقابة العلاج الطبيعي ومرخصون لمزاولة المهنة'
                    : 'Officially certified by the Physical Therapy Syndicate & Ministry of Health'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  {language === 'ar'
                    ? 'مشروع مشارك في مسابقة Orange – Build with AI Hackathon'
                    : 'Featured in Orange – Build with AI Hackathon'}
                </span>
              </div>
            </div>
          </div>

          {/* Specialties Col */}
          <div className="space-y-3">
            <h4 className="text-white font-bold text-sm tracking-wide flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-raha-gold-500"></span>
              {t('specialties')}
            </h4>
            <ul className="space-y-2 text-xs">
              {SPECIALTIES.slice(0, 5).map((s) => (
                <li key={s.id}>
                  <Link
                    href={`/doctors?specialty=${s.id}`}
                    className="hover:text-raha-gold-400 transition-colors"
                  >
                    {language === 'ar' ? s.nameAr : s.nameEn}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="text-white font-bold text-sm tracking-wide flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-raha-gold-500"></span>
              {language === 'ar' ? 'باقي التخصصات' : 'More Specialties'}
            </h4>
            <ul className="space-y-2 text-xs">
              {SPECIALTIES.slice(5).map((s) => (
                <li key={s.id}>
                  <Link
                    href={`/doctors?specialty=${s.id}`}
                    className="hover:text-raha-gold-400 transition-colors"
                  >
                    {language === 'ar' ? s.nameAr : s.nameEn}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Quick Links & Contact */}
          <div className="space-y-3">
            <h4 className="text-white font-bold text-sm tracking-wide flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-raha-gold-500"></span>
              {language === 'ar' ? 'روابط سريعة' : 'Quick Access'}
            </h4>
            <ul className="space-y-2 text-xs">
              <li>
                <Link href="/login" className="hover:text-raha-gold-400 transition-colors">
                  {t('roleQuestion')}
                </Link>
              </li>
              <li>
                <Link href="/register/doctor" className="hover:text-raha-gold-400 transition-colors">
                  {t('joinAsDoctor')}
                </Link>
              </li>
              <li>
                <Link href="/register/patient" className="hover:text-raha-gold-400 transition-colors">
                  {t('register')}
                </Link>
              </li>
              <li>
                <Link href="/workspace/booking-seed-1" className="hover:text-raha-gold-400 transition-colors">
                  {t('myWorkspace')}
                </Link>
              </li>
            </ul>

            <div className="pt-2 text-xs space-y-1 text-slate-400">
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-raha-gold-500" />
                <span>{language === 'ar' ? 'مصر (القاهرة، الإسكندرية، أسوان، وجميع المحافظات)' : 'Egypt (Cairo, Alexandria, Aswan & all governorates)'}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-emerald-400" />
                <span dir="ltr">+20 100 000 RAHA</span>
              </div>
            </div>
          </div>
        </div>

        {/* Safety Disclaimer Banner */}
        <div className="mt-8 p-4 rounded-2xl bg-slate-800/60 border border-slate-700/60 text-xs text-slate-300 leading-relaxed">
          <p className="font-semibold text-raha-gold-400 mb-1">
            ⚠️ {t('safeMedicalDisclaimer')}
          </p>
          <p className="text-slate-400 text-[11px]">
            {language === 'ar'
              ? 'تلتزم منصة Raha تك بأعلى معايير السلامة المهنية للأمان الصحي. لا تُغني المنصة عن الفحص السريري المباشر عندما تستدعي الحالة، وتعتبر التوجيهات الطارئة مسؤولية المستشفيات والجهات الإسعافية المختصة.'
              : 'Raha تك adheres strictly to healthcare safety guidelines. AI tools serve to assist physiotherapists in exercise monitoring and document digitization, never replacing personal professional medical diagnosis.'}
          </p>
        </div>

        {/* Bottom Bar */}
        <div className="mt-8 pt-6 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 gap-4">
          <p>
            © {new Date().getFullYear()} Raha تك. {language === 'ar' ? 'جميع الحقوق محفوظة.' : 'All rights reserved.'}
          </p>
          <p className="flex items-center gap-1 text-slate-400 font-medium">
            <span>Orange – Build with AI Hackathon</span>
            <span className="text-raha-gold-500">★</span>
            <span>{t('brandSlogan')}</span>
          </p>
        </div>
      </div>
    </footer>
  );
}
