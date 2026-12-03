'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useLanguage } from '@/context/LanguageContext';
import { GOVERNORATES, SPECIALTIES } from '@/data/specialties';
import {
  ShieldCheck,
  Users,
  Stethoscope,
  Search,
  UserPlus,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Mail,
  FileCheck,
  Copy,
} from 'lucide-react';

interface PatientRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  age: number | null;
  gender: string | null;
  governorate: string;
  medical_conditions: string[];
  created_at: string;
}

interface DoctorRow {
  id: string;
  name_ar: string;
  name_en: string;
  email: string;
  phone: string;
  age: number | null;
  gender: string | null;
  governorate: string;
  classification: string;
  primary_specialty: string;
  online_available: boolean;
  is_verified_admin: boolean;
  rating: number;
  reviews_count: number;
  years_of_experience: number;
  created_at: string;
}

interface CreatedUserBanner {
  id: string;
  role: 'patient' | 'doctor';
  email: string;
  fullName: string;
  provisioningMode: 'invite' | 'temp_password';
  temporaryPassword?: string;
}

export default function AdminDashboardPage() {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const [activeTab, setActiveTab] = useState<'patients' | 'doctors'>('patients');
  const [search, setSearch] = useState('');
  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [doctors, setDoctors] = useState<DoctorRow[]>([]);
  const [stats, setStats] = useState({
    totalPatients: 0,
    totalDoctors: 0,
    verifiedDoctors: 0,
    unverifiedDoctors: 0,
    pendingVerifications: 0,
    totalBookings: 0,
  });
  const [togglingDocId, setTogglingDocId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Create Modal State
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createRole, setCreateRole] = useState<'patient' | 'doctor'>('patient');
  const [provisioningMode, setProvisioningMode] = useState<'temp_password' | 'invite'>('temp_password');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+2010');
  const [fullName, setFullName] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [age, setAge] = useState(32);
  const [gender, setGender] = useState<'male' | 'female'>('male');
  const [governorate, setGovernorate] = useState('cairo');
  const [primarySpecialty, setPrimarySpecialty] = useState('orthopedic');
  const [classification, setClassification] = useState<'general' | 'specialized' | 'general_specialized'>('specialized');
  const [tempPassword, setTempPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [createdBanner, setCreatedBanner] = useState<CreatedUserBanner | null>(null);
  const [copiedPass, setCopiedPass] = useState(false);

  const loadUsers = useCallback(async (query = '') => {
    setLoading(true);
    setErrorMsg('');
    try {
      const qs = query.trim() ? `?search=${encodeURIComponent(query.trim())}` : '';
      const res = await fetch(`/api/admin/users${qs}`, { cache: 'no-store' });
      const data = await res.json();
      if (data.success) {
        setPatients(data.patients ?? []);
        setDoctors(data.doctors ?? []);
        if (data.stats) {
          setStats(data.stats);
        }
      } else {
        setErrorMsg(data.error || (isAr ? 'تعذر تحميل المستخدمين.' : 'Failed to load users.'));
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }, [isAr]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadUsers(search);
  };

  const openCreateModal = (role: 'patient' | 'doctor') => {
    setCreateRole(role);
    setFormError('');
    setCreatedBanner(null);
    setEmail('');
    setPhone('+2010');
    setFullName('');
    setNameAr('');
    setNameEn('');
    setAge(role === 'doctor' ? 36 : 30);
    setTempPassword('');
    setShowCreateForm(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError('');
    setCreatedBanner(null);

    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: createRole,
          email,
          phone,
          fullName: createRole === 'patient' ? fullName : nameAr || nameEn,
          nameAr: createRole === 'doctor' ? nameAr : undefined,
          nameEn: createRole === 'doctor' ? nameEn : undefined,
          age: Number(age),
          gender,
          governorate,
          primarySpecialty: createRole === 'doctor' ? primarySpecialty : undefined,
          classification: createRole === 'doctor' ? classification : undefined,
          provisioningMode,
          temporaryPassword: provisioningMode === 'temp_password' ? tempPassword : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setFormError(data.error || (isAr ? 'تعذر إنشاء الحساب.' : 'Failed to create account.'));
        return;
      }

      setCreatedBanner(data.user);
      setShowCreateForm(false);
      await loadUsers(search);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleDoctorVerification = async (doctorId: string, nextVerified: boolean) => {
    setTogglingDocId(doctorId);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doctorId, isVerifiedAdmin: nextVerified }),
      });
      const data = await res.json();
      if (data.success) {
        await loadUsers(search);
      } else {
        setErrorMsg(data.error || (isAr ? 'تعذر تحديث حالة الطبيب.' : 'Failed to update doctor verification.'));
      }
    } finally {
      setTogglingDocId(null);
    }
  };

  const copyPassword = async (pwd: string) => {
    try {
      await navigator.clipboard.writeText(pwd);
      setCopiedPass(true);
      setTimeout(() => setCopiedPass(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-10 px-4 sm:px-6 lg:px-8 transition-colors">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-xs font-bold text-raha-gold-600 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>{isAr ? 'لوحة إدارة المستخدمين — Raha تك' : 'Raha Tech Admin User Management'}</span>
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-1">
              {isAr ? 'إدارة حسابات المرضى والأطباء' : 'Patients & Doctors Administration'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isAr
                ? 'إنشاء وبحث ومراجعة حسابات المرضى والأطباء بأمان عبر Supabase Auth Admin API'
                : 'Securely create, search, and inspect linked patient and doctor accounts via Supabase Auth Admin API.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/verifications"
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200 hover:border-raha-gold-500 flex items-center gap-1.5"
            >
              <FileCheck className="w-4 h-4 text-raha-gold-500" />
              <span>{isAr ? 'مراجعة تراخيص الأطباء' : 'Credential Verifications'}</span>
            </Link>

            <button
              type="button"
              onClick={() => openCreateModal('patient')}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              <UserPlus className="w-4 h-4" />
              <span>{isAr ? 'إضافة مريض' : 'New Patient'}</span>
            </button>

            <button
              type="button"
              onClick={() => openCreateModal('doctor')}
              className="px-4 py-2.5 rounded-xl bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              <UserPlus className="w-4 h-4" />
              <span>{isAr ? 'إضافة طبيب' : 'New Doctor'}</span>
            </button>
          </div>
        </div>

        {/* Live Platform Statistics Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'إجمالي المرضى' : 'Total Patients'}
            </div>
            <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
              {stats.totalPatients}
            </div>
          </div>

          <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'إجمالي الأطباء' : 'Total Doctors'}
            </div>
            <div className="text-2xl font-black text-raha-gold-600 dark:text-raha-gold-400 mt-1">
              {stats.totalDoctors}
            </div>
          </div>

          <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'أطباء معتمدون / بانتظار الاعتماد' : 'Verified / Unverified Doctors'}
            </div>
            <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">
              {stats.verifiedDoctors}{' '}
              <span className="text-sm font-bold text-amber-600">
                / {stats.unverifiedDoctors}
              </span>
            </div>
          </div>

          <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'الحجوزات / طلبات التوثيق' : 'Bookings / Pending Docs'}
            </div>
            <div className="text-2xl font-black text-blue-600 dark:text-blue-400 mt-1">
              {stats.totalBookings}{' '}
              <span className="text-sm font-bold text-slate-500">
                / {stats.pendingVerifications}
              </span>
            </div>
          </div>
        </div>

        {/* Created User Success Banner (with one-time temp password if applicable) */}
        {createdBanner && (
          <div className="p-5 rounded-3xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-2">
            <div className="flex items-center gap-2 font-bold text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>
                {isAr
                  ? `تم إنشاء حساب ${createdBanner.role === 'doctor' ? 'الطبيب' : 'المريض'} بنجاح (${createdBanner.email})`
                  : `${createdBanner.role === 'doctor' ? 'Doctor' : 'Patient'} account created (${createdBanner.email})`}
              </span>
            </div>
            <div className="text-[11px] opacity-90">
              Auth UUID: <code className="font-mono">{createdBanner.id}</code>
              {createdBanner.role === 'doctor' && (
                <span>
                  {' '}• {isAr ? 'الحالة: غير معتمد افتراضياً (بانتظار مراجعة الإدارة)' : 'Status: Unverified by default (pending admin verification)'}
                </span>
              )}
            </div>
            {createdBanner.provisioningMode === 'invite' ? (
              <p className="font-semibold">
                {isAr
                  ? 'تم إرسال رسالة دعوة عبر البريد الإلكتروني لتعيين كلمة المرور وتفعيل الحساب.'
                  : 'An invitation email has been sent so the user can set their password and activate the account.'}
              </p>
            ) : (
              createdBanner.temporaryPassword && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="font-bold">
                    {isAr ? 'كلمة المرور المؤقتة (تظهر مرة واحدة فقط):' : 'One-Time Temporary Password:'}
                  </span>
                  <code className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 font-mono font-bold text-slate-900 dark:text-white">
                    {createdBanner.temporaryPassword}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyPassword(createdBanner.temporaryPassword!)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedPass ? (isAr ? 'تم النسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}</span>
                  </button>
                </div>
              )
            )}
          </div>
        )}

        {errorMsg && (
          <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Tabs & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('patients')}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 border transition-all ${
                activeTab === 'patients'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>{isAr ? 'المرضى' : 'Patients'}</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/10">
                {patients.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('doctors')}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 border transition-all ${
                activeTab === 'doctors'
                  ? 'bg-raha-gold-500 text-slate-950 border-raha-gold-500 shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
              }`}
            >
              <Stethoscope className="w-4 h-4" />
              <span>{isAr ? 'الأطباء' : 'Doctors'}</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/10">
                {doctors.length}
              </span>
            </button>
          </div>

          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
            <div className="relative">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isAr ? 'بحث بالاسم، البريد، الهاتف...' : 'Search name, email, phone...'}
                className="w-64 ps-9 pe-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-raha-gold-500"
              />
              <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3" />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold"
            >
              {isAr ? 'بحث' : 'Search'}
            </button>
          </form>
        </div>

        {/* Create User Modal / Drawer */}
        {showCreateForm && (
          <form
            onSubmit={handleCreateSubmit}
            className="p-6 rounded-3xl bg-white dark:bg-slate-900 border-2 border-raha-gold-400 dark:border-raha-gold-600 shadow-lg space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-black text-slate-900 dark:text-white">
                {createRole === 'doctor'
                  ? isAr
                    ? 'إنشاء حساب طبيب جديد (غير معتمد افتراضياً)'
                    : 'Create New Doctor Account (Unverified by Default)'
                  : isAr
                    ? 'إنشاء حساب مريض جديد'
                    : 'Create New Patient Account'}
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="text-xs font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                ✕ {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                {formError}
              </div>
            )}

            {/* Provisioning Mode Toggle */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <button
                type="button"
                onClick={() => setProvisioningMode('temp_password')}
                className={`p-3 rounded-2xl border-2 text-start flex items-center gap-2.5 ${
                  provisioningMode === 'temp_password'
                    ? 'border-raha-gold-500 bg-amber-50/50 dark:bg-amber-950/20 font-bold'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <KeyRound className="w-4 h-4 text-raha-gold-600 shrink-0" />
                <div>
                  <div>{isAr ? 'كلمة مرور مؤقتة آمنة' : 'Secure Temporary Password'}</div>
                  <div className="text-[10px] text-slate-500 font-normal">
                    {isAr ? 'توليد أو إدخال كلمة مرور مؤقتة (8 أحرف فأكثر)' : 'Auto-generate or set a temporary password (8+ chars)'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setProvisioningMode('invite')}
                className={`p-3 rounded-2xl border-2 text-start flex items-center gap-2.5 ${
                  provisioningMode === 'invite'
                    ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 font-bold'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <Mail className="w-4 h-4 text-emerald-600 shrink-0" />
                <div>
                  <div>{isAr ? 'دعوة عبر البريد الإلكتروني' : 'Email Invitation Link'}</div>
                  <div className="text-[10px] text-slate-500 font-normal">
                    {isAr ? 'إرسال رابط دعوة Supabase Auth (يتطلب SMTP)' : 'Send Supabase Auth invite email (requires SMTP)'}
                  </div>
                </div>
              </button>
            </div>

            {createRole === 'patient' ? (
              <div>
                <label className="block text-xs font-semibold mb-1">
                  {isAr ? 'الاسم الكامل للمريض' : 'Patient Full Name'} *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    {isAr ? 'اسم الطبيب (بالعربية)' : 'Doctor Name (Arabic)'} *
                  </label>
                  <input
                    type="text"
                    required
                    value={nameAr}
                    onChange={(e) => setNameAr(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    {isAr ? 'اسم الطبيب (بالإنجليزية)' : 'Doctor Name (English)'} *
                  </label>
                  <input
                    type="text"
                    required
                    value={nameEn}
                    onChange={(e) => setNameEn(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  {isAr ? 'البريد الإلكتروني (فريد لكل حساب)' : 'Unique Email Address'} *
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  {isAr ? 'رقم الهاتف' : 'Phone Number'} *
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">{isAr ? 'العمر' : 'Age'}</label>
                <input
                  type="number"
                  min={createRole === 'doctor' ? 21 : 1}
                  max={100}
                  value={age}
                  onChange={(e) => setAge(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">{isAr ? 'النوع' : 'Gender'}</label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'male' | 'female')}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="male">{isAr ? 'ذكر' : 'Male'}</option>
                  <option value="female">{isAr ? 'أنثى' : 'Female'}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">{isAr ? 'المحافظة' : 'Governorate'}</label>
                <select
                  value={governorate}
                  onChange={(e) => setGovernorate(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  {GOVERNORATES.map((g) => (
                    <option key={g.id} value={g.id}>
                      {isAr ? g.nameAr : g.nameEn}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {createRole === 'doctor' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    {isAr ? 'التخصص الرئيسي' : 'Primary Specialty'}
                  </label>
                  <select
                    value={primarySpecialty}
                    onChange={(e) => setPrimarySpecialty(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    {SPECIALTIES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {isAr ? s.nameAr : s.nameEn}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    {isAr ? 'التصنيف المهني' : 'Classification'}
                  </label>
                  <select
                    value={classification}
                    onChange={(e) =>
                      setClassification(
                        e.target.value as 'general' | 'specialized' | 'general_specialized'
                      )
                    }
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="general">{isAr ? 'علاج طبيعي عام' : 'General'}</option>
                    <option value="specialized">{isAr ? 'متخصص' : 'Specialized'}</option>
                    <option value="general_specialized">
                      {isAr ? 'عام + متخصص' : 'General + Specialized'}
                    </option>
                  </select>
                </div>
              </div>
            )}

            {provisioningMode === 'temp_password' && (
              <div>
                <label className="block text-xs font-semibold mb-1">
                  {isAr
                    ? 'كلمة مرور مؤقتة (اختياري — اتركه فارغاً لتوليد كلمة مرور عشوائية آمنة)'
                    : 'Temporary Password (Optional — leave blank to auto-generate a secure password)'}
                </label>
                <input
                  type="text"
                  minLength={8}
                  value={tempPassword}
                  onChange={(e) => setTempPassword(e.target.value)}
                  placeholder={isAr ? 'توليد تلقائي آمن' : 'Auto-generated if left empty'}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 text-xs sm:text-sm disabled:opacity-50"
            >
              {submitting
                ? isAr
                  ? 'جاري الإنشاء...'
                  : 'Creating...'
                : isAr
                  ? 'تأكيد إنشاء الحساب'
                  : 'Create Account'}
            </button>
          </form>
        )}

        {/* Table Listing */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          {loading ? (
            <div className="p-12 text-center text-xs text-slate-500">
              {isAr ? 'جاري تحميل البيانات...' : 'Loading accounts...'}
            </div>
          ) : activeTab === 'patients' ? (
            patients.length === 0 ? (
              <div className="p-12 text-center text-xs text-slate-500">
                {isAr ? 'لا توجد حسابات مرضى مطابقة.' : 'No patient accounts found.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="p-4 text-start">{isAr ? 'الاسم' : 'Name'}</th>
                      <th className="p-4 text-start">{isAr ? 'البريد الإلكتروني' : 'Email'}</th>
                      <th className="p-4 text-start">{isAr ? 'الهاتف' : 'Phone'}</th>
                      <th className="p-4 text-start">{isAr ? 'المحافظة' : 'Governorate'}</th>
                      <th className="p-4 text-start">{isAr ? 'العمر / النوع' : 'Age / Gender'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {patients.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                        <td className="p-4 font-bold text-slate-900 dark:text-white">{p.name}</td>
                        <td className="p-4 text-slate-600 dark:text-slate-300">{p.email}</td>
                        <td className="p-4 text-slate-600 dark:text-slate-300">{p.phone}</td>
                        <td className="p-4 text-slate-600 dark:text-slate-300">{p.governorate}</td>
                        <td className="p-4 text-slate-600 dark:text-slate-300">
                          {p.age ?? '-'} / {p.gender ?? '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : doctors.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-500">
              {isAr ? 'لا توجد حسابات أطباء مطابقة.' : 'No doctor accounts found.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="p-4 text-start">{isAr ? 'الطبيب' : 'Doctor'}</th>
                    <th className="p-4 text-start">{isAr ? 'البريد الإلكتروني' : 'Email'}</th>
                    <th className="p-4 text-start">{isAr ? 'التخصص' : 'Specialty'}</th>
                    <th className="p-4 text-start">{isAr ? 'المحافظة' : 'Governorate'}</th>
                    <th className="p-4 text-start">{isAr ? 'حالة الاعتماد' : 'Verification'}</th>
                    <th className="p-4 text-start">{isAr ? 'إجراء' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {doctors.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="p-4 font-bold text-slate-900 dark:text-white">
                        {isAr ? d.name_ar || d.name_en : d.name_en || d.name_ar}
                      </td>
                      <td className="p-4 text-slate-600 dark:text-slate-300">{d.email}</td>
                      <td className="p-4 text-slate-600 dark:text-slate-300">{d.primary_specialty}</td>
                      <td className="p-4 text-slate-600 dark:text-slate-300">{d.governorate}</td>
                      <td className="p-4">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            d.is_verified_admin
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                          }`}
                        >
                          {d.is_verified_admin
                            ? isAr
                              ? 'معتمد'
                              : 'Verified'
                            : isAr
                              ? 'غير معتمد'
                              : 'Unverified'}
                        </span>
                      </td>
                      <td className="p-4">
                        <button
                          type="button"
                          disabled={togglingDocId === d.id}
                          onClick={() =>
                            handleToggleDoctorVerification(d.id, !d.is_verified_admin)
                          }
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold disabled:opacity-50 ${
                            d.is_verified_admin
                              ? 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          }`}
                        >
                          {d.is_verified_admin
                            ? isAr
                              ? 'إلغاء الاعتماد'
                              : 'Revoke'
                            : isAr
                              ? 'اعتماد الطبيب'
                              : 'Approve'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
