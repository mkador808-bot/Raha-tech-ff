'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Doctor } from '@/lib/types';
import { useLanguage } from '@/context/LanguageContext';
import { SPECIALTIES } from '@/data/specialties';
import {
  Star,
  ShieldCheck,
  MapPin,
  Video,
  Building,
  PhoneCall,
  MessageCircle,
  Stethoscope,
  CalendarCheck,
} from 'lucide-react';

interface DoctorCardProps {
  doctor: Doctor;
}

export default function DoctorCard({ doctor }: DoctorCardProps) {
  const { t, language } = useLanguage();
  const [imgError, setImgError] = useState(false);

  const specialtyDef = SPECIALTIES.find((s) => s.id === doctor.primarySpecialty);
  const primarySpecialtyName = specialtyDef
    ? language === 'ar'
      ? specialtyDef.nameAr
      : specialtyDef.nameEn
    : doctor.primarySpecialty;

  const classificationBadge = () => {
    switch (doctor.classification) {
      case 'general':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800">
            {t('generalBadge')}
          </span>
        );
      case 'specialized':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800">
            {t('specializedBadge')}: {primarySpecialtyName}
          </span>
        );
      case 'general_specialized':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
            {t('genSpecBadge')}
          </span>
        );
      default:
        return null;
    }
  };

  const rawPhone = (doctor.phone || '').trim();
  const phoneDigits = rawPhone.replace(/[^0-9]/g, '');
  const hasValidPhone = phoneDigits.length >= 7;
  const phoneHref = hasValidPhone ? `tel:${rawPhone.replace(/[^0-9+]/g, '')}` : null;

  const rawWhatsapp = (doctor.whatsapp || '').trim();
  const whatsappDigits = rawWhatsapp.replace(/[^0-9]/g, '');
  const hasValidWhatsapp = whatsappDigits.length >= 7;
  const whatsappHref = hasValidWhatsapp
    ? `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
        language === 'ar'
          ? `مرحباً د. ${doctor.nameAr}، أود الاستفسار بخصوص حجز جلسة علاج طبيعي عبر منصة Raha تك.`
          : `Hello Dr. ${doctor.nameEn}, I would like to inquire regarding booking a physiotherapy consultation via Raha تك platform.`
      )}`
    : null;

  return (
    <div className="bg-white dark:bg-slate-800/90 rounded-3xl p-6 border border-amber-100 dark:border-slate-700/60 shadow-sm hover:shadow-xl hover:border-raha-gold-400 transition-all duration-300 flex flex-col justify-between">
      {/* Top Section: Photo + Basic Info */}
      <div>
        <div className="flex items-start gap-4">
          <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-700 shrink-0 border-2 border-amber-200 dark:border-slate-600 shadow-md flex items-center justify-center">
            {doctor.profilePhoto && !imgError ? (
              <Image
                src={doctor.profilePhoto}
                alt={language === 'ar' ? doctor.nameAr : doctor.nameEn}
                fill
                className="object-cover"
                sizes="(max-width: 768px) 80px, 96px"
                onError={() => setImgError(true)}
              />
            ) : (
              <Stethoscope className="w-8 h-8 text-raha-gold-500" />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              {classificationBadge()}
              {doctor.verification?.isVerified && (
                <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{language === 'ar' ? 'معتمد رسمياً' : 'Verified'}</span>
                </span>
              )}
            </div>

            <h3 className="text-lg font-bold text-slate-900 dark:text-white truncate">
              {language === 'ar' ? doctor.nameAr : doctor.nameEn}
            </h3>

            <p className="text-xs text-raha-gold-600 dark:text-raha-gold-400 font-semibold mt-0.5">
              {primarySpecialtyName} • {doctor.yearsOfExperience} {t('yearsExp')}
            </p>

            {/* Rating */}
            <div className="flex items-center gap-1.5 mt-1.5 text-xs text-slate-600 dark:text-slate-300">
              <div className="flex items-center text-amber-500">
                <Star className="w-3.5 h-3.5 fill-current" />
                <span className="font-bold ml-1 mr-1">{doctor.rating}</span>
              </div>
              <span className="text-slate-400">({doctor.reviewsCount} {t('reviews')})</span>
            </div>
          </div>
        </div>

        {/* Location & Online badge */}
        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-700/60 flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-raha-gold-500 shrink-0" />
            <span className="font-medium">
              {doctor.clinicAddress.area}، {doctor.clinicAddress.address}
            </span>
          </div>

          {doctor.onlineAvailable && (
            <div className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
              <Video className="w-3.5 h-3.5 shrink-0" />
              <span>{language === 'ar' ? 'متاح أونلاين' : 'Online Available'}</span>
            </div>
          )}
        </div>

        {/* Doctor Submitted Prices (as strictly requested in prompt) */}
        <div className="mt-3 p-3 rounded-2xl bg-raha-warm-50 dark:bg-slate-700/40 border border-amber-100/60 dark:border-slate-700/60">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
            {language === 'ar' ? 'الأسعار المحددة من الطبيب:' : 'Doctor-Set Pricing:'}
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <Building className="w-3 h-3 text-slate-400" />
                {language === 'ar' ? 'كشف عيادة' : 'In-Clinic'}:
              </span>
              <span className="font-bold text-slate-900 dark:text-white">
                {doctor.pricing.inClinic} {t('egp')}
              </span>
            </div>
            {doctor.onlineAvailable && (
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400 flex items-center gap-1">
                  <Video className="w-3 h-3 text-emerald-500" />
                  {language === 'ar' ? 'أونلاين' : 'Online'}:
                </span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {doctor.pricing.online} {t('egp')}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">
                {language === 'ar' ? 'جلسة تأهيل' : 'Session'}:
              </span>
              <span className="font-bold text-slate-900 dark:text-white">
                {doctor.pricing.session} {t('egp')}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">
                {language === 'ar' ? 'متابعة دورية' : 'Follow-up'}:
              </span>
              <span className="font-bold text-slate-900 dark:text-white">
                {doctor.pricing.followUp} {t('egp')}
              </span>
            </div>
          </div>
        </div>

        {/* Supported Conditions Preview */}
        <div className="mt-3 flex flex-wrap gap-1">
          {(language === 'ar' ? doctor.supportedConditionsAr : doctor.supportedConditionsEn)
            .slice(0, 3)
            .map((c, idx) => (
              <span
                key={idx}
                className="px-2 py-0.5 rounded-lg text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
              >
                {c}
              </span>
            ))}
        </div>
      </div>

      {/* Bottom Action Buttons: Book Appointment, WhatsApp & Call */}
      <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-700/60 space-y-2">
        <Link
          href={`/doctors/${doctor.id}/book`}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-bold bg-gradient-to-r from-raha-gold-600 to-raha-gold-500 hover:from-raha-gold-700 hover:to-raha-gold-600 text-white shadow-sm hover:shadow transition-all"
          title={language === 'ar' ? 'حجز موعد مع الطبيب' : 'Book Appointment'}
        >
          <CalendarCheck className="w-4 h-4 shrink-0" />
          <span>{language === 'ar' ? 'احجز موعد' : 'Book Appointment'}</span>
        </Link>

        {(hasValidWhatsapp || hasValidPhone) && (
          <div
            className={`grid gap-2 ${
              hasValidWhatsapp && hasValidPhone ? 'grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {whatsappHref && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition-colors"
                title={language === 'ar' ? 'محادثة واتساب مباشرة' : 'WhatsApp Chat'}
              >
                <MessageCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>{language === 'ar' ? 'واتساب' : 'WhatsApp'}</span>
              </a>
            )}

            {phoneHref && (
              <a
                href={phoneHref}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 transition-colors"
                title={language === 'ar' ? 'اتصال هاتفي مباشر' : 'Direct Call'}
              >
                <PhoneCall className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>{language === 'ar' ? 'اتصال' : 'Call'}</span>
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
