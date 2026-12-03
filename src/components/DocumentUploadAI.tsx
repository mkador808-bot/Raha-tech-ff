'use client';

import React, { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { VerificationDocument } from '@/lib/types';
import {
  UploadCloud,
  FileCheck,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  FileText,
  Sparkles,
} from 'lucide-react';

interface DocumentUploadAIProps {
  doctorName?: string;
  onVerificationComplete: (verification: VerificationDocument) => void;
}

export default function DocumentUploadAI({
  doctorName,
  onVerificationComplete,
}: DocumentUploadAIProps) {
  const { t, language } = useLanguage();
  const [docType, setDocType] = useState<'practice_license' | 'qualification_certificate'>('practice_license');
  const [fileName, setFileName] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [verificationResult, setVerificationResult] = useState<VerificationDocument | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setIsVerifying(true);
    setErrorMsg('');
    setVerificationResult(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('docType', docType);
      formData.append('doctorName', doctorName || 'أخصائي علاج طبيعي');

      const response = await fetch('/api/verify-document', {
        method: 'POST',
        body: formData,
      });

      const data = await response.json();
      if (data.success && data.verification) {
        setVerificationResult(data.verification);
        onVerificationComplete(data.verification);
      } else {
        setErrorMsg(data.error || t('verifiedFail'));
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Verification process encountered an error');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="p-5 rounded-3xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 space-y-4">
      <div className="flex items-center justify-between">
        <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-raha-gold-500" />
          <span>{t('verificationDocLabel')}</span>
        </label>
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-raha-gold-100 text-raha-gold-800 dark:bg-raha-gold-950/60 dark:text-raha-gold-300 font-bold">
          {language === 'ar' ? 'فحص ذكاء اصطناعي' : 'AI Verification'}
        </span>
      </div>

      {/* Document Type Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <button
          type="button"
          onClick={() => setDocType('practice_license')}
          className={`p-2.5 rounded-xl border text-start transition-all ${
            docType === 'practice_license'
              ? 'border-raha-gold-500 bg-amber-50 dark:bg-amber-950/40 text-slate-900 dark:text-white font-bold'
              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
          }`}
        >
          {t('docTypeLicense')}
        </button>

        <button
          type="button"
          onClick={() => setDocType('qualification_certificate')}
          className={`p-2.5 rounded-xl border text-start transition-all ${
            docType === 'qualification_certificate'
              ? 'border-raha-gold-500 bg-amber-50 dark:bg-amber-950/40 text-slate-900 dark:text-white font-bold'
              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
          }`}
        >
          {t('docTypeCert')}
        </button>
      </div>

      {/* Upload Box */}
      <label className="relative border-2 border-dashed border-amber-300 dark:border-slate-600 hover:border-raha-gold-500 rounded-2xl p-5 flex flex-col items-center justify-center text-center cursor-pointer bg-white dark:bg-slate-800 transition-colors">
        <input
          type="file"
          accept=".jpg,.jpeg,.png,.pdf"
          onChange={handleFileUpload}
          disabled={isVerifying}
          className="sr-only"
        />
        <UploadCloud className="w-8 h-8 text-raha-gold-500 mb-2" />
        <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
          {fileName ? fileName : t('docUploadPrompt')}
        </p>
        <p className="text-[11px] text-slate-400 mt-1">
          {language === 'ar'
            ? 'صيغ مدعومة: JPG, PNG, PDF (يشترط ختم النسر أو ختم النقابة)'
            : 'Supported: JPG, PNG, PDF (Official syndicate seal or signature required)'}
        </p>
      </label>

      {/* AI Processing Indicator */}
      {isVerifying && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center gap-3">
          <Loader2 className="w-5 h-5 text-raha-gold-600 animate-spin shrink-0" />
          <div className="text-xs">
            <p className="font-bold text-raha-gold-800 dark:text-raha-gold-200">
              {t('aiVerificationStatus')}
            </p>
            <p className="text-slate-600 dark:text-slate-300 mt-0.5">
              {t('verifyingDoc')}
            </p>
          </div>
        </div>
      )}

      {/* AI Verification Succeeded */}
      {verificationResult && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 space-y-2">
          <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200 font-bold text-xs">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{t('verifiedSuccess')}</span>
            <span className="ms-auto px-2 py-0.5 rounded-full bg-emerald-200/80 dark:bg-emerald-800 text-[10px] text-emerald-950 dark:text-emerald-100 font-bold">
              {verificationResult.verificationConfidence}% {language === 'ar' ? 'نسبة ثقة الفحص' : 'Confidence'}
            </span>
          </div>

          {verificationResult.extractedInfo && (
            <div className="mt-2 pt-2 border-t border-emerald-200/60 dark:border-emerald-800/60 text-xs space-y-1 text-slate-700 dark:text-slate-300">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">{language === 'ar' ? 'رقم القيد / الترخيص:' : 'License No:'}</span>
                <span className="font-bold font-mono">{verificationResult.extractedInfo.licenseNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">{language === 'ar' ? 'الجهة المصدرة:' : 'Issuing Authority:'}</span>
                <span className="font-bold">{verificationResult.extractedInfo.issuingAuthority}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">{language === 'ar' ? 'الختم والتوقيع الرسمي:' : 'Seal & Signature:'}</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                  {verificationResult.hasOfficialStampOrSignature
                    ? (language === 'ar' ? '✓ تم التحقق من الختم الرسمي' : '✓ Official Stamp Verified')
                    : (language === 'ar' ? 'غير مؤكد' : 'Unconfirmed')}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 italic pt-1">
                {verificationResult.extractedInfo.notes}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Error Message */}
      {errorMsg && (
        <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center gap-2 text-xs text-red-700 dark:text-red-300">
          <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
