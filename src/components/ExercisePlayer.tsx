'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import { ExercisePrescription } from '@/lib/types';
import { useLanguage } from '@/context/LanguageContext';
import {
  Play,
  RotateCcw,
  CheckCircle,
  AlertTriangle,
  ChevronRight,
  ChevronLeft,
  Volume2,
  ShieldAlert,
  Flame,
  Award,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface ExercisePlayerProps {
  exercise: ExercisePrescription;
  onSessionComplete?: (repsCompleted: number) => void;
  onPainGuardTriggered?: () => void;
}

export default function ExercisePlayer({
  exercise,
  onSessionComplete,
  onPainGuardTriggered,
}: ExercisePlayerProps) {
  const { t, language, direction } = useLanguage();

  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [correctReps, setCorrectReps] = useState(0);
  const [targetReps, setTargetReps] = useState(exercise.repetitions || 10);
  const [feedbackState, setFeedbackState] = useState<'idle' | 'correct' | 'incorrect'>('idle');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [isCompleted, setIsCompleted] = useState(false);
  const [painGuardActive, setPainGuardActive] = useState(false);

  // Play synthetic pleasant web audio chime for completion
  const playChime = (isSuccess: boolean) => {
    try {
      if (typeof window !== 'undefined') {
        const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContext) {
          const ctx = new AudioContext();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain);
          gain.connect(ctx.destination);

          if (isSuccess) {
            osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
            osc.frequency.setValueAtTime(880, ctx.currentTime + 0.15); // A5
            gain.gain.setValueAtTime(0.3, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
            osc.start();
            osc.stop(ctx.currentTime + 0.5);
          } else {
            osc.frequency.setValueAtTime(220, ctx.currentTime);
            gain.gain.setValueAtTime(0.25, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
            osc.start();
            osc.stop(ctx.currentTime + 0.3);
          }
        }
      }
    } catch (e) {
      // Audio autoplay might be blocked
    }
  };

  const handleSimulateCorrectRep = () => {
    if (painGuardActive) return;

    const nextReps = correctReps + 1;
    setCorrectReps(nextReps);
    setFeedbackState('correct');
    setFeedbackMessage(
      language === 'ar'
        ? `تكرار صحيح! زاوية المدى الحركي مطابقة للتوجيهات (${exercise.targetRomAngle}°).`
        : `Correct repetition! Joint range of motion matched target (${exercise.targetRomAngle}°).`
    );

    // Advance image carousel step automatically
    setCurrentStepIndex((prev) => (prev + 1) % exercise.imageUrls.length);

    if (nextReps >= targetReps) {
      setIsCompleted(true);
      playChime(true);
      confetti({
        particleCount: 100,
        spread: 80,
        origin: { y: 0.6 },
        colors: ['#10B981', '#E5A93C', '#3B82F6'],
      });
      if (onSessionComplete) {
        onSessionComplete(nextReps);
      }
    }
  };

  const handleSimulateIncorrectRep = () => {
    if (painGuardActive) return;

    setFeedbackState('incorrect');
    playChime(false);
    const errorsAr = [
      'تنبيه: تم رصد تقويس مفرط في أسفل الظهر! يرجى تثبيت عضلات البطن.',
      'تنبيه: المدى الحركي غير مكتمل (ناقص 15 درجة عن الهدف المحدد).',
      'تنبيه: حركة سريعة ومفاجئة، حافظ على التحكم والبطء أثناء النزول.',
    ];
    const errorsEn = [
      'Warning: Excessive lumbar overarching detected! Keep core engaged.',
      'Warning: Incomplete Range of Motion (15° short of target).',
      'Warning: Movement too abrupt. Maintain slow, controlled cadence.',
    ];
    const chosen =
      language === 'ar'
        ? errorsAr[Math.floor(Math.random() * errorsAr.length)]
        : errorsEn[Math.floor(Math.random() * errorsEn.length)];
    setFeedbackMessage(chosen);
  };

  const handleTriggerPainGuard = () => {
    setPainGuardActive(true);
    setFeedbackState('incorrect');
    setFeedbackMessage(
      language === 'ar'
        ? 'تم تفعيل نظام الحماية الذكي (Smart Pain Guard): تم إيقاف التمرين فوراً وإرسال إشعار للطبيب المعالج لاحتواء الألم.'
        : 'Smart Pain Guard activated: Exercise paused immediately and treating doctor notified.'
    );
    if (onPainGuardTriggered) {
      onPainGuardTriggered();
    }
  };

  const handleReset = () => {
    setCorrectReps(0);
    setIsCompleted(false);
    setPainGuardActive(false);
    setFeedbackState('idle');
    setFeedbackMessage('');
    setCurrentStepIndex(0);
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-md space-y-6">
      {/* Exercise Title & Joint Specs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <span className="text-xs font-bold text-raha-gold-600 dark:text-raha-gold-400 block mb-1">
            {language === 'ar' ? 'التمرين التأهيلي الحركي' : 'Prescribed Rehabilitation Exercise'}
          </span>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
            {language === 'ar' ? exercise.titleAr : exercise.titleEn}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {language === 'ar' ? 'المنطقة المستهدفة: ' : 'Target Area: '}
            <span className="font-semibold">{exercise.targetArea}</span> • {exercise.frequency}
          </p>
        </div>

        {/* Repetition Counter Badge */}
        <div className="flex items-center gap-2">
          <div className="px-4 py-2 rounded-2xl bg-amber-50 dark:bg-slate-800 border-2 border-raha-gold-400 text-center">
            <span className="text-[10px] text-slate-500 dark:text-slate-400 block font-semibold">
              {t('correctRepetition')}
            </span>
            <span className="text-xl font-black text-slate-900 dark:text-white font-mono">
              <span className="text-raha-gold-600 dark:text-raha-gold-400">{correctReps}</span> / {targetReps}
            </span>
          </div>

          <button
            onClick={handleReset}
            className="p-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white transition-colors"
            title={language === 'ar' ? 'إعادة ضبط العداد' : 'Reset Reps'}
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Sequential Instructional Images Display (5-6 images as strictly required) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
          <span>
            {language === 'ar' ? 'خطوات الأداء المتسلسلة مصورة:' : 'Sequential Exercise Instruction Images:'}
          </span>
          <span className="text-raha-gold-600 dark:text-raha-gold-400 font-bold">
            {currentStepIndex + 1} / {exercise.imageUrls.length}
          </span>
        </div>

        {/* Image Showcase Card */}
        <div className="relative aspect-video sm:aspect-[21/9] rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-inner group">
          <Image
            src={exercise.imageUrls[currentStepIndex]}
            alt={`Step ${currentStepIndex + 1}`}
            fill
            className="object-cover transition-opacity duration-300"
          />

          {/* Stepper Carousel Controls */}
          <div className="absolute inset-y-0 start-2 flex items-center">
            <button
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
              onClick={() =>
                setCurrentStepIndex((prev) => (prev + 1) % exercise.imageUrls.length)
              }
              className="p-2 rounded-full bg-black/60 hover:bg-black/80 text-white shadow-md transition-all"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Step Label Overlay */}
          <div className="absolute bottom-3 start-3 end-3 bg-black/75 backdrop-blur-sm p-2.5 rounded-xl text-white text-xs">
            <p className="font-semibold">
              {language === 'ar'
                ? exercise.instructionStepsAr[currentStepIndex] || `الخطوة ${currentStepIndex + 1}`
                : exercise.instructionStepsEn[currentStepIndex] || `Step ${currentStepIndex + 1}`}
            </p>
          </div>
        </div>

        {/* Thumbnail Preview Bar */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {exercise.imageUrls.map((url, idx) => (
            <button
              key={idx}
              onClick={() => setCurrentStepIndex(idx)}
              className={`relative w-16 h-12 rounded-xl overflow-hidden shrink-0 border-2 transition-all ${
                currentStepIndex === idx
                  ? 'border-raha-gold-500 scale-105 shadow-md'
                  : 'border-transparent opacity-60 hover:opacity-100'
              }`}
            >
              <Image src={url} alt={`Thumb ${idx + 1}`} fill className="object-cover" />
            </button>
          ))}
        </div>
      </div>

      {/* Semantic Visual Indicators (Green for Success, Red for Errors) */}
      {feedbackState === 'correct' && !isCompleted && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border-2 border-emerald-500 text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-3 animate-fadeIn">
          <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
          <div className="flex-1">
            <p className="font-bold">{t('correctRepetition')}!</p>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
              {feedbackMessage}
            </p>
          </div>
        </div>
      )}

      {feedbackState === 'incorrect' && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border-2 border-red-500 text-red-800 dark:text-red-200 text-xs flex items-center gap-3 animate-fadeIn">
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
          <div className="flex-1">
            <p className="font-bold">{t('incorrectRepetition')}!</p>
            <p className="text-[11px] text-red-700 dark:text-red-300 mt-0.5">
              {feedbackMessage}
            </p>
          </div>
        </div>
      )}

      {/* Completed Success Banner */}
      {isCompleted && (
        <div className="p-5 rounded-2xl bg-gradient-to-r from-emerald-500/10 via-amber-500/10 to-emerald-500/10 border-2 border-emerald-500 text-center space-y-2">
          <Award className="w-10 h-10 text-emerald-600 mx-auto" />
          <h4 className="text-base font-black text-slate-900 dark:text-white">
            {t('exerciseCompleteSuccess')}
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto">
            {language === 'ar'
              ? `تم تسجيل ${targetReps} تكرارات بنجاح داخل سجلك الطبي وتحديث زوايا المدى الحركي للمفصل.`
              : `All ${targetReps} reps completed with approved range of motion and saved to medical record.`}
          </p>
        </div>
      )}

      {/* Smart Pain Guard Active Banner */}
      {painGuardActive && (
        <div className="p-4 rounded-2xl bg-amber-500/20 border-2 border-amber-600 text-amber-950 dark:text-amber-100 text-xs space-y-2">
          <div className="flex items-center gap-2 font-bold">
            <ShieldAlert className="w-5 h-5 text-amber-600" />
            <span>Smart Pain Guard: الأمان الطبي أولاً</span>
          </div>
          <p className="text-[11px]">
            {language === 'ar'
              ? 'تم إيقاف الجلسة فوراً لمنع تفاقم الألم وإشعار الطبيب بموقع وشدة الشكوى لتقييم تعديل برنامج التمرين.'
              : 'Exercise paused to prevent acute flare-up. Doctor notified to adjust rehabilitation intensity.'}
          </p>
        </div>
      )}

      {/* Interactive Controls & Simulation Tools */}
      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
          <span>
            {language === 'ar' ? 'أدوات المراقبة وتقييم التكرارات:' : 'Monitoring & Repetition Evaluation:'}
          </span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-raha-gold-100 dark:bg-raha-gold-950/60 text-raha-gold-800 dark:text-raha-gold-300 font-bold">
            {language === 'ar' ? 'جاهز للمراقبة الذكية' : 'CV Ready Foundation'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          {/* Simulate Correct Rep */}
          <button
            onClick={handleSimulateCorrectRep}
            disabled={isCompleted || painGuardActive}
            className="py-2.5 px-3 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm disabled:opacity-40 transition-all flex items-center justify-center gap-1.5 active:scale-95"
          >
            <CheckCircle className="w-4 h-4" />
            <span>{language === 'ar' ? 'محاكاة تكرار صحيح (+1)' : 'Simulate Correct Rep (+1)'}</span>
          </button>

          {/* Simulate Incorrect Movement */}
          <button
            onClick={handleSimulateIncorrectRep}
            disabled={isCompleted || painGuardActive}
            className="py-2.5 px-3 rounded-xl font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 disabled:opacity-40 transition-all flex items-center justify-center gap-1.5 active:scale-95"
          >
            <AlertTriangle className="w-4 h-4 text-red-500" />
            <span>{language === 'ar' ? 'محاكاة حركة خاطئة' : 'Simulate Faulty Movement'}</span>
          </button>

          {/* Trigger Smart Pain Guard */}
          <button
            onClick={handleTriggerPainGuard}
            disabled={painGuardActive}
            className="py-2.5 px-3 rounded-xl font-bold bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800 disabled:opacity-40 transition-all flex items-center justify-center gap-1.5 active:scale-95"
          >
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            <span>{language === 'ar' ? 'حارس الألم (Smart Pain Guard)' : 'Smart Pain Guard'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
