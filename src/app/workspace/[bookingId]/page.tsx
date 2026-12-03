'use client';

import React, { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import {
  Booking,
  Doctor,
  ExercisePrescription,
  RomProgressPoint,
  MedicalReportRecord,
  PostSessionFeedback,
} from '@/lib/types';
import ExercisePlayer from '@/components/ExercisePlayer';
import RomChart from '@/components/RomChart';
import PostSessionSurvey from '@/components/PostSessionSurvey';
import RehabRagAssistant from '@/components/RehabRagAssistant';
import AiSmartScanModal from '@/components/AiSmartScanModal';
import {
  Activity,
  FileText,
  TrendingUp,
  MessageSquare,
  PhoneCall,
  MessageCircle,
  Video,
  Building,
  CheckCircle,
  AlertCircle,
  Sparkles,
  ShieldAlert,
  Calendar,
  Clock,
  PlusCircle,
  User,
  Stethoscope,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import confetti from 'canvas-confetti';

export default function WorkspacePage() {
  const { t, language, direction } = useLanguage();
  const { user, role } = useAuth();
  const params = useParams();
  const router = useRouter();
  const bookingId = (params?.bookingId as string) || 'booking-seed-1';

  const [booking, setBooking] = useState<Booking | null>(null);
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [exercises, setExercises] = useState<ExercisePrescription[]>([]);
  const [romPoints, setRomPoints] = useState<RomProgressPoint[]>([]);
  const [reports, setReports] = useState<MedicalReportRecord[]>([]);
  const [feedbacks, setFeedbacks] = useState<PostSessionFeedback[]>([]);
  const [loading, setLoading] = useState(true);

  // Active Tab
  const [activeTab, setActiveTab] = useState<'exercises' | 'reports' | 'rom' | 'survey' | 'instructions'>('exercises');

  // AI Smart Scan Modal State
  const [isAiScanOpen, setIsAiScanOpen] = useState(false);

  // Doctor Review state for reports
  const [reviewingReportId, setReviewingReportId] = useState<string | null>(null);
  const [doctorCommentInput, setDoctorCommentInput] = useState('');

  // Doctor new exercise form state
  const [showAddExerciseModal, setShowAddExerciseModal] = useState(false);
  const [newExCanonicalId, setNewExCanonicalId] = useState('wall_push_ups');
  const [newExTitle, setNewExTitle] = useState('');
  const [newExArea, setNewExArea] = useState('');
  const [newExReps, setNewExReps] = useState(10);
  const [newExAngle, setNewExAngle] = useState(60);

  useEffect(() => {
    fetchWorkspaceData();
  }, [bookingId]);

  const fetchWorkspaceData = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workspace/${bookingId}`);
      const data = await res.json();
      if (data.success) {
        setBooking(data.booking);
        setDoctor(data.doctor);
        setExercises(data.exercises || []);
        setRomPoints(data.romPoints || []);
        setReports(data.reports || []);
        setFeedbacks(data.feedbacks || []);
      }
    } catch (err) {
      console.error('Failed to load workspace data', err);
    } finally {
      setLoading(false);
    }
  };

  const handleApproveReport = async (reportId: string) => {
    try {
      const res = await fetch(`/api/workspace/${bookingId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'approve_report',
          reportId,
          doctorComments:
            doctorCommentInput ||
            (language === 'ar'
              ? 'تمت مراجعة الأشعة واعتماد التقرير من الطبيب المعالج.'
              : 'Reviewed and approved by treating physiotherapist.'),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setReports((prev) =>
          prev.map((r) =>
            r.id === reportId
              ? {
                  ...r,
                  isDoctorApproved: true,
                  doctorComments: data.report?.doctorComments || doctorCommentInput,
                }
              : r
          )
        );
        setReviewingReportId(null);
        setDoctorCommentInput('');
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.6 },
          colors: ['#10B981', '#E5A93C'],
        });
      }
    } catch (err) {
      console.error('Approve report failed', err);
    }
  };

  const handleAddExercise = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(`/api/workspace/${bookingId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_exercise',
          canonicalExerciseId: newExCanonicalId,
          titleAr: newExTitle,
          titleEn: newExTitle,
          targetArea: newExArea || 'المفصل المستهدف',
          targetJoint: 'الفقرات / المفصل',
          repetitions: Number(newExReps),
          sets: 3,
          frequency: 'مرتين يومياً',
          targetRomAngle: Number(newExAngle),
          instructionStepsAr: [
            'ابدأ بالوضعية المريحة وشد عضلات الدعم',
            'حرك المفصل ببطء نحو المدى المستهدف',
            'ثبت الوضعية لمدة 3 ثوانٍ',
            'عد ببطء لنقطة البداية',
          ],
          instructionStepsEn: [
            'Begin in neutral posture with core engaged',
            'Move joint slowly toward target angle',
            'Hold for 3 seconds',
            'Return with control to start position',
          ],
        }),
      });
      const data = await res.json();
      if (data.success && data.exercise) {
        setExercises((prev) => [...prev, data.exercise]);
        setShowAddExerciseModal(false);
        setNewExTitle('');
        setNewExArea('');
      }
    } catch (err) {
      console.error('Add exercise failed', err);
    }
  };

  const handleSessionSaved = (payload: { session: unknown; romPoint: unknown }) => {
    if (payload.romPoint && typeof payload.romPoint === 'object') {
      setRomPoints((prev) => [...prev, payload.romPoint as RomProgressPoint]);
    }
    void fetchWorkspaceData();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-16 flex items-center justify-center">
        <div className="text-center space-y-3">
          <Activity className="w-8 h-8 text-raha-gold-500 animate-spin mx-auto" />
          <p className="text-xs font-semibold text-slate-500">{t('loading')}</p>
        </div>
      </div>
    );
  }

  const doctorPhone = doctor?.phone || '+201012345678';
  const doctorWhatsapp = doctor?.whatsapp || '201012345678';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-10 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Top Header Banner: Patient & Treating Doctor Info */}
        <div className="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-raha-gold-800 dark:bg-amber-950/60 dark:text-amber-300">
                  {t('workspaceTitle')}
                </span>
                {booking && (
                  <span className="font-mono text-xs px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 font-bold text-slate-600 dark:text-slate-300">
                    {booking.bookingNumber}
                  </span>
                )}
              </div>

              <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                {language === 'ar' ? 'رحلة التعافي والتأهيل الحركي المشتركة' : 'Continuous Rehabilitation Journey'}
              </h1>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 mt-1">
                <span className="flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                  <Stethoscope className="w-3.5 h-3.5 text-raha-gold-500" />
                  {language === 'ar' ? 'الطبيب المعالج:' : 'Doctor:'}{' '}
                  {doctor ? (language === 'ar' ? doctor.nameAr : doctor.nameEn) : 'د. كريم الهواري'}
                </span>
                <span>•</span>
                <span className="flex items-center gap-1">
                  <User className="w-3.5 h-3.5 text-emerald-500" />
                  {language === 'ar' ? 'المريض:' : 'Patient:'}{' '}
                  {booking?.patientName || 'محمود عثمان'}
                </span>
              </div>
            </div>

            {/* Direct Call & WhatsApp Action Buttons */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Phone */}
              <a
                href={`tel:${doctorPhone}`}
                className="flex items-center gap-1.5 py-2.5 px-4 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 transition-colors shadow-sm"
              >
                <PhoneCall className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>{t('callDoctor')}</span>
              </a>

              {/* WhatsApp */}
              <a
                href={`https://wa.me/${doctorWhatsapp.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                  `مرحباً دكتور، أود الاستفسار بخصوص التمارين التأهيلية في مساحة المتابعة (حجز ${booking?.bookingNumber}).`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 py-2.5 px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors shadow-sm"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{t('whatsappDoctor')}</span>
              </a>
            </div>
          </div>

          {/* Important Medical Reassurance Banner: Remote follow-up after physical appointment */}
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
            <Activity className="w-4 h-4 text-raha-gold-600 shrink-0" />
            <span>{t('remoteFollowupNotice')}</span>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-200 dark:border-slate-800 text-xs font-bold">
          <button
            onClick={() => setActiveTab('exercises')}
            className={`flex items-center gap-2 px-4 py-3 rounded-2xl transition-all shrink-0 ${
              activeTab === 'exercises'
                ? 'bg-raha-gold-500 text-slate-950 shadow-md'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>{t('treatmentPlanTab')}</span>
            <span className="px-1.5 py-0.2 rounded-full bg-black/10 text-[10px]">
              {exercises.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('reports')}
            className={`flex items-center gap-2 px-4 py-3 rounded-2xl transition-all shrink-0 ${
              activeTab === 'reports'
                ? 'bg-raha-gold-500 text-slate-950 shadow-md'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>{t('reportsTab')}</span>
            <span className="px-1.5 py-0.2 rounded-full bg-black/10 text-[10px]">
              {reports.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('rom')}
            className={`flex items-center gap-2 px-4 py-3 rounded-2xl transition-all shrink-0 ${
              activeTab === 'rom'
                ? 'bg-raha-gold-500 text-slate-950 shadow-md'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            <span>{t('romChartTab')}</span>
          </button>

          <button
            onClick={() => setActiveTab('survey')}
            className={`flex items-center gap-2 px-4 py-3 rounded-2xl transition-all shrink-0 ${
              activeTab === 'survey'
                ? 'bg-raha-gold-500 text-slate-950 shadow-md'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span>{t('postSessionSurveyTab')}</span>
          </button>
        </div>

        {/* TAB 1: REHABILITATION EXERCISES */}
        {activeTab === 'exercises' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {language === 'ar' ? 'التمارين العلاجية الموصوفة' : 'Prescribed Exercises'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {language === 'ar'
                    ? 'تابع خطوات الصور المتسلسلة بدقة. يُقيم النظام التكرارات الصحيحة والخاطئة مع إيقاف التمرين فوراً عند استشعار الألم الزائد.'
                    : 'Follow sequential images. Repetitions evaluated with Smart Pain Guard protective fallback.'}
                </p>
              </div>

              {/* Doctor can add new exercise */}
              {role === 'doctor' && (
                <button
                  onClick={() => setShowAddExerciseModal(true)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-slate-800 transition-colors"
                >
                  <PlusCircle className="w-4 h-4 text-raha-gold-500" />
                  <span>{language === 'ar' ? 'إضافة تمرين جديد (للطبيب)' : 'Add Exercise'}</span>
                </button>
              )}
            </div>

            {/* Exercises Grid / Players */}
            <div className="space-y-6">
              {exercises.map((ex) => (
                <ExercisePlayer
                  key={ex.id}
                  exercise={ex}
                  assignedExercises={exercises}
                  bookingId={bookingId}
                  userRole={role}
                  onSessionSaved={handleSessionSaved}
                />
              ))}
            </div>

            {/* Add Exercise Modal */}
            {showAddExerciseModal && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm">
                <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {language === 'ar' ? 'إضافة تمرين تأهيلي جديد للحالة' : 'Add New Exercise Prescription'}
                  </h3>

                  <form onSubmit={handleAddExercise} className="space-y-3 text-xs">
                    <div>
                      <label className="block font-semibold mb-1">
                        {language === 'ar' ? 'نموذج التمرين المدعوم بالذكاء الاصطناعي' : 'AI Trackable Exercise Model'}
                      </label>
                      <select
                        value={newExCanonicalId}
                        onChange={(e) => setNewExCanonicalId(e.target.value)}
                        className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        <optgroup label="Dedicated Biomechanical AI (4 Core)">
                          <option value="wall_push_ups">1. Wall Push-Ups (wall_push_ups)</option>
                          <option value="shoulder_abduction">2. Shoulder Abduction (shoulder_abduction)</option>
                          <option value="standing_march">3. Standing March (standing_march)</option>
                          <option value="ELBOW_EXTENSION">4. Elbow Extension (ELBOW_EXTENSION)</option>
                        </optgroup>
                        <optgroup label="Full Built-In CV Library (17 Exercises)">
                          <option value="seated_knee_extension">Seated Knee Extension (seated_knee_extension)</option>
                          <option value="straight_leg_raise">Straight Leg Raise (straight_leg_raise)</option>
                          <option value="supported_squat">Supported Squat (supported_squat)</option>
                          <option value="standing_hip_abduction">Standing Hip Abduction (standing_hip_abduction)</option>
                          <option value="standing_knee_flexion">Standing Knee Flexion (standing_knee_flexion)</option>
                          <option value="heel_raises">Heel Raises (heel_raises)</option>
                          <option value="glute_bridge">Glute Bridge (glute_bridge)</option>
                          <option value="shoulder_flexion">Shoulder Flexion (shoulder_flexion)</option>
                          <option value="ankle_pumps">Ankle Pumps (ankle_pumps)</option>
                          <option value="seated_marching">Seated Marching (seated_marching)</option>
                          <option value="clamshell">Clamshell (clamshell)</option>
                          <option value="side_lying_leg_raise">Side-Lying Leg Raise (side_lying_leg_raise)</option>
                          <option value="prone_hip_extension">Prone Hip Extension (prone_hip_extension)</option>
                          <option value="seated_hamstring_stretch">Seated Hamstring Stretch (seated_hamstring_stretch)</option>
                          <option value="standing_calf_stretch">Standing Calf Stretch (standing_calf_stretch)</option>
                          <option value="biceps_curl">Biceps Curl (biceps_curl)</option>
                          <option value="seated_shoulder_external_rotation">Seated Shoulder External Rotation (seated_shoulder_external_rotation)</option>
                        </optgroup>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">{language === 'ar' ? 'اسم التمرين' : 'Exercise Name'}</label>
                      <input
                        type="text"
                        required
                        value={newExTitle}
                        onChange={(e) => setNewExTitle(e.target.value)}
                        placeholder="مثال: تمرين إطالة أوتار الركبة الحركي"
                        className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold mb-1">{language === 'ar' ? 'المنطقة والمفصل' : 'Target Joint'}</label>
                      <input
                        type="text"
                        required
                        value={newExArea}
                        onChange={(e) => setNewExArea(e.target.value)}
                        placeholder="مفصل الركبة / أوتار باطن الساق"
                        className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold mb-1">{language === 'ar' ? 'التكرارات المطلوبة' : 'Target Reps'}</label>
                        <input
                          type="number"
                          value={newExReps}
                          onChange={(e) => setNewExReps(Number(e.target.value))}
                          className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">{language === 'ar' ? 'الزاوية المستهدفة ROM' : 'Target ROM Angle'}</label>
                        <input
                          type="number"
                          value={newExAngle}
                          onChange={(e) => setNewExAngle(Number(e.target.value))}
                          className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-bold"
                        />
                      </div>
                    </div>

                    <div className="pt-2 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddExerciseModal(false)}
                        className="px-4 py-2 rounded-xl text-slate-500 hover:bg-slate-100"
                      >
                        {t('cancel')}
                      </button>
                      <button
                        type="submit"
                        className="px-5 py-2 rounded-xl font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950"
                      >
                        {t('save')}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: REPORTS & AI SMART SCAN */}
        {activeTab === 'reports' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {t('reportsTab')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {language === 'ar'
                    ? 'فحص الأشعة والتقارير الطبية بالذكاء الاصطناعي مع مراجعة واعتماد دكتور العلاج الطبيعي'
                    : 'AI preliminary scan drafts reviewed and officially approved by your physiotherapist'}
                </p>
              </div>

              <button
                onClick={() => setIsAiScanOpen(true)}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 shadow-sm active:scale-95 transition-all"
              >
                <Sparkles className="w-4 h-4" />
                <span>{t('aiSmartScan')}</span>
              </button>
            </div>

            {/* Reports List */}
            <div className="space-y-4">
              {reports.map((report) => (
                <div
                  key={report.id}
                  className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4"
                >
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-3">
                      <div className="p-3 rounded-2xl bg-amber-50 dark:bg-slate-800 text-raha-gold-600">
                        <FileText className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                          {report.fileName}
                        </h4>
                        <span className="text-[11px] text-slate-400 uppercase font-semibold">
                          {report.documentType} • {report.createdAt.split('T')[0]}
                        </span>
                      </div>
                    </div>

                    <div>
                      {report.isDoctorApproved ? (
                        <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5">
                          <CheckCircle className="w-4 h-4 text-emerald-600" />
                          <span>{language === 'ar' ? 'معتمد رسمياً من الطبيب المعالج' : 'Officially Approved by Doctor'}</span>
                        </span>
                      ) : (
                        <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800 flex items-center gap-1.5">
                          <Clock className="w-4 h-4 text-raha-gold-600" />
                          <span>{language === 'ar' ? 'مسودة ذكاء اصطناعي (بانتظار اعتماد الطبيب)' : 'AI Draft (Pending Doctor Approval)'}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* AI Preliminary Draft Box */}
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-raha-gold-600 dark:text-raha-gold-400">
                      <Sparkles className="w-4 h-4" />
                      <span>{language === 'ar' ? 'محتوى المسودة الأولية المستخرجة:' : 'Extracted Preliminary Observations:'}</span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed font-mono">
                      {report.aiPreliminaryAnalysis}
                    </p>
                  </div>

                  {/* Doctor Review & Comments */}
                  {report.isDoctorApproved && report.doctorComments ? (
                    <div className="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-1">
                      <span className="text-xs font-bold text-emerald-800 dark:text-emerald-200 block">
                        {language === 'ar' ? 'ملاحظات وتوجيهات الطبيب المعالج:' : 'Doctor Review & Directives:'}
                      </span>
                      <p className="text-xs text-slate-800 dark:text-slate-200">
                        {report.doctorComments}
                      </p>
                    </div>
                  ) : (
                    /* Doctor Action to Review & Approve */
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                      {reviewingReportId === report.id ? (
                        <div className="space-y-3">
                          <textarea
                            rows={2}
                            value={doctorCommentInput}
                            onChange={(e) => setDoctorCommentInput(e.target.value)}
                            placeholder={
                              language === 'ar'
                                ? 'أضف ملاحظاتك الطبية وتوجيهاتك السريرية قبل الاعتماد...'
                                : 'Add clinical comments and directives before official approval...'
                            }
                            className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                          ></textarea>
                          <div className="flex justify-end gap-2">
                            <button
                              onClick={() => setReviewingReportId(null)}
                              className="px-3 py-1.5 text-xs text-slate-500"
                            >
                              {t('cancel')}
                            </button>
                            <button
                              onClick={() => handleApproveReport(report.id)}
                              className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
                            >
                              <CheckCircle className="w-4 h-4" />
                              <span>{language === 'ar' ? 'اعتماد التقرير رسمياً' : 'Approve & Release Report'}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={() => setReviewingReportId(report.id)}
                          className="px-4 py-2 rounded-xl text-xs font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 flex items-center gap-1.5 shadow-sm"
                        >
                          <Stethoscope className="w-4 h-4" />
                          <span>{language === 'ar' ? 'مراجعة واعتماد التقرير (للطبيب)' : 'Review & Approve Report (Doctor)'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* AI Smart Scan Modal */}
            <AiSmartScanModal
              bookingId={bookingId}
              patientId={booking?.patientId || 'patient-demo-1'}
              doctorId={booking?.doctorId || 'doc-1'}
              isOpen={isAiScanOpen}
              onClose={() => setIsAiScanOpen(false)}
              onReportCreated={(newRep) => setReports((prev) => [newRep, ...prev])}
            />
          </div>
        )}

        {/* TAB 3: ROM PROGRESS CHART */}
        {activeTab === 'rom' && (
          <div className="space-y-6">
            <RomChart points={romPoints} />
          </div>
        )}

        {/* TAB 4: POST-SESSION AI SURVEY */}
        {activeTab === 'survey' && (
          <div className="space-y-6">
            <PostSessionSurvey
              bookingId={bookingId}
              onSubmitted={(fb) => setFeedbacks((prev) => [fb, ...prev])}
            />

            {/* Prior Feedbacks History */}
            {feedbacks.length > 0 && (
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {language === 'ar' ? 'سجل تقييمات الجلسات السابقة:' : 'Previous Session Evaluations:'}
                </h4>
                {feedbacks.map((f) => (
                  <div
                    key={f.id}
                    className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        {language === 'ar' ? `جلسة ${f.sessionDate}` : `Session ${f.sessionDate}`}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px]">
                        {f.difficultyLevel === 'easy'
                          ? (language === 'ar' ? 'سهلة' : 'Easy')
                          : f.difficultyLevel === 'moderate'
                          ? (language === 'ar' ? 'مناسبة' : 'Moderate')
                          : (language === 'ar' ? 'صعبة' : 'Hard')}
                      </span>
                    </div>

                    <div className="text-slate-600 dark:text-slate-400">
                      <span>{language === 'ar' ? 'الشعور بالألم: ' : 'Pain: '}</span>
                      <span className={f.experiencedPain ? 'text-red-500 font-bold' : 'text-emerald-500 font-bold'}>
                        {f.experiencedPain
                          ? (language === 'ar' ? `نعم (${f.painLocation} - درجة ${f.painLevel}/10)` : `Yes (${f.painLocation} - ${f.painLevel}/10)`)
                          : (language === 'ar' ? 'لا يوجد ألم' : 'None')}
                      </span>
                    </div>

                    {f.patientComments && (
                      <p className="text-slate-500 italic pt-1">
                        &quot;{f.patientComments}&quot;
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Grounded AI Rehabilitation Knowledge Assistant (RAG) */}
        <RehabRagAssistant />
      </div>
    </div>
  );
}
