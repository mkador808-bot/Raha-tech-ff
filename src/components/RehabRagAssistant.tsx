'use client';

import React, { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { Sparkles, Send, BookOpen, AlertCircle } from 'lucide-react';

interface RagCitation {
  source_id: string;
  category: string;
  title: string;
  excerpt: string;
  score: number;
}

interface RagResult {
  grounded: boolean;
  answer_ar: string;
  answer_en: string;
  citations: RagCitation[];
  clinical_disclaimer: string;
}

export default function RehabRagAssistant() {
  const { language } = useLanguage();
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<RagResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/ai/rag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      const data = await res.json();
      if (data.success && data.result) {
        setResult(data.result);
      } else {
        setErrorMsg(data.error || 'Failed to query rehabilitation knowledge base.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
      <div className="flex items-center gap-2">
        <div className="p-2 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-raha-gold-600">
          <Sparkles className="w-4 h-4" />
        </div>
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {language === 'ar'
              ? 'المساعد المعرفي للتأهيل الحركي (RAG)'
              : 'Grounded Rehabilitation Knowledge Assistant (RAG)'}
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {language === 'ar'
              ? 'إجابات موثقة من بروتوكولات تمارين راحة تك وإرشادات الأمان — لا تغني عن الطبيب المعالج'
              : 'Citation-backed answers from Raha Tech exercise protocols & safety guidelines — pending clinician review'}
          </p>
        </div>
      </div>

      <form onSubmit={handleAsk} className="flex gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={
            language === 'ar'
              ? 'مثال: ما هو حد الألم الآمن؟ أو كيف أضبط الكاميرا لتمرين الركبة؟'
              : 'e.g., What is the safe pain threshold? Or camera setup for seated knee extension?'
          }
          className="flex-1 px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2.5 rounded-xl bg-raha-gold-500 hover:bg-raha-gold-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{loading ? '...' : language === 'ar' ? 'اسأل' : 'Ask'}</span>
        </button>
      </form>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {result && (
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3 text-xs">
          <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
            {language === 'ar' ? result.answer_ar : result.answer_en}
          </p>

          {result.citations.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-700">
              <div className="font-bold text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5 text-raha-gold-500" />
                <span>{language === 'ar' ? 'المصادر المرجعية:' : 'Provenance Citations:'}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {result.citations.map((c) => (
                  <span
                    key={c.source_id}
                    className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-300"
                  >
                    {c.title} ({c.source_id})
                  </span>
                ))}
              </div>
            </div>
          )}

          <p className="text-[10px] text-slate-500 dark:text-slate-400 italic">
            {result.clinical_disclaimer}
          </p>
        </div>
      )}
    </div>
  );
}
