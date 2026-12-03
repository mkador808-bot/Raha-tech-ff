'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import type {
  DoctorAvailabilityException,
  DoctorAvailabilityRule,
  SchedulingAppointmentType,
  SlotDurationMinutes,
} from '@/lib/scheduling/slots';
import {
  Calendar,
  Clock,
  Video,
  Building,
  Plus,
  Trash2,
  Power,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  CalendarOff,
} from 'lucide-react';

const DAYS = [
  { id: 6, ar: 'السبت', en: 'Saturday' },
  { id: 0, ar: 'الأحد', en: 'Sunday' },
  { id: 1, ar: 'الاثنين', en: 'Monday' },
  { id: 2, ar: 'الثلاثاء', en: 'Tuesday' },
  { id: 3, ar: 'الأربعاء', en: 'Wednesday' },
  { id: 4, ar: 'الخميس', en: 'Thursday' },
  { id: 5, ar: 'الجمعة', en: 'Friday' },
];

export default function DoctorAvailabilityManager() {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const [rules, setRules] = useState<DoctorAvailabilityRule[]>([]);
  const [exceptions, setExceptions] = useState<DoctorAvailabilityException[]>([]);
  const [hasActiveSchedule, setHasActiveSchedule] = useState(false);
  const [hasDefaultDraftOnly, setHasDefaultDraftOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [activeTab, setActiveTab] = useState<SchedulingAppointmentType>('physical');

  // New Rule Form
  const [dayOfWeek, setDayOfWeek] = useState<number>(6);
  const [startTime, setStartTime] = useState('16:00');
  const [endTime, setEndTime] = useState('21:00');
  const [duration, setDuration] = useState<SlotDurationMinutes>(30);

  // New Exception Form
  const [excDate, setExcDate] = useState('');
  const [excType, setExcType] = useState<'day_off' | 'break'>('day_off');
  const [excScope, setExcScope] = useState<'both' | 'physical' | 'online'>('both');
  const [excStart, setExcStart] = useState('18:00');
  const [excEnd, setExcEnd] = useState('18:30');
  const [excReason, setExcReason] = useState('');

  const loadAvailability = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/doctor/availability', { cache: 'no-store' });
      const data = await res.json();
      if (data.success) {
        setRules(data.rules ?? []);
        setExceptions(data.exceptions ?? []);
        setHasActiveSchedule(Boolean(data.hasActiveSchedule));
        setHasDefaultDraftOnly(Boolean(data.hasDefaultDraftOnly));
      } else {
        setErrorMsg(data.error || 'Failed to load availability.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAvailability();
  }, [loadAvailability]);

  const handleLoadDefaultDraft = async () => {
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/doctor/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'load_default_draft' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Could not load default draft.');
      } else {
        setSuccessMsg(
          isAr
            ? 'تم تحميل الجدول الافتراضي كمسودة غير مفعّلة. راجعه ثم اضغط «تفعيل الجدول» لإظهاره للمرضى.'
            : 'Default draft schedule loaded (inactive). Review it and click Activate Schedule to expose it to patients.'
        );
        await loadAvailability();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/doctor/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_rule',
          appointmentType: activeTab,
          dayOfWeek,
          startTime,
          endTime,
          slotDurationMinutes: duration,
          isActive: false,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Failed to add time range.');
      } else {
        setSuccessMsg(
          isAr ? 'تمت إضافة الفترة الزمنية بنجاح.' : 'Time range added successfully.'
        );
        await loadAvailability();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRule = async (rule: DoctorAvailabilityRule) => {
    if (!rule.id) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/doctor/availability', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_rule',
          ruleId: rule.id,
          isActive: !rule.isActive,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Failed to update rule.');
      } else {
        await loadAvailability();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAll = async (isActive: boolean) => {
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/doctor/availability', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'toggle_all',
          appointmentType: activeTab,
          isActive,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Failed to update schedule status.');
      } else {
        setSuccessMsg(
          isActive
            ? isAr
              ? 'تم تفعيل الجدول وهو متاح الآن للمرضى.'
              : 'Schedule activated and now visible to patients.'
            : isAr
              ? 'تم إيقاف الجدول مؤقتاً وإخفاؤه عن المرضى.'
              : 'Schedule deactivated and hidden from patients.'
        );
        await loadAvailability();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRule = async (ruleId?: string) => {
    if (!ruleId) return;
    setBusy(true);
    try {
      await fetch(`/api/doctor/availability?ruleId=${encodeURIComponent(ruleId)}`, {
        method: 'DELETE',
      });
      await loadAvailability();
    } finally {
      setBusy(false);
    }
  };

  const handleAddException = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!excDate) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/doctor/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_exception',
          exceptionDate: excDate,
          appointmentType: excScope === 'both' ? null : excScope,
          exceptionType: excType,
          startTime: excType === 'break' ? excStart : null,
          endTime: excType === 'break' ? excEnd : null,
          reason: excReason,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'Failed to add exception.');
      } else {
        setExcDate('');
        setExcReason('');
        await loadAvailability();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteException = async (exceptionId?: string) => {
    if (!exceptionId) return;
    setBusy(true);
    try {
      await fetch(
        `/api/doctor/availability?exceptionId=${encodeURIComponent(exceptionId)}`,
        { method: 'DELETE' }
      );
      await loadAvailability();
    } finally {
      setBusy(false);
    }
  };

  const tabRules = rules.filter((r) => r.appointmentType === activeTab);
  const tabHasActive = tabRules.some((r) => r.isActive);

  return (
    <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Clock className="w-5 h-5 text-raha-gold-500" />
            <span>{isAr ? 'إدارة مواعيد العمل والتوفر' : 'Manage Availability & Schedule'}</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'حدد أيام العمل وساعات الكشف ومدة الجلسة بشكل منفصل للعيادة والأونلاين، مع الإجازات والاستراحات.'
              : 'Configure working days, multiple daily time ranges, session duration (30/45/60 min), breaks, and days off separately for In-Clinic and Online.'}
          </p>
        </div>

        <span
          className={`px-3 py-1 rounded-full text-xs font-bold shrink-0 ${
            hasActiveSchedule
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
          }`}
        >
          {hasActiveSchedule
            ? isAr
              ? 'الجدول مفعّل ومتاح للمرضى'
              : 'Active — Visible to Patients'
            : isAr
              ? 'مسودة / غير مفعّل (مخفي عن المرضى)'
              : 'Draft / Inactive — Hidden from Patients'}
        </span>
      </div>

      {/* Default Draft Callout */}
      {!loading && rules.length === 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 text-amber-900 dark:text-amber-200">
            <div className="font-bold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-raha-gold-600" />
              <span>
                {isAr
                  ? 'لا يوجد جدول مواعيد محفوظ بعد — يمكنك تحميل المسودة الافتراضية الجاهزة'
                  : 'No schedule saved yet — load the prefilled default draft'}
              </span>
            </div>
            <p>
              {isAr
                ? 'السبت إلى الخميس • 4:00 م – 9:00 م • جلسات 30 دقيقة • جداول منفصلة للعيادة والأونلاين (تبقى غير مفعّلة حتى تراجعها وتفعلها).'
                : 'Saturday–Thursday • 4:00 PM – 9:00 PM • 30-min sessions • Separate Online & Offline schedules (stays inactive draft until you activate it).'}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleLoadDefaultDraft}
            className="px-4 py-2.5 rounded-xl bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 font-bold text-xs shrink-0 disabled:opacity-50"
          >
            {isAr ? 'تحميل المسودة الافتراضية' : 'Load Default Draft'}
          </button>
        </div>
      )}

      {hasDefaultDraftOnly && (
        <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200">
          {isAr
            ? 'هذا الجدول هو المسودة الافتراضية وغير ظاهر للمرضى بعد. يمكنك تعديل أي فترة ثم الضغط على «تفعيل الجدول».'
            : 'This is your default draft schedule and is not visible to patients yet. Edit any range below, then click Activate Schedule.'}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Separate Offline / Online Tabs + Bulk Activate/Deactivate */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('physical')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${
              activeTab === 'physical'
                ? 'bg-raha-gold-500 text-slate-950 border-raha-gold-500'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            <Building className="w-4 h-4" />
            <span>{isAr ? 'مواعيد العيادة (Offline)' : 'In-Clinic (Offline)'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('online')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${
              activeTab === 'online'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
            }`}
          >
            <Video className="w-4 h-4" />
            <span>{isAr ? 'مواعيد الأونلاين (Online)' : 'Online Consultations'}</span>
          </button>
        </div>

        {tabRules.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => handleToggleAll(!tabHasActive)}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 ${
              tabHasActive
                ? 'bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>
              {tabHasActive
                ? isAr
                  ? 'إيقاف هذا الجدول'
                  : 'Deactivate Schedule'
                : isAr
                  ? 'تفعيل هذا الجدول للمرضى'
                  : 'Activate Schedule'}
            </span>
          </button>
        )}
      </div>

      {/* Add Time Range Form */}
      <form
        onSubmit={handleAddRule}
        className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs"
      >
        <div>
          <label className="block text-[11px] font-semibold mb-1">{isAr ? 'اليوم' : 'Day'}</label>
          <select
            value={dayOfWeek}
            onChange={(e) => setDayOfWeek(Number(e.target.value))}
            className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            {DAYS.map((d) => (
              <option key={d.id} value={d.id}>
                {isAr ? d.ar : d.en}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold mb-1">{isAr ? 'من' : 'Start'}</label>
          <input
            type="time"
            required
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold mb-1">{isAr ? 'إلى' : 'End'}</label>
          <input
            type="time"
            required
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
            className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold mb-1">{isAr ? 'مدة الجلسة' : 'Duration'}</label>
          <select
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value) as SlotDurationMinutes)}
            className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value={30}>{isAr ? '30 دقيقة' : '30 min'}</option>
            <option value={45}>{isAr ? '45 دقيقة' : '45 min'}</option>
            <option value={60}>{isAr ? '60 دقيقة' : '60 min'}</option>
          </select>
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2 rounded-xl bg-slate-900 dark:bg-raha-gold-500 text-white dark:text-slate-950 font-bold flex items-center justify-center gap-1 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'إضافة فترة' : 'Add Range'}</span>
          </button>
        </div>
      </form>

      {/* Saved Rules List */}
      <div className="space-y-2">
        {tabRules.length === 0 ? (
          <div className="text-center py-6 text-xs text-slate-400">
            {isAr
              ? 'لا توجد فترات عمل مضافة لهذا النوع بعد.'
              : 'No time ranges configured for this appointment type yet.'}
          </div>
        ) : (
          tabRules.map((rule) => {
            const dayObj = DAYS.find((d) => d.id === rule.dayOfWeek);
            return (
              <div
                key={rule.id}
                className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="font-bold text-slate-900 dark:text-white min-w-[75px]">
                    {dayObj ? (isAr ? dayObj.ar : dayObj.en) : rule.dayOfWeek}
                  </span>
                  <span className="font-mono text-slate-600 dark:text-slate-300">
                    {rule.startTime} – {rule.endTime}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px]">
                    {rule.slotDurationMinutes} {isAr ? 'د' : 'min'}
                  </span>
                  {rule.isDefaultDraft && !rule.isActive && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                      {isAr ? 'مسودة' : 'Draft'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleToggleRule(rule)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                      rule.isActive
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {rule.isActive
                      ? isAr
                        ? 'مفعّل'
                        : 'Active'
                      : isAr
                        ? 'معطّل'
                        : 'Inactive'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDeleteRule(rule.id)}
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                    title={isAr ? 'حذف' : 'Delete'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Breaks & Unavailable Dates Section */}
      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <CalendarOff className="w-4 h-4 text-red-500" />
          <span>{isAr ? 'الإجازات والأيام غير المتاحة والاستراحات' : 'Unavailable Dates (Days Off) & Breaks'}</span>
        </h3>

        <form
          onSubmit={handleAddException}
          className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs"
        >
          <input
            type="date"
            required
            value={excDate}
            onChange={(e) => setExcDate(e.target.value)}
            className="px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
          <select
            value={excType}
            onChange={(e) => setExcType(e.target.value as 'day_off' | 'break')}
            className="px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="day_off">{isAr ? 'يوم إجازة كامل' : 'Full Day Off'}</option>
            <option value="break">{isAr ? 'استراحة محددة' : 'Timed Break'}</option>
          </select>
          <select
            value={excScope}
            onChange={(e) => setExcScope(e.target.value as 'both' | 'physical' | 'online')}
            className="px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="both">{isAr ? 'العيادة والأونلاين' : 'Both'}</option>
            <option value="physical">{isAr ? 'العيادة فقط' : 'In-Clinic Only'}</option>
            <option value="online">{isAr ? 'الأونلاين فقط' : 'Online Only'}</option>
          </select>
          {excType === 'break' ? (
            <>
              <input
                type="time"
                required
                value={excStart}
                onChange={(e) => setExcStart(e.target.value)}
                className="px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="time"
                required
                value={excEnd}
                onChange={(e) => setExcEnd(e.target.value)}
                className="px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </>
          ) : (
            <input
              type="text"
              value={excReason}
              onChange={(e) => setExcReason(e.target.value)}
              placeholder={isAr ? 'سبب اختياري (مثال: مؤتمر)' : 'Optional reason'}
              className="sm:col-span-2 px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          )}
          <button
            type="submit"
            disabled={busy}
            className="py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold disabled:opacity-50"
          >
            {isAr ? 'إضافة استثناء' : 'Add'}
          </button>
        </form>

        {exceptions.length > 0 && (
          <div className="space-y-1.5">
            {exceptions.map((exc) => (
              <div
                key={exc.id}
                className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5 text-red-500" />
                  <span className="font-mono font-bold">{exc.exceptionDate}</span>
                  <span>
                    {exc.exceptionType === 'day_off'
                      ? isAr
                        ? 'إجازة كاملة'
                        : 'Day Off'
                      : `${isAr ? 'استراحة' : 'Break'} (${exc.startTime}–${exc.endTime})`}
                  </span>
                  {exc.reason && <span className="text-slate-400">• {exc.reason}</span>}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDeleteException(exc.id)}
                  className="p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
