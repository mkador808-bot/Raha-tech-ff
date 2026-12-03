'use client';

import React, { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { PostSessionFeedback } from '@/lib/types';
import {
  MessageSquare,
  Send,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  HeartCrack,
  Flame,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface PostSessionSurveyProps {
  bookingId: string;
  onSubmitted?: (feedback: PostSessionFeedback) => void;
}

export default function PostSessionSurvey({
  bookingId,
  onSubmitted,
}: PostSessionSurveyProps) {
  const { t, language } = useLanguage();

  const [experiencedPain, setExperiencedPain] = useState<boolean>(false);
  const [painLocation, setPainLocation] = useState('');
  const [painLevel, setPainLevel] = useState<number>(2);
  const [difficultyLevel, setDifficultyLevel] = useState<'easy' | 'moderate' | 'hard'>('moderate');
  const [comments, setComments] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [painGuard, setPainGuard] = useState<{
    severity: string;
    should_stop_session: boolean;
    guidance_ar: string;
    guidance_en: string;
    clinical_disclaimer?: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);

    try {
      const response = await fetch(`/api/workspace/${bookingId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_feedback',
          sessionDate: new Date().toISOString().split('T')[0],
          experiencedPain,
          painLocation: experiencedPain ? painLocation : 'لا يوجد ألم',
          painLevel: experiencedPain ? painLevel : 0,
          difficultyLevel,
          patientComments: comments,
        }),
      });

      const data = await response.json();
      if (data.success && data.feedback) {
        setSubmitted(true);
        if (data.painGuard) {
          setPainGuard(data.painGuard);
        }
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.6 },
          colors: ['#D99427', '#10B981'],
        });
        if (onSubmitted) {
          onSubmitted(data.feedback);
        }
      }
    } catch (err) {
      console.error('Error submitting feedback', err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
      <div className="flex items-center gap-2">
        <div className="p-2.5 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-raha-gold-600">
          <Sparkles className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {t('postSessionSurveyTab')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {language === 'ar'
              ? 'أسئلة متابعة ذكية لتقييم استجابة جسمك بعد إنهاء الجلسة وإرسالها لطبيبك المعالج'
              : 'Post-session AI evaluation questions organized into a clinical report for your doctor'}
          </p>
        </div>
      </div>

      {painGuard && (
        <div
          className={`p-4 rounded-2xl border text-xs space-y-1.5 ${
            painGuard.should_stop_session
              ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-800 dark:text-red-200'
              : painGuard.severity === 'caution'
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          <div className="font-bold flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              {language === 'ar' ? 'تقييم حارس الألم الذكي (Smart Pain Guard):' : 'Smart Pain Guard Assessment:'}{' '}
              {painGuard.severity.toUpperCase()}
            </span>
          </div>
          <p>{language === 'ar' ? painGuard.guidance_ar : painGuard.guidance_en}</p>
        </div>
      )}

      {!submitted ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Question 1: Experienced pain */}
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-2">
              {language === 'ar'
                ? '١. هل شعرت بأي ألم أو انزعاج أثناء أداء التمرين؟'
                : '1. Did you experience pain during any particular exercise?'}
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setExperiencedPain(false)}
                className={`py-2 px-4 rounded-xl border text-xs font-bold transition-all ${
                  !experiencedPain
                    ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                {language === 'ar' ? 'لا، لم أشعر بألم' : 'No pain felt'}
              </button>

              <button
                type="button"
                onClick={() => setExperiencedPain(true)}
                className={`py-2 px-4 rounded-xl border text-xs font-bold transition-all ${
                  experiencedPain
                    ? 'border-red-500 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                {language === 'ar' ? 'نعم، شعرت بألم' : 'Yes, experienced pain'}
              </button>
            </div>
          </div>

          {/* If experienced pain: location and intensity */}
          {experiencedPain && (
            <div className="p-4 rounded-2xl bg-red-50/50 dark:bg-red-950/20 border border-red-200 dark:border-red-800 space-y-3 animate-fadeIn">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {language === 'ar' ? 'أين شعرت بالألم بالتحديد؟' : 'Where exactly did you feel the pain?'}
                </label>
                <input
                  type="text"
                  required={experiencedPain}
                  value={painLocation}
                  onChange={(e) => setPainLocation(e.target.value)}
                  placeholder={
                    language === 'ar'
                      ? 'مثال: أسفل الظهر في الجانب الأيمن، خلف الركبة...'
                      : 'e.g. Lower back right side, behind knee...'
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-raha-gold-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  <span>{language === 'ar' ? 'درجة شدة الألم (من 1 إلى 10):' : 'Pain Level (1 to 10):'}</span>
                  <span className="font-bold text-red-600 dark:text-red-400 font-mono text-sm">
                    {painLevel} / 10
                  </span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="10"
                  value={painLevel}
                  onChange={(e) => setPainLevel(Number(e.target.value))}
                  className="w-full accent-red-600"
                />
              </div>
            </div>
          )}

          {/* Difficulty Level */}
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-2">
              {language === 'ar' ? '٢. كيف تقيم درجة صعوبة التمارين؟' : '2. How would you rate the exercise difficulty?'}
            </label>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {(['easy', 'moderate', 'hard'] as const).map((diff) => (
                <button
                  key={diff}
                  type="button"
                  onClick={() => setDifficultyLevel(diff)}
                  className={`py-2 px-3 rounded-xl border font-bold capitalize transition-all ${
                    difficultyLevel === diff
                      ? 'border-raha-gold-500 bg-amber-50 dark:bg-amber-950/40 text-raha-gold-800 dark:text-raha-gold-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {diff === 'easy'
                    ? (language === 'ar' ? 'سهلة ومريحة' : 'Easy')
                    : diff === 'moderate'
                    ? (language === 'ar' ? 'متوسطة ومناسبة' : 'Moderate')
                    : (language === 'ar' ? 'صعبة ومجهدة' : 'Challenging')}
                </button>
              ))}
            </div>
          </div>

          {/* Additional Comments */}
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
              {language === 'ar' ? '٣. أي ملاحظات أخرى تود إبلاغ الطبيب بها؟' : '3. Additional notes for your doctor:'}
            </label>
            <textarea
              rows={2}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder={
                language === 'ar'
                  ? 'مثال: شعرت بمرونة أفضل بعد الجلسة، أو أحتاج لمراجعة وضعية الرقبة...'
                  : 'e.g. Felt smoother mobility after session...'
              }
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-raha-gold-500"
            ></textarea>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 shadow-md text-xs sm:text-sm flex items-center justify-center gap-2 active:scale-95 transition-all"
          >
            {submitting ? (
              <span>{t('loading')}</span>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>{language === 'ar' ? 'إرسال التقرير للطبيب المعالج' : 'Send Follow-up Report to Doctor'}</span>
              </>
            )}
          </button>
        </form>
      ) : (
        <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
          <h4 className="text-sm font-bold text-emerald-900 dark:text-emerald-100">
            {language === 'ar' ? 'تم إرسال إجاباتك للطبيب المعالج بنجاح' : 'Feedback Successfully Sent to Doctor'}
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-300 max-w-sm mx-auto">
            {language === 'ar'
              ? 'قام الذكاء الاصطناعي بتنظيم إجاباتك في تقرير متابعة وإتاحته لطبيبك لمراجعتها واستخدامها في تحديد خطة التمارين القادمة.'
              : 'AI organized your answers into a structured follow-up report for the treating doctor to guide subsequent sessions.'}
          </p>
        </div>
      )}
    </div>
  );
}
