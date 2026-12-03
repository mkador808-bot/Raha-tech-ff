'use client';

import React, { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { MedicalReportRecord } from '@/lib/types';
import {
  UploadCloud,
  FileText,
  Sparkles,
  Loader2,
  CheckCircle,
  AlertTriangle,
  X,
  ShieldAlert,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface AiSmartScanModalProps {
  bookingId: string;
  patientId: string;
  doctorId: string;
  isOpen: boolean;
  onClose: () => void;
  onReportCreated?: (report: MedicalReportRecord) => void;
}

export default function AiSmartScanModal({
  bookingId,
  patientId,
  doctorId,
  isOpen,
  onClose,
  onReportCreated,
}: AiSmartScanModalProps) {
  const { t, language } = useLanguage();

  const [documentType, setDocumentType] = useState<'xray' | 'mri' | 'lab' | 'prescription' | 'report'>('mri');
  const [fileName, setFileName] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setIsAnalyzing(true);
    setErrorMsg('');
    setAnalysisResult(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('bookingId', bookingId);
      formData.append('fileType', documentType);

      const response = await fetch('/api/ai-scan', {
        method: 'POST',
        body: formData,
      });

      const data = await response.json();
      if (data.success) {
        setAnalysisResult(data.analysis);
        confetti({
          particleCount: 60,
          spread: 70,
          origin: { y: 0.6 },
          colors: ['#D99427', '#3B82F6'],
        });
        if (data.reportRecord && onReportCreated) {
          onReportCreated(data.reportRecord);
        }
      } else {
        setErrorMsg(data.error || 'AI analysis failed');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Error running AI Smart Scan');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleReset = () => {
    setFileName('');
    setAnalysisResult(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-5 transition-all">
        <button
          onClick={handleReset}
          className="absolute top-5 end-5 p-2 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-white bg-slate-100 dark:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>

        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-raha-gold-600 dark:text-raha-gold-400 mb-1">
            <Sparkles className="w-4 h-4" />
            <span>{t('aiSmartScan')}</span>
          </div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">
            {language === 'ar' ? 'المسح الذكي للأشعة والتقارير الطبية' : 'AI Smart Scan for Medical Documents'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t('uploadScanPrompt')}
          </p>
        </div>

        {/* Safety Disclaimer Reminder */}
        <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-raha-gold-600 shrink-0" />
          <span>
            {language === 'ar'
              ? 'تنبيه أمان طبي: يُنتج الذكاء الاصطناعي مسودة أولية استرشادية فقط، ولا يتم اعتمادها إلا بعد مراجعة وتوقيع أخصائي العلاج الطبيعي المعالج.'
              : 'Medical Safety: AI generates an advisory draft only; official communication requires treating physiotherapist review & approval.'}
          </span>
        </div>

        {/* Doc type selection */}
        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
            {language === 'ar' ? 'نوع الوثيقة المرفوعة:' : 'Document Category:'}
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            {[
              { id: 'mri', ar: 'رنين مغناطيسي MRI', en: 'MRI Scan' },
              { id: 'xray', ar: 'أشعة سينية X-Ray', en: 'X-Ray' },
              { id: 'report', ar: 'تقرير طبي سريري', en: 'Clinical Report' },
              { id: 'lab', ar: 'تحاليل مخبرية', en: 'Lab Results' },
              { id: 'prescription', ar: 'روشتة سابقة', en: 'Prescription' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDocumentType(t.id as any)}
                className={`p-2 rounded-xl border text-center font-bold transition-all ${
                  documentType === t.id
                    ? 'border-raha-gold-500 bg-amber-50 dark:bg-amber-950/40 text-raha-gold-800 dark:text-raha-gold-200'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                {language === 'ar' ? t.ar : t.en}
              </button>
            ))}
          </div>
        </div>

        {/* Upload Box */}
        <label className="border-2 border-dashed border-amber-300 dark:border-slate-700 hover:border-raha-gold-500 rounded-2xl p-6 flex flex-col items-center justify-center text-center cursor-pointer bg-slate-50 dark:bg-slate-800/60 transition-colors">
          <input
            type="file"
            accept=".jpg,.jpeg,.png,.pdf,.dcm"
            onChange={handleFileUpload}
            disabled={isAnalyzing}
            className="sr-only"
          />
          <UploadCloud className="w-8 h-8 text-raha-gold-500 mb-2" />
          <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
            {fileName ? fileName : language === 'ar' ? 'اختر صورة الأشعة أو التقرير لبدء المسح' : 'Select Scan or Report to start AI analysis'}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            JPG, PNG, PDF, DICOM
          </p>
        </label>

        {/* Analyzing Spinner */}
        {isAnalyzing && (
          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center gap-3">
            <Loader2 className="w-5 h-5 text-raha-gold-600 animate-spin shrink-0" />
            <div className="text-xs">
              <p className="font-bold text-raha-gold-800 dark:text-raha-gold-200">
                {language === 'ar' ? 'جاري الفحص واستخراج المسودة الأولية...' : 'Analyzing document & drafting preliminary report...'}
              </p>
              <p className="text-slate-500 text-[11px] mt-0.5">
                {language === 'ar' ? 'الذكاء الاصطناعي يستخرج المؤشرات الحركية للمفصل والأربطة' : 'AI extracting joint markers & anatomical observations'}
              </p>
            </div>
          </div>
        )}

        {/* Analysis Result Box */}
        {analysisResult && (
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
              <span className="flex items-center gap-1.5 text-raha-gold-600 dark:text-raha-gold-400">
                <Sparkles className="w-4 h-4" />
                {language === 'ar' ? 'مسودة التحليل الأولي (بانتظار مراجعة الطبيب)' : 'Preliminary AI Draft (Awaiting Doctor Review)'}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px]">
                {language === 'ar' ? 'قيد التدقيق' : 'Pending Review'}
              </span>
            </div>

            <div className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-100 dark:border-slate-800 font-mono text-[11px]">
              {analysisResult}
            </div>

            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
              ✓ {language === 'ar' ? 'تم إرسال المسودة إلى حساب طبيبك المعالج ليقوم بمراجعتها واعتماد التقرير النهائي.' : 'Draft successfully forwarded to your doctor for review and official release.'}
            </p>

            <button
              onClick={handleReset}
              className="w-full py-2.5 rounded-xl font-bold bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 text-xs shadow-sm transition-all"
            >
              {language === 'ar' ? 'تم، العودة إلى مساحة المتابعة' : 'Done, Return to Workspace'}
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-2xl bg-red-50 text-red-700 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>
    </div>
  );
}
