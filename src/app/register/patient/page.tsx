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
import { GOVERNORATES } from '@/data/specialties';
import {
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  AlertCircle,
} from 'lucide-react';

export default function PatientRegisterPage() {
  const { t, language, direction } = useLanguage();
  const { signUpPatient } = useAuth();
  const router = useRouter();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [age, setAge] = useState<number>(30);
  const [gender, setGender] = useState<'male' | 'female'>('male');
  const [governorate, setGovernorate] = useState('cairo');
  const [conditions, setConditions] = useState('');
  const [password, setPassword] = useState('');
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || confirmationSent || cooldownSeconds > 0) return;
    setLoading(true);
    setErrorMsg('');
    setConfirmationSent(false);

    try {
      const medicalConditions = conditions
        ? conditions
            .split(/[،,]/)
            .map((c) => c.trim())
            .filter(Boolean)
        : [];

      const result = await signUpPatient({
        name,
        email,
        password,
        phone,
        age: Number(age),
        gender,
        governorate,
        medicalConditions,
      });

      if (!result.success) {
        if (result.errorCode === 'duplicate_email') {
          setErrorMsg(getDuplicateEmailMessage(language, 'patient'));
        } else if (result.errorCode === 'email_rate_limit') {
          const waitSeconds =
            result.retryAfterSeconds ?? EMAIL_RATE_LIMIT_COOLDOWN_SECONDS;
          setCooldownSeconds(waitSeconds);
          setErrorMsg(getEmailRateLimitMessage(language, waitSeconds));
        } else {
          setErrorMsg(
            result.error ||
              (language === 'ar'
                ? 'تعذر إنشاء الحساب. يرجى المحاولة مرة أخرى.'
                : 'Failed to create account. Please try again.')
          );
        }
        return;
      }

      if (result.needsEmailConfirmation) {
        setConfirmationSent(true);
        return;
      }

      router.push('/patient/dashboard');
      router.refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Registration failed';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50/30 to-white dark:from-slate-950 dark:to-slate-900 py-16 px-4 sm:px-6 lg:px-8 flex items-center justify-center transition-colors">
      <div className="w-full max-w-xl space-y-6">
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
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">
            {t('patientRegistrationTitle')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('patientRegistrationSubtitle')}
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-800 shadow-xl space-y-4"
        >
          {confirmationSent && (
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <div className="space-y-1">
                <p className="font-bold">
                  {language === 'ar'
                    ? 'تم إنشاء حسابك! يرجى تأكيد بريدك الإلكتروني.'
                    : 'Account created! Please confirm your email.'}
                </p>
                <p>
                  {language === 'ar'
                    ? 'أرسلنا رابط التفعيل إلى بريدك الإلكتروني. بعد الضغط على الرابط سيتم توجيهك تلقائياً للوحة التحكم.'
                    : 'We sent a confirmation link to your email address. Click it to activate your account and enter your dashboard.'}
                </p>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Full Name */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t('fullName')} *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={language === 'ar' ? 'محمد مصطفى كامل' : 'Mohamed Mostafa'}
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Email & Phone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('email')} *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('phoneNumber')} *
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+20 100 000 0000"
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* Age, Gender, Governorate */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('age')} *
              </label>
              <input
                type="number"
                required
                min={1}
                max={120}
                value={age}
                onChange={(e) => setAge(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('gender')} *
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as 'male' | 'female')}
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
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
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {GOVERNORATES.map((g) => (
                  <option key={g.id} value={g.id}>
                    {language === 'ar' ? g.nameAr : g.nameEn}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Medical Conditions */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {language === 'ar' ? 'المشاكل الصحية / التشخيص السابق' : 'Known Conditions / Previous Diagnosis'}
            </label>
            <input
              type="text"
              value={conditions}
              onChange={(e) => setConditions(e.target.value)}
              placeholder={
                language === 'ar'
                  ? 'مثال: آلام أسفل الظهر، خشونة ركبة، تأهيل ما بعد كسر'
                  : 'e.g. Lower back pain, knee arthritis, post-fracture'
              }
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {/* Password */}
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
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading || confirmationSent || cooldownSeconds > 0}
            className="w-full py-3 rounded-xl font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md text-xs sm:text-sm flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-50"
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
                <span>{language === 'ar' ? 'إتمام إنشاء الحساب وبدء العلاج' : 'Complete Registration'}</span>
                {direction === 'rtl' ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </>
            )}
          </button>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
            <span>{t('alreadyHaveAccount')} </span>
            <Link href="/login" className="font-bold text-emerald-600 dark:text-emerald-400 hover:underline">
              {t('login')}
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
