'use client';

import React from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { RomProgressPoint } from '@/lib/types';
import { TrendingUp, Award, Activity } from 'lucide-react';

interface RomChartProps {
  points: RomProgressPoint[];
  jointName?: string;
}

export default function RomChart({ points, jointName }: RomChartProps) {
  const { language } = useLanguage();

  if (!points || points.length === 0) {
    return (
      <div className="p-6 text-center text-xs text-slate-400">
        {language === 'ar' ? 'لا توجد قياسات مسجلة للمدى الحركي حتى الآن' : 'No ROM data recorded yet'}
      </div>
    );
  }

  const maxTarget = Math.max(...points.map((p) => p.targetAngle), 90);
  const latestMeasured = points[points.length - 1]?.measuredAngle || 0;
  const initialMeasured = points[0]?.measuredAngle || 0;
  const improvement = latestMeasured - initialMeasured;

  return (
    <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-raha-gold-600 dark:text-raha-gold-400">
            <Activity className="w-4 h-4" />
            <span>{language === 'ar' ? 'مخطط تحسن المدى الحركي (ROM)' : 'Range of Motion (ROM) Progress'}</span>
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1">
            {jointName || points[0]?.jointName || (language === 'ar' ? 'المدى الحركي للمفصل المستهدف' : 'Target Joint ROM')}
          </h3>
        </div>

        <div className="flex items-center gap-3">
          <div className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 font-bold flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-emerald-600" />
            <span>
              {language === 'ar' ? `تحسن إجمالي: +${improvement}°` : `Overall Gain: +${improvement}°`}
            </span>
          </div>

          <div className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300 font-bold">
            {language === 'ar' ? `القياس الحالي: ${latestMeasured}°` : `Current: ${latestMeasured}°`}
          </div>
        </div>
      </div>

      {/* Visual Chart Bars */}
      <div className="space-y-4 pt-2">
        <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold px-1">
          <span>{language === 'ar' ? 'الجلسة والتاريخ' : 'Session & Date'}</span>
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-raha-gold-500 inline-block"></span>
              {language === 'ar' ? 'الزاوية المحققة' : 'Achieved Angle'}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>
              {language === 'ar' ? 'الهدف المستهدف' : 'Target Target'}
            </span>
          </div>
        </div>

        {points.map((point, index) => {
          const percentMeasured = Math.min(100, Math.round((point.measuredAngle / maxTarget) * 100));
          const percentTarget = Math.min(100, Math.round((point.targetAngle / maxTarget) * 100));

          return (
            <div key={index} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {language === 'ar' ? `جلسة #${point.sessionNumber}` : `Session #${point.sessionNumber}`}{' '}
                  <span className="text-[10px] text-slate-400 font-normal">({point.date})</span>
                </span>
                <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                  <span className="text-raha-gold-600 dark:text-raha-gold-400">{point.measuredAngle}°</span>
                  <span className="text-slate-400"> / {point.targetAngle}°</span>
                </span>
              </div>

              {/* Multi-layered Progress Bar */}
              <div className="relative h-4 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                {/* Target Marker Background */}
                <div
                  className="absolute top-0 bottom-0 start-0 bg-emerald-500/20 rounded-full"
                  style={{ width: `${percentTarget}%` }}
                ></div>
                {/* Measured Bar */}
                <div
                  className="absolute top-0 bottom-0 start-0 bg-gradient-to-r from-raha-gold-400 to-raha-gold-600 rounded-full transition-all duration-700"
                  style={{ width: `${percentMeasured}%` }}
                ></div>
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
        💡 {language === 'ar'
          ? 'يتم تحديث مخطط المدى الحركي تلقائياً بعد كل جلسة تأهيلية لمراقبة استعادة مرونة المفصل والتأكد من تقدم مرحلة التعافي.'
          : 'ROM Progress chart updates automatically across rehabilitation sessions to track joint mobility recovery.'}
      </p>
    </div>
  );
}
