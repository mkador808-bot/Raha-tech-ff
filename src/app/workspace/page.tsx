'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import type { Booking } from '@/lib/types';

export default function WorkspaceIndexPage() {
  const router = useRouter();
  const { language } = useLanguage();
  const { role } = useAuth();
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadLatestWorkspace() {
      try {
        const res = await fetch('/api/bookings', { cache: 'no-store' });
        const data = await res.json();
        if (!active) return;
        const bookings: Booking[] = data?.success ? data.bookings : [];
        const preferred =
          bookings.find((b) => b.status === 'approved') ?? bookings[0];
        if (preferred) {
          router.replace(`/workspace/${preferred.id}`);
        } else {
          setEmpty(true);
        }
      } catch {
        if (active) setEmpty(true);
      }
    }
    void loadLatestWorkspace();
    return () => {
      active = false;
    };
  }, [router]);

  if (empty) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-3xl p-8 border border-slate-200 dark:border-slate-800 text-center space-y-4 shadow-sm">
          <h1 className="text-lg font-black text-slate-900 dark:text-white">
            {language === 'ar'
              ? 'لا توجد جلسات تأهيل نشطة بعد'
              : 'No Active Rehabilitation Workspace Yet'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {language === 'ar'
              ? 'احجز موعداً مع أخصائي علاج طبيعي معتمد لفتح مساحة المتابعة والتأهيل الخاصة بك.'
              : 'Book an appointment with a verified physiotherapist to open your shared rehabilitation workspace.'}
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Link
              href={role === 'doctor' ? '/doctor/dashboard' : '/doctors'}
              className="px-5 py-2.5 rounded-xl bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 font-bold text-xs"
            >
              {role === 'doctor'
                ? language === 'ar'
                  ? 'لوحة تحكم الطبيب'
                  : 'Doctor Dashboard'
                : language === 'ar'
                  ? 'تصفح الأطباء'
                  : 'Browse Doctors'}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
      <div className="text-center text-xs font-semibold text-slate-500">
        {language === 'ar'
          ? 'جاري فتح مساحة المتابعة الطبية...'
          : 'Loading Follow-Up Workspace...'}
      </div>
    </div>
  );
}
