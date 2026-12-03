'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { Booking } from '@/lib/types';
import {
  Stethoscope,
  Calendar,
  Clock,
  Video,
  Building,
  PhoneCall,
  MessageCircle,
  Activity,
  CheckCircle,
  XCircle,
  Users,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  ChevronLeft,
  Sparkles,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import DoctorAvailabilityManager from '@/components/DoctorAvailabilityManager';

export default function DoctorDashboard() {
  const { t, language, direction } = useLanguage();
  const { user } = useAuth();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    fetchDoctorBookings();
  }, [user]);

  const fetchDoctorBookings = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/bookings');
      const data = await res.json();
      if (data.success) {
        setBookings(data.bookings);
      }
    } catch (err) {
      console.error('Failed to load bookings', err);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateStatus = async (bookingId: string, newStatus: 'approved' | 'rejected') => {
    setUpdatingId(bookingId);
    try {
      const res = await fetch(`/api/bookings/${bookingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: newStatus,
          doctorNotes:
            newStatus === 'approved'
              ? (language === 'ar'
                  ? 'تم قبول طلب الحجز وتأكيد الموعد. مساحة المتابعة الطبية المشتركة مفتوحة الآن.'
                  : 'Booking confirmed by doctor. Shared workspace is now active.')
              : (language === 'ar' ? 'تعذر تأكيد الموعد في هذا التوقيت.' : 'Booking declined.'),
        }),
      });

      const data = await res.json();
      if (data.success) {
        setBookings((prev) =>
          prev.map((b) => (b.id === bookingId ? { ...b, status: newStatus } : b))
        );
        if (newStatus === 'approved') {
          confetti({
            particleCount: 70,
            spread: 60,
            origin: { y: 0.6 },
            colors: ['#10B981', '#D99427'],
          });
        }
      }
    } catch (err) {
      console.error('Update status failed', err);
    } finally {
      setUpdatingId(null);
    }
  };

  const pendingCount = bookings.filter((b) => b.status === 'pending').length;
  const approvedCount = bookings.filter((b) => b.status === 'approved').length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-10 transition-colors">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Doctor Header Profile Banner */}
        <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-amber-100 dark:bg-slate-800 border-2 border-raha-gold-400 text-raha-gold-600 flex items-center justify-center shrink-0">
              <Stethoscope className="w-8 h-8" />
            </div>
            <div>
              <span className="text-xs font-bold text-raha-gold-600 dark:text-raha-gold-400 block mb-0.5">
                {language === 'ar' ? 'لوحة تحكم الطبيب المعالج' : 'Treating Doctor Dashboard'}
              </span>
              <h1 className="text-2xl font-black text-slate-900 dark:text-white">
                {user?.name || (language === 'ar' ? 'د. كريم عبد الرحمن الهواري' : 'Dr. Karim El-Hawary')}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {language === 'ar'
                  ? 'إدارة حجوزات الكشف، اعتماد طلبات المرضى، والإشراف على التمارين والمتابعة عن بعد'
                  : 'Manage bookings, approve patient requests, and supervise remote rehabilitation'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="px-4 py-2 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-center">
              <span className="text-[10px] text-amber-800 dark:text-amber-300 font-bold block">
                {language === 'ar' ? 'طلبات قيد المراجعة' : 'Pending Requests'}
              </span>
              <span className="text-lg font-black text-amber-900 dark:text-white">
                {pendingCount}
              </span>
            </div>

            <div className="px-4 py-2 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-center">
              <span className="text-[10px] text-emerald-800 dark:text-emerald-300 font-bold block">
                {language === 'ar' ? 'حالات قيد المتابعة' : 'Active Follow-ups'}
              </span>
              <span className="text-lg font-black text-emerald-900 dark:text-white">
                {approvedCount}
              </span>
            </div>
          </div>
        </div>

        {/* Reassurance Rule Card */}
        <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 flex items-center gap-2">
          <Activity className="w-4 h-4 text-blue-600 shrink-0" />
          <span>
            {language === 'ar'
              ? 'مبدأ المتابعة المستمرة: بمجرد اعتماد الحجز، تصبح الطبيب المعالج للمريض، وتتاح لك مساحة المتابعة المشتركة لإرسال التمارين والتعليمات الطبية.'
              : 'Continuous Follow-up Rule: Approving a booking establishes the patient-doctor relationship and unlocks the shared follow-up workspace.'}
          </span>
        </div>

        {/* Bookings Queue */}
        <div className="space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Calendar className="w-5 h-5 text-raha-gold-500" />
            <span>{language === 'ar' ? 'طلبات الحجز والمتابعة الواردة' : 'Incoming Booking Requests'}</span>
          </h2>

          {loading ? (
            <div className="space-y-4">
              {[1, 2].map((i) => (
                <div key={i} className="h-44 rounded-3xl bg-white dark:bg-slate-900 animate-pulse border border-slate-200 dark:border-slate-800"></div>
              ))}
            </div>
          ) : bookings.length > 0 ? (
            <div className="space-y-4">
              {bookings.map((booking) => {
                const isPending = booking.status === 'pending';
                const isApproved = booking.status === 'approved';

                return (
                  <div
                    key={booking.id}
                    className={`p-6 rounded-3xl bg-white dark:bg-slate-900 border transition-all space-y-4 ${
                      isPending
                        ? 'border-amber-300 dark:border-amber-800/80 shadow-md ring-1 ring-amber-300/30'
                        : 'border-slate-200 dark:border-slate-800 shadow-sm'
                    }`}
                  >
                    {/* Top Row: Patient Info + Booking No + Status */}
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center font-bold text-slate-700 dark:text-slate-300">
                          <Users className="w-6 h-6 text-raha-gold-600" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-bold text-slate-900 dark:text-white">
                              {booking.patientName}
                            </h3>
                            <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 font-bold text-slate-600 dark:text-slate-300">
                              {booking.bookingNumber}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            📞 {booking.patientPhone} • {booking.date} ({booking.timeSlot})
                          </p>
                        </div>
                      </div>

                      {/* Status */}
                      <div>
                        {isApproved ? (
                          <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5">
                            <CheckCircle className="w-4 h-4 text-emerald-600" />
                            <span>{t('approved')} (حالة متابعة نشطة)</span>
                          </span>
                        ) : isPending ? (
                          <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800 flex items-center gap-1.5">
                            <Clock className="w-4 h-4 text-raha-gold-600" />
                            <span>{language === 'ar' ? 'طلب جديد ينتظر موافقتك' : 'Pending Approval'}</span>
                          </span>
                        ) : (
                          <span className="px-3 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300">
                            {t('rejected')}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Middle: Appointment type & Complaint */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 dark:bg-slate-800/60 p-3 rounded-2xl">
                      <div>
                        <span className="text-slate-400 block">{t('appointmentTypeLabel')}:</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1 mt-0.5">
                          {booking.appointmentType === 'online' ? (
                            <>
                              <Video className="w-3.5 h-3.5 text-emerald-500" />
                              {t('onlineAppointment')}
                            </>
                          ) : (
                            <>
                              <Building className="w-3.5 h-3.5 text-raha-gold-500" />
                              {t('physicalAppointment')}
                            </>
                          )}
                        </span>
                      </div>

                      <div>
                        <span className="text-slate-400 block">{t('totalPrice')}:</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">
                          {booking.price} {t('egp')}
                        </span>
                      </div>

                      <div>
                        <span className="text-slate-400 block">{language === 'ar' ? 'شكوى وأعراض المريض:' : 'Chief Complaint:'}</span>
                        <span className="font-medium text-slate-800 dark:text-slate-200 mt-0.5 block italic truncate">
                          &quot;{booking.complaintSummary}&quot;
                        </span>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                      {/* Patient Call & WhatsApp */}
                      <div className="flex items-center gap-2">
                        <a
                          href={`tel:${booking.patientPhone}`}
                          className="flex items-center gap-1.5 py-1.5 px-3 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 transition-colors"
                        >
                          <PhoneCall className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          <span>{language === 'ar' ? 'اتصال بالمريض' : 'Call Patient'}</span>
                        </a>

                        <a
                          href={`https://wa.me/${booking.patientPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                            `مرحباً ${booking.patientName}، بخصوص حجزك رقم ${booking.bookingNumber} على منصة Raha تك.`
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1.5 py-1.5 px-3 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                          <span>{language === 'ar' ? 'واتساب المريض' : 'WhatsApp'}</span>
                        </a>
                      </div>

                      {/* Approval / Rejection or Workspace Entry */}
                      <div className="flex items-center gap-2">
                        {isPending ? (
                          <>
                            <button
                              onClick={() => handleUpdateStatus(booking.id, 'rejected')}
                              disabled={updatingId === booking.id}
                              className="px-3 py-2 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                            >
                              {language === 'ar' ? 'اعتذار عن الموعد' : 'Decline'}
                            </button>

                            <button
                              onClick={() => handleUpdateStatus(booking.id, 'approved')}
                              disabled={updatingId === booking.id}
                              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm active:scale-95 transition-all"
                            >
                              <CheckCircle className="w-4 h-4" />
                              <span>{language === 'ar' ? 'اعتماد الحجز وقبول الحالة' : 'Approve Booking'}</span>
                            </button>
                          </>
                        ) : isApproved ? (
                          <Link
                            href={`/workspace/${booking.id}`}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 shadow-sm active:scale-95 transition-all"
                          >
                            <Activity className="w-4 h-4" />
                            <span>{language === 'ar' ? 'دخول مساحة المتابعة وإدارة التمارين' : 'Enter Follow-up Workspace'}</span>
                            {direction === 'rtl' ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-12 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 space-y-3">
              <Calendar className="w-12 h-12 text-slate-300 mx-auto" />
              <h3 className="text-base font-bold text-slate-800 dark:text-white">
                {language === 'ar' ? 'لا توجد طلبات حجز جديدة حالياً' : 'No incoming bookings currently'}
              </h3>
            </div>
          )}
        </div>

        {/* Manage Doctor Availability & Schedule */}
        <DoctorAvailabilityManager />
      </div>
    </div>
  );
}
