'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { ExercisePrescription } from '@/lib/types';
import { useLanguage } from '@/context/LanguageContext';
import LiveExerciseTracker from '@/components/LiveExerciseTracker';
import { findCoreExerciseGuide } from '@/lib/rehabilitation/exercise-guides';
import {
  ChevronRight,
  ChevronLeft,
  Laptop,
  ShieldAlert,
  Smartphone,
  AlertCircle,
} from 'lucide-react';

interface ExercisePlayerProps {
  exercise: ExercisePrescription;
  assignedExercises?: ExercisePrescription[];
  bookingId?: string;
  userRole?: 'patient' | 'doctor' | 'admin' | null;
  onSessionSaved?: (payload: { session: unknown; romPoint: unknown }) => void;
  onPainGuardTriggered?: () => void;
}

export default function ExercisePlayer({
  exercise,
  assignedExercises,
  bookingId,
  userRole,
  onSessionSaved,
  onPainGuardTriggered,
}: ExercisePlayerProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [activeTrackerSource, setActiveTrackerSource] = useState<'mobile' | 'laptop' | null>(null);
  const [painGuardActive, setPainGuardActive] = useState(false);

  const coreGuide = findCoreExerciseGuide(exercise.canonicalExerciseId);
  const hasImages = Array.isArray(exercise.imageUrls) && exercise.imageUrls.length > 0;
  const resolvedBookingId = bookingId || exercise.bookingId;
  const canStartAiTracking =
    userRole === 'patient' && Boolean(exercise.canonicalExerciseId) && Boolean(resolvedBookingId);

  const handleTriggerPainGuard = () => {
    setPainGuardActive(true);
    setActiveTrackerSource(null);
    if (onPainGuardTriggered) {
      onPainGuardTriggered();
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-md space-y-6">
      {/* Exercise Title & Prescription Specs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <span className="text-xs font-bold text-raha-gold-600 dark:text-raha-gold-400 block mb-1">
            {isAr ? 'التمرين التأهيلي الموصوف من الأخصائي' : 'Physiotherapist-Prescribed Exercise'}
          </span>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
            {isAr ? exercise.titleAr : exercise.titleEn}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr ? 'المنطقة المستهدفة: ' : 'Target Area: '}
            <span className="font-semibold">{exercise.targetArea}</span> • {exercise.sets}{' '}
            {isAr ? 'مجموعات' : 'sets'} × {exercise.repetitions} {isAr ? 'تكرار' : 'reps'} •{' '}
            {exercise.frequency}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="px-4 py-2 rounded-2xl bg-amber-50 dark:bg-slate-800 border-2 border-raha-gold-400 text-center">
            <span className="text-[10px] text-slate-500 dark:text-slate-400 block font-semibold">
              {isAr ? 'المدى المستهدف' : 'Target ROM'}
            </span>
            <span className="text-lg font-black text-raha-gold-600 dark:text-raha-gold-400 font-mono">
              {exercise.targetRomAngle}°
            </span>
          </div>
        </div>
      </div>

      {/* Sequential Instructional Images Display */}
      {hasImages && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
            <span>
              {isAr ? 'خطوات الأداء المتسلسلة مصورة:' : 'Sequential Exercise Instruction Images:'}
            </span>
            <span className="text-raha-gold-600 dark:text-raha-gold-400 font-bold">
              {currentStepIndex + 1} / {exercise.imageUrls.length}
            </span>
          </div>

          <div className="relative aspect-video sm:aspect-[21/9] rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-inner">
            <Image
              src={exercise.imageUrls[currentStepIndex]}
              alt={`Step ${currentStepIndex + 1}`}
              fill
              className="object-cover transition-opacity duration-300"
            />

            <div className="absolute inset-y-0 start-2 flex items-center">
              <button
                type="button"
                onClick={() =>
                  setCurrentStepIndex((prev) => (prev > 0 ? prev - 1 : exercise.imageUrls.length - 1))
                }
                className="p-2 rounded-full bg-black/60 hover:bg-black/80 text-white shadow-md transition-all"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            </div>

            <div className="absolute inset-y-0 end-2 flex items-center">
              <button
                type="button"
                onClick={() =>
                  setCurrentStepIndex((prev) => (prev + 1) % exercise.imageUrls.length)
                }
                className="p-2 rounded-full bg-black/60 hover:bg-black/80 text-white shadow-md transition-all"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            <div className="absolute bottom-3 start-3 end-3 bg-black/75 backdrop-blur-sm p-2.5 rounded-xl text-white text-xs">
              <p className="font-semibold">
                {isAr
                  ? exercise.instructionStepsAr[currentStepIndex] || `الخطوة ${currentStepIndex + 1}`
                  : exercise.instructionStepsEn[currentStepIndex] || `Step ${currentStepIndex + 1}`}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Smart Pain Guard Banner */}
      {painGuardActive && (
        <div className="p-4 rounded-2xl bg-amber-500/20 border-2 border-amber-600 text-amber-950 dark:text-amber-100 text-xs space-y-2">
          <div className="flex items-center gap-2 font-bold">
            <ShieldAlert className="w-5 h-5 text-amber-600" />
            <span>
              {isAr
                ? 'نظام الحماية الذكي (Smart Pain Guard): الأمان الطبي أولاً'
                : 'Smart Pain Guard: Patient Safety First'}
            </span>
          </div>
          <p className="text-[11px]">
            {isAr
              ? 'تم إيقاف التمرين فوراً لمنع تفاقم الألم. يرجى إبلاغ أخصائي العلاج الطبيعي قبل استئناف التمرين.'
              : 'Exercise paused immediately to avoid flare-up. Please consult your physiotherapist before resuming.'}
          </p>
        </div>
      )}

      {/* Visual Reference Guide (e.g. Elbow Extension uploaded reference image) */}
      {coreGuide && (
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-800 dark:text-slate-100">
              {isAr ? 'الدليل البصري للتمرين:' : 'Exercise Visual Guide:'}{' '}
              {coreGuide.number}. {isAr ? coreGuide.nameAr : coreGuide.nameEn}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-raha-gold-800 dark:text-amber-300 font-bold text-[11px]">
              {isAr ? coreGuide.cameraBadgeAr : coreGuide.cameraBadgeEn}
            </span>
          </div>

          {coreGuide.referenceImageUrl && (
            <div className="relative w-full max-w-md mx-auto rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={coreGuide.referenceImageUrl}
                alt={isAr ? coreGuide.nameAr : coreGuide.nameEn}
                className="w-full h-auto object-contain"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <strong className="text-slate-900 dark:text-white block mb-0.5">
                {isAr ? '1. البداية' : '1. Start'}
              </strong>
              {isAr ? coreGuide.stepsAr.start : coreGuide.stepsEn.start}
            </div>
            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <strong className="text-slate-900 dark:text-white block mb-0.5">
                {isAr ? '2. الحركة' : '2. Movement'}
              </strong>
              {isAr ? coreGuide.stepsAr.movement : coreGuide.stepsEn.movement}
            </div>
            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <strong className="text-slate-900 dark:text-white block mb-0.5">
                {isAr ? '3. النهاية' : '3. Finish'}
              </strong>
              {isAr ? coreGuide.stepsAr.finish : coreGuide.stepsEn.finish}
            </div>
          </div>
        </div>
      )}

      {/* Real-Time AI Exercise Tracking Section */}
      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
        {activeTrackerSource && canStartAiTracking ? (
          <LiveExerciseTracker
            key={activeTrackerSource}
            exercise={exercise}
            assignedExercises={assignedExercises}
            bookingId={resolvedBookingId}
            initialCameraSource={activeTrackerSource}
            autoStart={true}
            onSessionSaved={onSessionSaved}
            onClose={() => setActiveTrackerSource(null)}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            {canStartAiTracking ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={painGuardActive}
                  onClick={() => setActiveTrackerSource('mobile')}
                  className="flex items-center justify-center gap-2 py-3 px-5 rounded-xl text-xs font-bold bg-gradient-to-r from-raha-gold-600 to-raha-gold-500 hover:from-raha-gold-700 hover:to-raha-gold-600 text-white shadow-md hover:shadow-lg disabled:opacity-40 transition-all"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>{isAr ? 'بدء كاميرا الهاتف AI' : 'Start Mobile Camera AI'}</span>
                </button>

                <button
                  type="button"
                  disabled={painGuardActive}
                  onClick={() => setActiveTrackerSource('laptop')}
                  className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white border border-slate-700 disabled:opacity-40 transition-colors"
                >
                  <Laptop className="w-4 h-4 text-raha-gold-400" />
                  <span>{isAr ? 'كاميرا الجهاز' : 'Laptop Camera'}</span>
                </button>
              </div>
            ) : userRole === 'patient' && !exercise.canonicalExerciseId ? (
              <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 rounded-xl">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  {isAr
                    ? 'هذا التمرين غير مرتبط بنموذج تتبع حركي بعد. اطلب من أخصائي العلاج الطبيعي اختيار تمرين مدعوم.'
                    : 'This prescription is not linked to a supported AI exercise model yet. Ask your physiotherapist to select a supported exercise.'}
                </span>
              </div>
            ) : (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'التتبع الذكي بالكاميرا متاح لحساب المريض عند تنفيذ التمرين.'
                  : 'Live AI camera tracking is available to the assigned patient.'}
              </span>
            )}

            <button
              type="button"
              onClick={handleTriggerPainGuard}
              disabled={painGuardActive}
              className="py-2.5 px-4 rounded-xl text-xs font-bold bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800 disabled:opacity-40 transition-all flex items-center justify-center gap-1.5"
            >
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              <span>{isAr ? 'أشعر بألم (إيقاف فوري)' : 'Report Pain (Stop)'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
