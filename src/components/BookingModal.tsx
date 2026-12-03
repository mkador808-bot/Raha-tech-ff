'use client';

import React, { useState, useEffect } from 'react';
import { Doctor, AppointmentType } from '@/lib/types';
import type { AvailableDaySlots } from '@/lib/scheduling/slots';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import {
  X,
  Calendar,
  Clock,
  Video,
  Building,
  CheckCircle,
  FileText,
  AlertCircle,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import Link from 'next/link';

interface BookingModalProps {
  doctor: Doctor | null;
  isOpen: boolean;
  onClose: () => void;
  onBookingSuccess?: (bookingNumber: string) => void;
}

export default function BookingModal({
  doctor,
  isOpen,
  onClose,
  onBookingSuccess,
}: BookingModalProps) {
  const { t, language, direction } = useLanguage();
  const { user } = useAuth();

  const [appointmentType, setAppointmentType] = useState<AppointmentType>('physical');
  const [date, setDate] = useState('');
  const [timeSlot, setTimeSlot] = useState('');
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availableByType, setAvailableByType] = useState<{
    physical: AvailableDaySlots[];
    online: AvailableDaySlots[];
  }>({ physical: [], online: [] });
  const [complaint, setComplaint] = useState('');
  const [patientName, setPatientName] = useState(user?.name || '');
  const [patientPhone, setPatientPhone] = useState(user?.phone || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmedBooking, setConfirmedBooking] = useState<any | null>(null);

  useEffect(() => {
    if (!isOpen || !doctor) return;
    let active = true;
    setAvailabilityLoading(true);
    setErrorMsg('');
    fetch(`/api/doctors/${doctor.id}/availability?days=14`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (data.success) {
          setAvailableByType({
            physical: data.physical ?? [],
            online: data.online ?? [],
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setAvailabilityLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, doctor]);

  const activeDays =
    appointmentType === 'online' ? availableByType.online : availableByType.physical;
  const selectedDayObj = activeDays.find((d) => d.date === date) ?? activeDays[0] ?? null;
  const activeSlots = selectedDayObj?.slots ?? [];

  useEffect(() => {
    if (selectedDayObj) {
      if (date !== selectedDayObj.date) setDate(selectedDayObj.date);
      if (!selectedDayObj.slots.includes(timeSlot)) {
        setTimeSlot(selectedDayObj.slots[0] ?? '');
      }
    } else {
      setDate('');
      setTimeSlot('');
    }
  }, [appointmentType, selectedDayObj, date, timeSlot]);

  if (!isOpen || !doctor) return null;

  const currentPrice =
    appointmentType === 'online' ? doctor.pricing.online : doctor.pricing.inClinic;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!user || user.role !== 'patient') {
      setErrorMsg(
        language === 'ar'
          ? 'يرجى تسجيل الدخول بحساب مريض أولاً لإتمام الحجز.'
          : 'Please sign in with a patient account first to complete your booking.'
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doctorId: doctor.id,
          appointmentType,
          date,
          timeSlot,
          price: currentPrice,
          complaintSummary: complaint || (language === 'ar' ? 'فحص ومتابعة تأهيل حركي' : 'Rehabilitation assessment and follow-up'),
          specialtyId: doctor.primarySpecialty,
        }),
      });

      const data = await response.json();
      if (data.success) {
        setConfirmedBooking(data.booking);
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 },
          colors: ['#D99427', '#10B981', '#F59E0B'],
        });
        if (onBookingSuccess) {
          onBookingSuccess(data.booking.bookingNumber);
        }
      } else {
        setErrorMsg(
          data.error ||
            (language === 'ar' ? 'تعذر إتمام الحجز.' : 'Could not complete booking.')
        );
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Booking failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = () => {
    setConfirmedBooking(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 transition-all">
        {/* Close Button */}
        <button
          onClick={handleReset}
          className="absolute top-5 end-5 p-2 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-white bg-slate-100 dark:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>

        {!confirmedBooking ? (
          <div>
            <div className="mb-6">
              <span className="inline-block px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 mb-2">
                {t('bookAppointment')}
              </span>
              <h2 className="text-xl font-black text-slate-900 dark:text-white">
                {language === 'ar' ? doctor.nameAr : doctor.nameEn}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {doctor.clinicAddress.address}، {doctor.clinicAddress.area}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Appointment Type Choice */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                  {t('appointmentTypeLabel')}
                </label>
                <div className="grid grid-cols-2 gap-3">
                  {/* Physical Clinic */}
                  <button
                    type="button"
                    onClick={() => setAppointmentType('physical')}
                    className={`flex flex-col items-center text-center p-3.5 rounded-2xl border-2 transition-all ${
                      appointmentType === 'physical'
                        ? 'border-raha-gold-500 bg-amber-50/50 dark:bg-amber-950/20 text-slate-900 dark:text-white font-bold'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Building className="w-5 h-5 text-raha-gold-600 mb-1.5" />
                    <span className="text-xs font-bold">{language === 'ar' ? 'عيادة فيزيائية' : 'In-Clinic Visit'}</span>
                    <span className="text-[11px] text-raha-gold-700 dark:text-raha-gold-400 mt-1 font-bold">
                      {doctor.pricing.inClinic} {t('egp')}
                    </span>
                  </button>

                  {/* Online Remote */}
                  <button
                    type="button"
                    disabled={!doctor.onlineAvailable}
                    onClick={() => setAppointmentType('online')}
                    className={`flex flex-col items-center text-center p-3.5 rounded-2xl border-2 transition-all ${
                      !doctor.onlineAvailable
                        ? 'opacity-40 cursor-not-allowed border-slate-200 dark:border-slate-800'
                        : appointmentType === 'online'
                        ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 text-slate-900 dark:text-white font-bold'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Video className="w-5 h-5 text-emerald-600 mb-1.5" />
                    <span className="text-xs font-bold">{language === 'ar' ? 'أونلاين (عن بعد)' : 'Online Consultation'}</span>
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1 font-bold">
                      {doctor.pricing.online} {t('egp')}
                    </span>
                  </button>
                </div>

                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
                  💡 {t('remoteFollowupNotice')}
                </p>
              </div>

              {/* Patient Contact Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('fullName')}
                  </label>
                  <input
                    type="text"
                    required
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-raha-gold-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('phoneNumber')}
                  </label>
                  <input
                    type="tel"
                    required
                    value={patientPhone}
                    onChange={(e) => setPatientPhone(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-raha-gold-500"
                  />
                </div>
              </div>

              {/* Date & Time Slot (Generated from Doctor's Active Schedule) */}
              {availabilityLoading ? (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs text-slate-500 text-center">
                  {language === 'ar'
                    ? 'جاري تحميل المواعيد المتاحة للطبيب...'
                    : 'Loading doctor’s active schedule...'}
                </div>
              ) : activeDays.length === 0 ? (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                  {language === 'ar'
                    ? 'لم يقم الطبيب بتفعيل مواعيد متاحة لهذا النوع من الكشف حالياً.'
                    : 'This doctor has no active available slots for this appointment type right now.'}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {language === 'ar' ? 'التاريخ المتاح' : 'Available Date'}
                    </label>
                    <select
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-raha-gold-500"
                    >
                      {activeDays.map((d) => (
                        <option key={d.date} value={d.date}>
                          {d.date}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {language === 'ar' ? 'الميعاد المتاح' : 'Available Time Slot'}
                    </label>
                    <select
                      required
                      value={timeSlot}
                      onChange={(e) => setTimeSlot(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-raha-gold-500"
                    >
                      {activeSlots.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Chief Complaint */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('chiefComplaint')}
                </label>
                <textarea
                  rows={2}
                  value={complaint}
                  onChange={(e) => setComplaint(e.target.value)}
                  placeholder={
                    language === 'ar'
                      ? 'مثال: آلام أسفل الظهر منذ شهر، صعوبة في الحركة...'
                      : 'e.g., Lower back pain for 1 month, limited mobility...'
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-raha-gold-500"
                ></textarea>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Price Summary & Submit */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">{t('totalPrice')}:</span>
                  <span className="text-lg font-black text-slate-900 dark:text-white">
                    {currentPrice} {t('egp')}
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || availabilityLoading || !date || !timeSlot}
                  className="flex items-center gap-2 px-6 py-3 rounded-xl font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 shadow-md transition-all active:scale-95 disabled:opacity-50 text-xs sm:text-sm"
                >
                  {isSubmitting ? (
                    <span>{t('loading')}</span>
                  ) : (
                    <>
                      <span>{language === 'ar' ? 'تأكيد طلب الحجز' : 'Submit Booking'}</span>
                      {direction === 'rtl' ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        ) : (
          /* Confirmation Screen */
          <div className="text-center py-4 space-y-4">
            <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 flex items-center justify-center text-emerald-600">
              <CheckCircle className="w-8 h-8" />
            </div>

            <div>
              <h3 className="text-xl font-black text-slate-900 dark:text-white">
                {t('bookingConfirmed')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {t('pendingDoctorApproval')}
              </p>
            </div>

            {/* Unique Booking Number Highlight Box */}
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-slate-800 border-2 border-amber-300 dark:border-amber-700/60 text-center">
              <div className="text-xs font-semibold text-raha-gold-800 dark:text-raha-gold-300">
                {t('bookingNumberLabel')}
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white tracking-widest mt-1">
                {confirmedBooking.bookingNumber}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {confirmedBooking.appointmentType === 'online'
                  ? (language === 'ar' ? 'استشارة أونلاين عن بعد' : 'Online Consultation')
                  : (language === 'ar' ? 'كشف فيزيائي بالعيادة' : 'Physical Clinic Visit')}{' '}
                • {confirmedBooking.date} ({confirmedBooking.timeSlot})
              </div>
            </div>

            {/* Direct Doctor Contact Action Links */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs text-slate-600 dark:text-slate-300 space-y-2">
              <p className="font-semibold text-slate-900 dark:text-white">
                {language === 'ar' ? 'التواصل المباشر مع الطبيب:' : 'Direct Doctor Communication:'}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={`tel:${doctor.phone}`}
                  className="py-2 px-3 rounded-xl bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 font-bold text-blue-600 dark:text-blue-400 flex items-center justify-center gap-1.5"
                >
                  📞 {language === 'ar' ? 'اتصال هاتفي' : 'Phone Call'}
                </a>
                <a
                  href={`https://wa.me/${doctor.whatsapp.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                    `مرحباً د. ${doctor.nameAr}، تم تقديم طلب حجز برقم مرجعي ${confirmedBooking.bookingNumber} عبر منصة Raha تك.`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 font-bold text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-1.5"
                >
                  💬 {language === 'ar' ? 'واتساب' : 'WhatsApp'}
                </a>
              </div>
            </div>

            <div className="pt-2 flex flex-col gap-2">
              <Link
                href={`/workspace/${confirmedBooking.id}`}
                onClick={handleReset}
                className="w-full py-3 rounded-xl font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 shadow-md text-xs sm:text-sm flex items-center justify-center gap-2"
              >
                <span>{language === 'ar' ? 'الانتقال إلى مساحة المتابعة' : 'Go to Follow-Up Workspace'}</span>
                {direction === 'rtl' ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
              </Link>
              <button
                onClick={handleReset}
                className="w-full py-2.5 rounded-xl font-medium text-xs text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {language === 'ar' ? 'إغلاق ومتابعة التصفح' : 'Close and Continue Browsing'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
