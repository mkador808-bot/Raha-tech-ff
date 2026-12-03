'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { SPECIALTIES } from '@/data/specialties';
import type { Booking, Doctor } from '@/lib/types';
import type { AvailableDaySlots } from '@/lib/scheduling/slots';
import {
  ArrowLeft,
  ArrowRight,
  Building,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  LogIn,
  MapPin,
  MessageCircle,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Star,
  Stethoscope,
  Video,
} from 'lucide-react';

interface AvailabilityPayload {
  success: boolean;
  doctorId: string;
  hasActiveSchedule: boolean;
  physical: AvailableDaySlots[];
  online: AvailableDaySlots[];
  error?: string;
}

function formatReadableDate(dateStr: string, language: 'ar' | 'en'): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dateObj = new Date(y, m - 1, d);
  return dateObj.toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export default function DoctorBookingPage() {
  const params = useParams();
  const doctorId = typeof params?.id === 'string' ? params.id : '';
  const { language, t } = useLanguage();
  const { user, loading: authLoading } = useAuth();
  const isAr = language === 'ar';

  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [availability, setAvailability] = useState<AvailabilityPayload | null>(null);
  const [loadingPage, setLoadingPage] = useState(true);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);

  const [appointmentType, setAppointmentType] = useState<'physical' | 'online'>('physical');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedSlot, setSelectedSlot] = useState<string>('');
  const [complaintSummary, setComplaintSummary] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<Booking | null>(null);

  const fetchAvailability = useCallback(
    async (id: string, showSpinner = false) => {
      if (showSpinner) setLoadingSlots(true);
      try {
        const res = await fetch(`/api/doctors/${encodeURIComponent(id)}/availability?days=14`, {
          cache: 'no-store',
        });
        const data: AvailabilityPayload = await res.json();
        if (res.ok && data.success) {
          setAvailability(data);
          return data;
        }
        return null;
      } catch {
        return null;
      } finally {
        if (showSpinner) setLoadingSlots(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!doctorId) {
      setPageError(isAr ? 'معرّف الطبيب غير صالح.' : 'Invalid doctor ID.');
      setLoadingPage(false);
      return;
    }

    let cancelled = false;

    async function load() {
      setLoadingPage(true);
      setPageError(null);
      try {
        const [docRes, availRes] = await Promise.all([
          fetch(`/api/doctors/${encodeURIComponent(doctorId)}`, { cache: 'no-store' }),
          fetch(`/api/doctors/${encodeURIComponent(doctorId)}/availability?days=14`, {
            cache: 'no-store',
          }),
        ]);

        const docJson = await docRes.json();
        const availJson: AvailabilityPayload = await availRes.json();

        if (cancelled) return;

        if (!docRes.ok || !docJson?.success || !docJson?.doctor) {
          setPageError(
            docJson?.error ||
              (isAr ? 'لم يتم العثور على هذا الطبيب.' : 'Doctor profile was not found.')
          );
          setDoctor(null);
          return;
        }

        const loadedDoctor: Doctor = docJson.doctor;
        setDoctor(loadedDoctor);

        if (availRes.ok && availJson?.success) {
          setAvailability(availJson);
          if (availJson.physical.length > 0) {
            setAppointmentType('physical');
            setSelectedDate(availJson.physical[0].date);
          } else if (loadedDoctor.onlineAvailable && availJson.online.length > 0) {
            setAppointmentType('online');
            setSelectedDate(availJson.online[0].date);
          }
        }
      } catch {
        if (!cancelled) {
          setPageError(
            isAr
              ? 'حدث خطأ أثناء تحميل بيانات الطبيب والمواعيد المتاحة.'
              : 'Failed to load doctor details and live availability.'
          );
        }
      } finally {
        if (!cancelled) setLoadingPage(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [doctorId, isAr]);

  const activeDays: AvailableDaySlots[] = useMemo(() => {
    if (!availability) return [];
    return appointmentType === 'online' ? availability.online : availability.physical;
  }, [availability, appointmentType]);

  // Keep selectedDate and selectedSlot synchronized when switching mode or refreshing slots
  useEffect(() => {
    if (activeDays.length === 0) {
      setSelectedDate('');
      setSelectedSlot('');
      return;
    }

    const existingDay = activeDays.find((d) => d.date === selectedDate);
    if (!existingDay) {
      setSelectedDate(activeDays[0].date);
      setSelectedSlot('');
      return;
    }

    if (selectedSlot && !existingDay.slots.includes(selectedSlot)) {
      setSelectedSlot('');
    }
  }, [activeDays, selectedDate, selectedSlot]);

  const selectedDayObj = useMemo(
    () => activeDays.find((d) => d.date === selectedDate) ?? null,
    [activeDays, selectedDate]
  );

  const specialtyDef = useMemo(
    () => (doctor ? SPECIALTIES.find((s) => s.id === doctor.primarySpecialty) : undefined),
    [doctor]
  );

  const primarySpecialtyName = specialtyDef
    ? isAr
      ? specialtyDef.nameAr
      : specialtyDef.nameEn
    : doctor?.primarySpecialty ?? '';

  const activePrice = useMemo(() => {
    if (!doctor) return 0;
    return appointmentType === 'online' ? doctor.pricing.online : doctor.pricing.inClinic;
  }, [doctor, appointmentType]);

  const rawPhone = (doctor?.phone || '').trim();
  const hasValidPhone = rawPhone.replace(/[^0-9]/g, '').length >= 7;
  const phoneHref = hasValidPhone ? `tel:${rawPhone.replace(/[^0-9+]/g, '')}` : null;

  const rawWhatsapp = (doctor?.whatsapp || '').trim();
  const whatsappDigits = rawWhatsapp.replace(/[^0-9]/g, '');
  const hasValidWhatsapp = whatsappDigits.length >= 7;
  const whatsappHref =
    hasValidWhatsapp && doctor
      ? `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
          isAr
            ? `مرحباً د. ${doctor.nameAr}، أود الاستفسار بخصوص حجز جلسة علاج طبيعي عبر منصة Raha تك.`
            : `Hello Dr. ${doctor.nameEn}, I would like to inquire regarding booking a physiotherapy session via Raha Tech.`
        )}`
      : null;

  const loginReturnUrl = `/login?next=${encodeURIComponent(`/doctors/${doctorId}/book`)}`;

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctor || !user || user.role !== 'patient') return;

    if (!selectedDate || !selectedSlot) {
      setSubmitError(
        isAr ? 'يرجى اختيار التاريخ والموعد المتاح أولاً.' : 'Please select an available date and time slot first.'
      );
      return;
    }

    const trimmedComplaint = complaintSummary.trim();
    if (trimmedComplaint.length < 5) {
      setSubmitError(
        isAr
          ? 'يرجى كتابة وصف مختصر للأعراض أو المنطقة المصابة (5 أحرف على الأقل).'
          : 'Please enter a brief description of your symptoms or affected area (at least 5 characters).'
      );
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doctorId: doctor.id,
          appointmentType,
          date: selectedDate,
          timeSlot: selectedSlot,
          complaintSummary: trimmedComplaint,
          specialtyId: doctor.primarySpecialty,
          price: activePrice,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data?.success) {
        setSubmitError(
          data?.error ||
            (isAr
              ? 'تعذر إتمام الحجز. يرجى اختيار موعد آخر.'
              : 'Could not complete booking. Please choose another available slot.')
        );
        if (res.status === 409) {
          await fetchAvailability(doctor.id, true);
        }
        return;
      }

      setConfirmedBooking(data.booking as Booking);
      await fetchAvailability(doctor.id, false);
    } catch {
      setSubmitError(
        isAr
          ? 'حدث خطأ في الاتصال بالخادم أثناء إرسال طلب الحجز.'
          : 'Network error while submitting your booking request.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingPage) {
    return (
      <div className="min-h-screen bg-raha-warm-50 dark:bg-slate-900 py-16 px-4">
        <div className="max-w-4xl mx-auto flex flex-col items-center justify-center py-20 gap-4">
          <Loader2 className="w-10 h-10 text-raha-gold-500 animate-spin" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            {isAr ? 'جاري تحميل بيانات الطبيب والمواعيد المتاحة...' : 'Loading doctor profile and live availability...'}
          </p>
        </div>
      </div>
    );
  }

  if (pageError || !doctor) {
    return (
      <div className="min-h-screen bg-raha-warm-50 dark:bg-slate-900 py-16 px-4">
        <div className="max-w-xl mx-auto bg-white dark:bg-slate-800 rounded-3xl p-8 border border-amber-100 dark:border-slate-700 shadow-sm text-center space-y-4">
          <AlertCircle className="w-12 h-12 text-red-500 mx-auto" />
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            {isAr ? 'تعذر فتح صفحة الحجز' : 'Unable to Load Booking Page'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">{pageError}</p>
          <Link
            href="/doctors"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-raha-gold-600 hover:bg-raha-gold-700 text-white text-sm font-bold transition-colors"
          >
            {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            <span>{isAr ? 'العودة إلى دليل الأطباء' : 'Back to Doctors Directory'}</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-raha-warm-50 dark:bg-slate-900 py-8 sm:py-12 px-4">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Back Link */}
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/doctors"
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:text-raha-gold-600 dark:hover:text-raha-gold-400 transition-colors"
          >
            {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            <span>{isAr ? 'العودة إلى دليل الأطباء' : 'Back to Doctors Directory'}</span>
          </Link>
        </div>

        {/* Main Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Doctor Profile Summary */}
          <aside className="lg:col-span-5 bg-white dark:bg-slate-800/90 rounded-3xl p-6 border border-amber-100 dark:border-slate-700 shadow-sm space-y-5">
            <div className="flex items-start gap-4">
              <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-700 shrink-0 border-2 border-amber-200 dark:border-slate-600 flex items-center justify-center">
                {doctor.profilePhoto && !imgError ? (
                  <Image
                    src={doctor.profilePhoto}
                    alt={isAr ? doctor.nameAr : doctor.nameEn}
                    fill
                    className="object-cover"
                    sizes="96px"
                    onError={() => setImgError(true)}
                  />
                ) : (
                  <Stethoscope className="w-8 h-8 text-raha-gold-500" />
                )}
              </div>

              <div className="flex-1 min-w-0">
                {doctor.verification?.isVerified && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 mb-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{isAr ? 'طبيب معتمد رسمياً' : 'Verified Specialist'}</span>
                  </span>
                )}
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white leading-snug">
                  {isAr ? doctor.nameAr : doctor.nameEn}
                </h1>
                <p className="text-xs font-semibold text-raha-gold-600 dark:text-raha-gold-400 mt-1">
                  {primarySpecialtyName} • {doctor.yearsOfExperience} {t('yearsExp')}
                </p>
                <div className="flex items-center gap-1.5 mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-current" />
                  <span className="font-bold">{doctor.rating}</span>
                  <span className="text-slate-400">
                    ({doctor.reviewsCount} {t('reviews')})
                  </span>
                </div>
              </div>
            </div>

            {(isAr ? doctor.aboutAr : doctor.aboutEn) && (
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {isAr ? doctor.aboutAr : doctor.aboutEn}
              </p>
            )}

            {/* Clinic Location */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-700/40 border border-slate-100 dark:border-slate-700 space-y-1.5 text-xs">
              <div className="flex items-start gap-2 text-slate-700 dark:text-slate-200">
                <MapPin className="w-4 h-4 text-raha-gold-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    {doctor.clinicAddress.area} — {doctor.governorate}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                    {doctor.clinicAddress.address}
                    {doctor.clinicAddress.street ? `, ${doctor.clinicAddress.street}` : ''}
                  </div>
                </div>
              </div>
            </div>

            {/* Pricing */}
            <div className="p-4 rounded-2xl bg-raha-warm-50 dark:bg-slate-700/40 border border-amber-100/80 dark:border-slate-700 space-y-2 text-xs">
              <div className="font-bold text-slate-700 dark:text-slate-200">
                {isAr ? 'الأسعار المحددة من الطبيب' : 'Doctor-Set Pricing'}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    {isAr ? 'كشف عيادة' : 'In-Clinic'}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {doctor.pricing.inClinic} {t('egp')}
                  </span>
                </div>
                {doctor.onlineAvailable && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {isAr ? 'أونلاين' : 'Online'}
                    </span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {doctor.pricing.online} {t('egp')}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    {isAr ? 'جلسة تأهيل' : 'Session'}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {doctor.pricing.session} {t('egp')}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    {isAr ? 'متابعة' : 'Follow-up'}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {doctor.pricing.followUp} {t('egp')}
                  </span>
                </div>
              </div>
            </div>

            {/* Supported Conditions */}
            {(isAr ? doctor.supportedConditionsAr : doctor.supportedConditionsEn).length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {isAr ? 'الحالات التي يعالجها الطبيب' : 'Supported Conditions'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(isAr ? doctor.supportedConditionsAr : doctor.supportedConditionsEn).map(
                    (cond, i) => (
                      <span
                        key={i}
                        className="px-2.5 py-1 rounded-lg text-[11px] bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                      >
                        {cond}
                      </span>
                    )
                  )}
                </div>
              </div>
            )}

            {/* Direct Contact Shortcuts */}
            {(whatsappHref || phoneHref) && (
              <div
                className={`pt-3 border-t border-slate-100 dark:border-slate-700 grid gap-2 ${
                  whatsappHref && phoneHref ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {whatsappHref && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{isAr ? 'واتساب' : 'WhatsApp'}</span>
                  </a>
                )}
                {phoneHref && (
                  <a
                    href={phoneHref}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 transition-colors"
                  >
                    <PhoneCall className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>{isAr ? 'اتصال' : 'Call'}</span>
                  </a>
                )}
              </div>
            )}
          </aside>

          {/* Right Column: Live Schedule & Booking Form */}
          <section className="lg:col-span-7 bg-white dark:bg-slate-800/90 rounded-3xl p-6 sm:p-8 border border-amber-100 dark:border-slate-700 shadow-sm">
            {confirmedBooking ? (
              <div className="text-center py-6 space-y-5">
                <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white">
                    {isAr ? 'تم إرسال طلب الحجز بنجاح' : 'Booking Request Submitted'}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {isAr
                      ? 'طلبك الآن قيد مراجعة الطبيب. يمكنك متابعة حالة الحجز من لوحة المريض.'
                      : 'Your appointment request is pending doctor review. You can track its status from your Patient Dashboard.'}
                  </p>
                </div>

                <div className="max-w-md mx-auto p-4 rounded-2xl bg-slate-50 dark:bg-slate-700/40 border border-slate-200 dark:border-slate-600 text-xs space-y-2 text-start">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {isAr ? 'رقم الحجز' : 'Booking Number'}
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {confirmedBooking.bookingNumber}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {isAr ? 'الطبيب' : 'Doctor'}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {isAr ? doctor.nameAr : doctor.nameEn}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {isAr ? 'النوع' : 'Type'}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {confirmedBooking.appointmentType === 'online'
                        ? isAr
                          ? 'جلسة أونلاين'
                          : 'Online Session'
                        : isAr
                          ? 'كشف بالعيادة'
                          : 'In-Clinic Visit'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {isAr ? 'التاريخ والوقت' : 'Date & Time'}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {confirmedBooking.date} • {confirmedBooking.timeSlot}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {isAr ? 'الحالة' : 'Status'}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 font-bold">
                      {isAr ? 'قيد الانتظار' : 'Pending'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <Link
                    href="/patient/dashboard"
                    className="px-5 py-2.5 rounded-xl bg-raha-gold-600 hover:bg-raha-gold-700 text-white text-sm font-bold transition-colors"
                  >
                    {isAr ? 'متابعة حجوزاتي' : 'View My Bookings'}
                  </Link>
                  <Link
                    href={`/workspace/${confirmedBooking.id}`}
                    className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-sm font-bold transition-colors"
                  >
                    {isAr ? 'فتح مساحة المتابعة' : 'Open Consultation Workspace'}
                  </Link>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitBooking} className="space-y-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <CalendarCheck className="w-5 h-5 text-raha-gold-500" />
                      <span>{isAr ? 'اختر موعد الحجز' : 'Schedule Your Appointment'}</span>
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {isAr
                        ? 'جميع المواعيد المعروضة حقيقية ومحدثة مباشرة من جدول الطبيب المفعّل.'
                        : 'All displayed slots are generated live from the doctor’s active schedule.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fetchAvailability(doctor.id, true)}
                    disabled={loadingSlots}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 transition-colors"
                    title={isAr ? 'تحديث المواعيد المتاحة' : 'Refresh availability'}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingSlots ? 'animate-spin' : ''}`} />
                    <span>{isAr ? 'تحديث' : 'Refresh'}</span>
                  </button>
                </div>

                {/* Step 1: Appointment Type */}
                <div className="space-y-2.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    {isAr ? '1. نوع الجلسة' : '1. Appointment Type'}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setAppointmentType('physical')}
                      className={`flex items-center justify-between p-4 rounded-2xl border-2 text-start transition-all ${
                        appointmentType === 'physical'
                          ? 'border-raha-gold-500 bg-amber-50/60 dark:bg-amber-950/20'
                          : 'border-slate-200 dark:border-slate-700 hover:border-amber-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Building className="w-5 h-5 text-raha-gold-600 shrink-0" />
                        <div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white">
                            {isAr ? 'كشف بالعيادة' : 'In-Clinic (Offline)'}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {availability?.physical.length ?? 0}{' '}
                            {isAr ? 'أيام متاحة' : 'days open'}
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {doctor.pricing.inClinic} {t('egp')}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={!doctor.onlineAvailable}
                      onClick={() => setAppointmentType('online')}
                      className={`flex items-center justify-between p-4 rounded-2xl border-2 text-start transition-all ${
                        !doctor.onlineAvailable
                          ? 'opacity-50 cursor-not-allowed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800'
                          : appointmentType === 'online'
                            ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/20'
                            : 'border-slate-200 dark:border-slate-700 hover:border-emerald-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Video className="w-5 h-5 text-emerald-600 shrink-0" />
                        <div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white">
                            {isAr ? 'استشارة أونلاين' : 'Online Consultation'}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {doctor.onlineAvailable
                              ? `${availability?.online.length ?? 0} ${isAr ? 'أيام متاحة' : 'days open'}`
                              : isAr
                                ? 'غير متاح لهذا الطبيب'
                                : 'Not offered'}
                          </div>
                        </div>
                      </div>
                      {doctor.onlineAvailable && (
                        <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                          {doctor.pricing.online} {t('egp')}
                        </span>
                      )}
                    </button>
                  </div>
                </div>

                {/* Step 2: Date Picker */}
                <div className="space-y-2.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-raha-gold-500" />
                    <span>{isAr ? '2. اختر التاريخ المتاح' : '2. Select Available Date'}</span>
                  </label>

                  {activeDays.length === 0 ? (
                    <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-700/40 border border-dashed border-slate-300 dark:border-slate-600 text-center space-y-1">
                      <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                        {isAr
                          ? 'لا توجد مواعيد متاحة حالياً لهذا النوع من الجلسات.'
                          : 'No open slots are currently available for this appointment type.'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isAr
                          ? 'جرّب التبديل بين كشف العيادة والأونلاين أو تواصل مع العيادة مباشرة.'
                          : 'Try switching between In-Clinic and Online, or contact the clinic directly.'}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                      {activeDays.map((day) => {
                        const isSelected = day.date === selectedDate;
                        return (
                          <button
                            key={day.date}
                            type="button"
                            onClick={() => {
                              setSelectedDate(day.date);
                              setSelectedSlot('');
                            }}
                            className={`p-3 rounded-xl border text-center transition-all ${
                              isSelected
                                ? 'border-raha-gold-500 bg-raha-gold-500 text-white shadow-sm'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-700/40 text-slate-800 dark:text-slate-200 hover:border-raha-gold-400'
                            }`}
                          >
                            <div className="text-xs font-bold">
                              {formatReadableDate(day.date, language)}
                            </div>
                            <div
                              className={`text-[10px] mt-0.5 ${
                                isSelected ? 'text-amber-50' : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {day.slots.length} {isAr ? 'مواعيد' : 'slots'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Step 3: Time Slot Picker */}
                {selectedDayObj && (
                  <div className="space-y-2.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-raha-gold-500" />
                      <span>{isAr ? '3. اختر الوقت' : '3. Select Time Slot'}</span>
                    </label>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {selectedDayObj.slots.map((slot) => {
                        const active = slot === selectedSlot;
                        return (
                          <button
                            key={slot}
                            type="button"
                            onClick={() => setSelectedSlot(slot)}
                            className={`py-2.5 px-2 rounded-xl text-xs font-bold border transition-all ${
                              active
                                ? 'border-raha-gold-600 bg-raha-gold-600 text-white shadow-sm'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:border-raha-gold-400'
                            }`}
                          >
                            {slot}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Step 4: Patient Complaint / Symptoms */}
                <div className="space-y-2">
                  <label
                    htmlFor="complaintSummary"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    {isAr
                      ? '4. وصف مختصر للأعراض أو سبب الزيارة'
                      : '4. Brief Symptom Summary or Reason for Visit'}
                  </label>
                  <textarea
                    id="complaintSummary"
                    rows={3}
                    value={complaintSummary}
                    onChange={(e) => setComplaintSummary(e.target.value)}
                    placeholder={
                      isAr
                        ? 'مثال: ألم في أسفل الظهر منذ أسبوعين يزداد مع الجلوس الطويل...'
                        : 'Example: Lower back stiffness for 2 weeks, worsens after prolonged sitting...'
                    }
                    className="w-full rounded-2xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/60 px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-raha-gold-500"
                  />
                </div>

                {/* Error Alert */}
                {submitError && (
                  <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{submitError}</span>
                  </div>
                )}

                {/* Auth Gate or Submit Button */}
                {authLoading ? (
                  <div className="py-3 text-center text-xs text-slate-500">
                    {isAr ? 'جاري التحقق من حالة تسجيل الدخول...' : 'Checking sign-in status...'}
                  </div>
                ) : !user ? (
                  <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-3">
                    <div className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                      {isAr
                        ? 'يرجى تسجيل الدخول بحساب مريض لإتمام الحجز. سيتم إعادتك تلقائياً إلى صفحة هذا الطبيب بعد تسجيل الدخول.'
                        : 'Please sign in with a patient account to complete your booking. You will be returned directly to this doctor’s booking page after signing in.'}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link
                        href={loginReturnUrl}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-raha-gold-600 hover:bg-raha-gold-700 text-white text-xs font-bold transition-colors"
                      >
                        <LogIn className="w-4 h-4" />
                        <span>{isAr ? 'تسجيل الدخول للمتابعة' : 'Sign In to Book'}</span>
                      </Link>
                      <Link
                        href="/register"
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-amber-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 text-xs font-bold hover:bg-amber-50 dark:hover:bg-slate-700 transition-colors"
                      >
                        <span>{isAr ? 'إنشاء حساب مريض جديد' : 'Create Patient Account'}</span>
                      </Link>
                    </div>
                  </div>
                ) : user.role !== 'patient' ? (
                  <div className="p-4 rounded-2xl bg-slate-100 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-600 text-xs text-slate-700 dark:text-slate-200">
                    {isAr
                      ? 'أنت مسجل الدخول حالياً بحساب طبيب أو مدير. لحجز موعد كمريض، يرجى تسجيل الدخول بحساب مريض.'
                      : 'You are currently signed in with a non-patient account. Please sign in with a patient account to book an appointment.'}
                  </div>
                ) : (
                  <button
                    type="submit"
                    disabled={submitting || !selectedDate || !selectedSlot}
                    className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-raha-gold-600 to-raha-gold-500 hover:from-raha-gold-700 hover:to-raha-gold-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{isAr ? 'جاري تأكيد طلب الحجز...' : 'Submitting Booking...'}</span>
                      </>
                    ) : (
                      <>
                        <CalendarCheck className="w-4 h-4" />
                        <span>
                          {isAr
                            ? `تأكيد طلب الحجز (${activePrice} ${t('egp')})`
                            : `Confirm Booking Request (${activePrice} ${t('egp')})`}
                        </span>
                      </>
                    )}
                  </button>
                )}
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
