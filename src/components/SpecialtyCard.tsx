'use client';

import React from 'react';
import Link from 'next/link';
import { SpecialtyDefinition } from '@/data/specialties';
import { useLanguage } from '@/context/LanguageContext';
import {
  Bone,
  Brain,
  Activity,
  Baby,
  Users,
  HeartPulse,
  ShieldPlus,
  Compass,
  Hand,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react';

interface SpecialtyCardProps {
  specialty: SpecialtyDefinition;
}

const iconMap: Record<string, React.ReactNode> = {
  Bone: <Bone className="w-8 h-8 text-amber-700 dark:text-amber-400" />,
  Brain: <Brain className="w-8 h-8 text-amber-700 dark:text-amber-400" />,
  Activity: <Activity className="w-8 h-8 text-amber-700 dark:text-amber-400" />,
  Baby: <Baby className="w-8 h-8 text-amber-700 dark:text-amber-400" />,
  Users: <Users className="w-8 h-8 text-amber-700 dark:text-amber-400" />,
  HeartPulse: <HeartPulse className="w-8 h-8 text-amber-700 dark:text-amber-400" />,
  ShieldPlus: <ShieldPlus className="w-8 h-8 text-amber-700 dark:text-amber-400" />,
  Compass: <Compass className="w-8 h-8 text-amber-700 dark:text-amber-400" />,
  Hand: <Hand className="w-8 h-8 text-amber-700 dark:text-amber-400" />,
};

export default function SpecialtyCard({ specialty }: SpecialtyCardProps) {
  const { language, direction } = useLanguage();

  return (
    <Link
      href={`/doctors?specialty=${specialty.id}`}
      className="group relative flex flex-col items-center text-center p-6 rounded-3xl bg-white dark:bg-slate-800/90 border border-amber-100 dark:border-slate-700/60 shadow-sm hover:shadow-xl hover:border-raha-gold-400 dark:hover:border-raha-gold-500 transition-all duration-300 transform hover:-translate-y-1"
    >
      {/* Icon Bubble with warm golden tint inspired by reference image */}
      <div className="w-18 h-18 p-4 rounded-2xl bg-gradient-to-br from-amber-50 to-amber-100/80 dark:from-slate-700 dark:to-amber-950/40 border border-amber-200/60 dark:border-amber-500/20 flex items-center justify-center shadow-inner group-hover:scale-110 group-hover:bg-amber-200/60 transition-all duration-300">
        {iconMap[specialty.iconName] || <Activity className="w-8 h-8 text-amber-600" />}
      </div>

      <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-white group-hover:text-raha-gold-600 dark:group-hover:text-raha-gold-400 transition-colors">
        {language === 'ar' ? specialty.nameAr : specialty.nameEn}
      </h3>

      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
        {language === 'ar' ? specialty.shortDescAr : specialty.shortDescEn}
      </p>

      {/* Conditions tags preview */}
      <div className="mt-4 flex flex-wrap gap-1 justify-center">
        {(language === 'ar' ? specialty.commonConditionsAr : specialty.commonConditionsEn)
          .slice(0, 2)
          .map((cond, idx) => (
            <span
              key={idx}
              className="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300"
            >
              {cond}
            </span>
          ))}
      </div>

      <div className="mt-4 flex items-center gap-1 text-xs font-bold text-raha-gold-600 dark:text-raha-gold-400 group-hover:gap-2 transition-all">
        <span>{language === 'ar' ? 'عرض الأطباء' : 'Find Specialists'}</span>
        {direction === 'rtl' ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
      </div>
    </Link>
  );
}
