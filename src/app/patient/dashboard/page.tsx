'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { Booking, Doctor } from '@/lib/types';
import {
  Calendar,
  Clock,
  Video,
  Building,
  PhoneCall,
  MessageCircle,
  Activity,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  AlertCircle,
  PlusCircle,
  Stethoscope,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';

export default function PatientDashboard() {
  const { t, language, direction } = useLanguage();
  const { user } = useAuth();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchBookings();
  }, [user]);

  const fetchBookings = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/bookings');
      const data = await res.json();
      if (data.success) {
        setBookings(data.bookings);
      }
    } catch (err) {
      console.error('Error fetching bookings', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-10 transition-colors">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Top Header Card */}
        <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 block mb-1">
              {language === 'ar' ? 'بوابة المريض والتأهيل الحركي' : 'Patient Rehabilitation Portal'}
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
              {language === 'ar'
                ? `مرحباً، ${user?.name || 'بك'}`
                : `Welcome, ${user?.name || 'Patient'}`}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {t('brandSlogan')} • {language === 'ar' ? 'متابعة مباشرة لجلساتك وتمارينك العلاجية' : 'Direct tracking of your sessions and exercises'}
            </p>
          </div>

          <Link
            href="/doctors"
            className="flex items-center gap-2 px-5 py-3 rounded-2xl font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 shadow-md text-xs sm:text-sm active:scale-95 transition-all"
          >
            <PlusCircle className="w-4 h-4" />
            <span>{t('bookNow')}</span>
          </Link>
        </div>

        {/* Remote follow-up reassurance note */}
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <Activity className="w-4 h-4 text-raha-gold-600 shrink-0" />
          <span>{t('remoteFollowupNotice')}</span>
        </div>

        {/* Bookings List Section */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-5 h-5 text-raha-gold-500" />
              <span>{t('myBookings')}</span>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                {bookings.length}
              </span>
            </h2>
          </div>

          {loading ? (
            <div className="space-y-4">
              {[1, 2].map((i) => (
                <div key={i} className="h-44 rounded-3xl bg-white dark:bg-slate-900 animate-pulse border border-slate-200 dark:border-slate-800"></div>
              ))}
            </div>
          ) : bookings.length > 0 ? (
            <div className="space-y-4">
              {bookings.map((booking) => {
                const isApproved = booking.status === 'approved';
                const isPending = booking.status === 'pending';

                return (
                  <div
                    key={booking.id}
                    className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md transition-all space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-3">
                        <div className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-slate-800 border border-amber-200 dark:border-slate-700 text-center">
                          <span className="text-[10px] text-slate-400 block">{t('bookingNumberLabel')}</span>
                          <span className="text-sm font-black text-slate-900 dark:text-white tracking-wider">
                            {booking.bookingNumber}
                          </span>
                        </div>

                        <div>
                          <h3 className="text-base font-bold text-slate-900 dark:text-white">
                            {booking.doctorName}
                          </h3>
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className="flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5 text-raha-gold-500" />
                              {booking.date}
                            </span>
                            <span>•</span>
                            <span className="flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-slate-400" />
                              {booking.timeSlot}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Status Badge */}
                      <div>
                        {isApproved ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            <span>{t('approved')}</span>
                          </span>
                        ) : isPending ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            <Clock3 className="w-4 h-4 text-raha-gold-600" />
                            <span>{t('pending')} ({language === 'ar' ? 'بانتظار موافقة الطبيب' : 'Awaiting Doctor'})</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300">
                            <AlertCircle className="w-4 h-4 text-red-600" />
                            <span>{t('rejected')}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Middle details: Appointment type & price & complaint */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                        {booking.appointmentType === 'online' ? (
                          <>
                            <Video className="w-4 h-4 text-emerald-500" />
                            <span>{t('onlineAppointment')}</span>
                          </>
                        ) : (
                          <>
                            <Building className="w-4 h-4 text-raha-gold-500" />
                            <span>{t('physicalAppointment')}</span>
                          </>
                        )}
                      </div>

                      <div className="text-slate-700 dark:text-slate-300">
                        <span className="text-slate-400">{t('totalPrice')}: </span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {booking.price} {t('egp')}
                        </span>
                      </div>

                      <div className="text-slate-500 dark:text-slate-400 truncate">
                        <span>{language === 'ar' ? 'الشكوى: ' : 'Complaint: '}</span>
                        <span className="italic">{booking.complaintSummary}</span>
                      </div>
                    </div>

                    {/* Doctor notes if present */}
                    {booking.doctorNotes && (
                      <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-700 dark:text-slate-300">
                        <span className="font-bold text-raha-gold-700 dark:text-raha-gold-300">
                          {language === 'ar' ? 'ملاحظات الطبيب: ' : 'Doctor Notes: '}
                        </span>
                        <span>{booking.doctorNotes}</span>
                      </div>
                    )}

                    {/* Action buttons: Follow-up workspace & Direct contact */}
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      {/* Direct Phone & WhatsApp */}
                      <div className="flex items-center gap-2">
                        <a
                          href="tel:+201012345678"
                          className="flex items-center gap-1.5 py-1.5 px-3 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 transition-colors"
                        >
                          <PhoneCall className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          <span>{t('callDoctor')}</span>
                        </a>

                        <a
                          href="https://wa.me/201012345678"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1.5 py-1.5 px-3 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                          <span>{t('whatsappDoctor')}</span>
                        </a>
                      </div>

                      {/* Enter Follow-up Workspace */}
                      {isApproved ? (
                        <Link
                          href={`/workspace/${booking.id}`}
                          className="flex items-center gap-2 py-2 px-4 rounded-xl text-xs font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 shadow-sm active:scale-95 transition-all"
                        >
                          <Activity className="w-4 h-4" />
                          <span>{t('myWorkspace')}</span>
                          {direction === 'rtl' ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        </Link>
                      ) : (
                        <span className="text-xs text-slate-400 italic">
                          {language === 'ar'
                            ? 'تتاح مساحة المتابعة تلقائياً بمجرد اعتماد الطبيب للحجز'
                            : 'Workspace opens automatically upon doctor approval'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-12 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 space-y-3">
              <Calendar className="w-12 h-12 text-slate-300 mx-auto" />
              <h3 className="text-base font-bold text-slate-800 dark:text-white">
                {language === 'ar' ? 'لا توجد حجوزات مسجلة حتى الآن' : 'No bookings registered yet'}
              </h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                {language === 'ar'
                  ? 'ابدأ بالبحث عن أخصائي العلاج الطبيعي المناسب لحالتك واحجز أولى جلساتك.'
                  : 'Start searching for the right physiotherapist and book your first session.'}
              </p>
              <Link
                href="/doctors"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-raha-gold-500 text-slate-950 shadow-md"
              >
                {t('findDoctor')}
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
