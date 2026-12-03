'use client';

import React from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { ShieldAlert, Info } from 'lucide-react';

export default function MedicalSafetyBanner() {
  const { t, language } = useLanguage();

  return (
    <div className="bg-amber-500/10 border-b border-amber-500/20 py-2.5 px-4 text-xs sm:text-sm text-amber-900 dark:text-amber-200 transition-colors">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-raha-gold-600 shrink-0" />
          <span className="font-semibold text-raha-gold-700 dark:text-raha-gold-300">
            {language === 'ar' ? 'معايير الأمان الطبي الصارمة:' : 'Medical Safety Standards:'}
          </span>
          <span className="opacity-90 hidden sm:inline">{t('safeMedicalDisclaimer')}</span>
          <span className="opacity-90 sm:hidden">
            {language === 'ar'
              ? 'الذكاء الاصطناعي أداة مساعدة، والقرار النهائي دائماً للطبيب المعالج.'
              : 'AI is a clinical assistant; final decisions belong to the doctor.'}
          </span>
        </div>
      </div>
    </div>
  );
}
