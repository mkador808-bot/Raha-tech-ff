'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLanguage } from '@/context/LanguageContext';
import { ShieldCheck, CheckCircle2, XCircle, FileText, ExternalLink, Users } from 'lucide-react';

interface VerificationRow {
  id: string;
  doctor_id: string;
  document_type: string;
  document_path: string;
  document_name: string;
  ai_confidence_score: number;
  has_official_stamp_or_signature: boolean;
  review_status: string;
  review_notes: string | null;
  created_at: string;
  doctors?: {
    id: string;
    name_ar: string;
    name_en: string;
    email: string;
    primary_specialty: string;
    governorate: string;
    is_verified_admin: boolean;
  };
}

export default function AdminVerificationsPage() {
  const { language } = useLanguage();
  const [docs, setDocs] = useState<VerificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadDocs = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/verifications', { cache: 'no-store' });
      const data = await res.json();
      if (data.success) {
        setDocs(data.documents);
      } else {
        setErrorMsg(data.error || 'Failed to load verification queue.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDocs();
  }, []);

  const handleDecision = async (documentId: string, decision: 'approved' | 'rejected') => {
    setBusyId(documentId);
    try {
      const res = await fetch('/api/admin/verifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId,
          decision,
          reviewNotes:
            decision === 'approved'
              ? 'Credentials verified by Raha Tech administrator.'
              : 'Credentials rejected during administrator review.',
        }),
      });
      const data = await res.json();
      if (data.success) {
        await loadDocs();
      } else {
        setErrorMsg(data.error || 'Action failed');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenDocument = async (path: string) => {
    if (!path) return;
    const res = await fetch(
      `/api/storage/signed-url?bucket=doctor-credentials&path=${encodeURIComponent(path)}`
    );
    const data = await res.json();
    if (data.success && data.signedUrl) {
      window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
    } else {
      setErrorMsg(data.error || 'Unable to open credential file.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-raha-gold-600 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>{language === 'ar' ? 'لوحة مراجعة الإدارة' : 'Administrator Governance'}</span>
            </span>
            <h1 className="text-2xl font-black text-slate-900 dark:text-white mt-1">
              {language === 'ar'
                ? 'اعتماد وثائق وتراخيص الأطباء'
                : 'Doctor Credential Verification Queue'}
            </h1>
          </div>
          <Link
            href="/admin"
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200 hover:border-raha-gold-500 flex items-center gap-1.5"
          >
            <Users className="w-4 h-4 text-raha-gold-500" />
            <span>{language === 'ar' ? 'إدارة المستخدمين' : 'User Management'}</span>
          </Link>
        </div>

        {errorMsg && (
          <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="text-center py-12 text-xs text-slate-500">
            {language === 'ar' ? 'جاري تحميل طلبات الاعتماد...' : 'Loading verification requests...'}
          </div>
        ) : docs.length === 0 ? (
          <div className="p-10 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
            {language === 'ar'
              ? 'لا توجد وثائق بانتظار المراجعة حالياً.'
              : 'No credential documents in the queue.'}
          </div>
        ) : (
          <div className="space-y-4">
            {docs.map((doc) => (
              <div
                key={doc.id}
                className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 text-xs">
                  <div className="font-bold text-sm text-slate-900 dark:text-white">
                    {doc.doctors?.name_ar || doc.doctors?.name_en || doc.doctor_id}
                  </div>
                  <div className="text-slate-500">
                    {doc.doctors?.email} • {doc.document_type} • AI Confidence: {doc.ai_confidence_score}%
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <span className="px-2.5 py-0.5 rounded-full font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                      {doc.review_status}
                    </span>
                    {doc.document_path && (
                      <button
                        type="button"
                        onClick={() => handleOpenDocument(doc.document_path)}
                        className="inline-flex items-center gap-1 text-raha-gold-600 hover:underline font-semibold"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{doc.document_name}</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === doc.id}
                    onClick={() => handleDecision(doc.id, 'approved')}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{language === 'ar' ? 'اعتماد' : 'Approve'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === doc.id}
                    onClick={() => handleDecision(doc.id, 'rejected')}
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>{language === 'ar' ? 'رفض' : 'Reject'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
