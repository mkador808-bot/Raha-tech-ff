'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLanguage } from '@/context/LanguageContext';
import { SPECIALTIES, GOVERNORATES } from '@/data/specialties';
import { Doctor, SpecialtyId, DoctorClassification } from '@/lib/types';
import DoctorCard from '@/components/DoctorCard';
import BookingModal from '@/components/BookingModal';
import {
  Search,
  Filter,
  SlidersHorizontal,
  Sparkles,
  MapPin,
  Star,
  DollarSign,
  Stethoscope,
  Info,
  CheckCircle,
} from 'lucide-react';

function DoctorSearchContent() {
  const { t, language, direction } = useLanguage();
  const searchParams = useSearchParams();

  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSpecialty, setSelectedSpecialty] = useState<string>('all');
  const [selectedGovernorate, setSelectedGovernorate] = useState<string>('all');
  const [selectedClassification, setSelectedClassification] = useState<string>('all');
  const [priceSort, setPriceSort] = useState<'none' | 'asc' | 'desc'>('none');
  const [ratingFilter, setRatingFilter] = useState<boolean>(false);

  // Booking Modal State
  const [selectedDoctorForBooking, setSelectedDoctorForBooking] = useState<Doctor | null>(null);
  const [isBookingOpen, setIsBookingOpen] = useState(false);

  // Quick problem recommendation chips
  const quickProblems = [
    { ar: 'آلام أسفل الظهر', en: 'Lower back pain', spec: 'orthopedic' },
    { ar: 'تأهيل الرباط الصليبي ACL', en: 'ACL rehabilitation', spec: 'sports' },
    { ar: 'خشونة الركبة', en: 'Knee osteoarthritis', spec: 'orthopedic' },
    { ar: 'الجلطات الدماغية', en: 'Stroke recovery', spec: 'neurological' },
    { ar: 'صحة الحوض وسلس البول', en: 'Pelvic health & incontinence', spec: 'pelvic' },
    { ar: 'شلل العصب السابع', en: "Bell's palsy", spec: 'neurological' },
    { ar: 'تأخر النمو الحركي للأطفال', en: 'Pediatric motor delay', spec: 'pediatric' },
    { ar: 'تأهيل ما بعد جراحة القلب', en: 'Post-heart surgery', spec: 'cardiopulmonary' },
  ];

  useEffect(() => {
    const specParam = searchParams.get('specialty');
    if (specParam) {
      setSelectedSpecialty(specParam);
    }
  }, [searchParams]);

  useEffect(() => {
    fetchDoctors();
  }, [selectedSpecialty, selectedGovernorate, selectedClassification]);

  const fetchDoctors = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedSpecialty !== 'all') params.append('specialty', selectedSpecialty);
      if (selectedGovernorate !== 'all') params.append('governorate', selectedGovernorate);
      if (selectedClassification !== 'all') params.append('classification', selectedClassification);

      const res = await fetch(`/api/doctors?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setDoctors(data.doctors);
      }
    } catch (err) {
      console.error('Failed to fetch doctors', err);
    } finally {
      setLoading(false);
    }
  };

  // Client-side filtering for search term, price sort, and rating
  const filteredDoctors = doctors
    .filter((doc) => {
      if (!searchTerm) return true;
      const term = searchTerm.toLowerCase();
      const matchName =
        doc.nameAr.toLowerCase().includes(term) ||
        doc.nameEn.toLowerCase().includes(term);
      const matchConditions =
        doc.supportedConditionsAr.some((c) => c.toLowerCase().includes(term)) ||
        doc.supportedConditionsEn.some((c) => c.toLowerCase().includes(term));
      const matchSpecialty =
        doc.primarySpecialty.toLowerCase().includes(term) ||
        (doc.additionalSpecialties &&
          doc.additionalSpecialties.some((s) => s.toLowerCase().includes(term)));
      return matchName || matchConditions || matchSpecialty;
    })
    .filter((doc) => {
      if (ratingFilter) {
        return doc.rating >= 4.8;
      }
      return true;
    })
    .sort((a, b) => {
      if (priceSort === 'asc') return a.pricing.inClinic - b.pricing.inClinic;
      if (priceSort === 'desc') return b.pricing.inClinic - a.pricing.inClinic;
      return 0;
    });

  const handleBook = (doctor: Doctor) => {
    setSelectedDoctorForBooking(doctor);
    setIsBookingOpen(true);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-10 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Header */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-raha-gold-600 dark:text-raha-gold-400">
            <Stethoscope className="w-4 h-4" />
            <span>{language === 'ar' ? 'شبكة أطباء Raha تك المعتمدين' : 'Certified Doctor Network'}</span>
          </div>

          <h1 className="text-2xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tight">
            {t('findPhysiotherapist')}
          </h1>

          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
            {language === 'ar'
              ? 'تصفح أخصائيي العلاج الطبيعي والتأهيل الحركي. تتيح لك المنصة حجز موعد كشف بالعيادة الفيزيائية أو استشارة أونلاين عن بعد، مع إمكانية المتابعة المستمرة لتمارينك أونلاين.'
              : 'Discover certified physiotherapists across all 9 specialties. Book in-clinic or online appointments with uninterrupted remote exercise follow-up.'}
          </p>
        </div>

        {/* Smart Recommendations Problem Chips */}
        <div className="p-4 rounded-3xl bg-amber-500/10 border border-amber-500/20 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
            <Sparkles className="w-4 h-4 text-raha-gold-600" />
            <span>{t('recommendedForYou')}:</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {quickProblems.map((prob, idx) => (
              <button
                key={idx}
                onClick={() => {
                  setSearchTerm(language === 'ar' ? prob.ar : prob.en);
                  setSelectedSpecialty(prob.spec);
                }}
                className="px-3 py-1.5 rounded-full text-xs font-medium bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-raha-gold-500 hover:text-slate-950 shadow-sm border border-amber-200/60 dark:border-slate-700 transition-all active:scale-95"
              >
                {language === 'ar' ? prob.ar : prob.en}
              </button>
            ))}
          </div>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-md space-y-4">
          {/* Main Search Input */}
          <div className="relative">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="w-full px-4 py-3.5 ps-11 text-xs sm:text-sm rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-raha-gold-500 outline-none transition-all shadow-inner"
            />
            <Search className="w-5 h-5 text-slate-400 absolute top-3.5 start-4" />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute top-3 end-4 text-xs font-bold text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                ✕
              </button>
            )}
          </div>

          {/* Filter Dropdowns Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {/* Specialty */}
            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                {t('primarySpecialtyLabel')}
              </label>
              <select
                value={selectedSpecialty}
                onChange={(e) => setSelectedSpecialty(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-raha-gold-500 outline-none"
              >
                <option value="all">{language === 'ar' ? 'جميع التخصصات التسعة' : 'All 9 Specialties'}</option>
                {SPECIALTIES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {language === 'ar' ? s.nameAr : s.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {/* Governorate */}
            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                {t('governorate')}
              </label>
              <select
                value={selectedGovernorate}
                onChange={(e) => setSelectedGovernorate(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-raha-gold-500 outline-none"
              >
                <option value="all">{t('filterByGov')}</option>
                {GOVERNORATES.map((g) => (
                  <option key={g.id} value={g.id}>
                    {language === 'ar' ? g.nameAr : g.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {/* Classification */}
            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                {t('doctorClassificationLabel')}
              </label>
              <select
                value={selectedClassification}
                onChange={(e) => setSelectedClassification(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-raha-gold-500 outline-none"
              >
                <option value="all">{t('filterByClassification')}</option>
                <option value="general">{t('classificationGeneral')}</option>
                <option value="specialized">{t('classificationSpecialized')}</option>
                <option value="general_specialized">{t('classificationGeneralSpecialized')}</option>
              </select>
            </div>

            {/* Price Sort */}
            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                {t('filterByPrice')}
              </label>
              <select
                value={priceSort}
                onChange={(e) => setPriceSort(e.target.value as any)}
                className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-raha-gold-500 outline-none"
              >
                <option value="none">{language === 'ar' ? 'الترتيب الافتراضي' : 'Default Order'}</option>
                <option value="asc">{t('priceLowToHigh')}</option>
                <option value="desc">{t('priceHighToLow')}</option>
              </select>
            </div>
          </div>

          {/* Quick Toggle for High Ratings */}
          <div className="pt-2 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setRatingFilter(!ratingFilter)}
                className={`px-3 py-1.5 rounded-xl border flex items-center gap-1.5 transition-colors ${
                  ratingFilter
                    ? 'border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 font-bold'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                }`}
              >
                <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                <span>{t('ratingFilter')}</span>
              </button>

              {(selectedSpecialty !== 'all' ||
                selectedGovernorate !== 'all' ||
                selectedClassification !== 'all' ||
                searchTerm ||
                ratingFilter) && (
                <button
                  onClick={() => {
                    setSelectedSpecialty('all');
                    setSelectedGovernorate('all');
                    setSelectedClassification('all');
                    setSearchTerm('');
                    setPriceSort('none');
                    setRatingFilter(false);
                  }}
                  className="text-xs text-raha-gold-600 dark:text-raha-gold-400 font-bold hover:underline ms-2"
                >
                  {language === 'ar' ? 'إعادة ضبط الفلاتر' : 'Reset Filters'}
                </button>
              )}
            </div>

            <div className="font-semibold text-slate-700 dark:text-slate-300">
              {filteredDoctors.length} {t('showingDoctorsCount')}
            </div>
          </div>
        </div>

        {/* Results Info Note: Explaining General vs Specialized presence */}
        {selectedSpecialty !== 'all' && (
          <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 flex items-center gap-2">
            <Info className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              {language === 'ar'
                ? 'وفقاً لنظام المنصة: تظهر نتائج البحث كلاً من الأطباء المتخصصين في هذا المجال بالإضافة لأطباء العلاج الطبيعي العام المؤهلين لاستقبال الحالة.'
                : 'Per platform rules: Search displays both doctors specialized in this discipline and General Physiotherapists qualified for this case.'}
            </span>
          </div>
        )}

        {/* Doctors Grid */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div
                key={n}
                className="h-80 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse p-6"
              ></div>
            ))}
          </div>
        ) : filteredDoctors.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredDoctors.map((doc) => (
              <DoctorCard key={doc.id} doctor={doc} />
            ))}
          </div>
        ) : (
          <div className="text-center py-16 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 space-y-3">
            <Stethoscope className="w-12 h-12 text-slate-300 mx-auto" />
            <h3 className="text-lg font-bold text-slate-800 dark:text-white">
              {language === 'ar' ? 'لا توجد نتائج مطابقة لبحثك' : 'No doctors match your search'}
            </h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {language === 'ar'
                ? 'جرب تقليل شروط الفلترة أو البحث بكلمات عامة مثل آلام الظهر أو الركبة.'
                : 'Try loosening filter parameters or searching by broader keywords.'}
            </p>
          </div>
        )}

        {/* Booking Modal */}
        <BookingModal
          doctor={selectedDoctorForBooking}
          isOpen={isBookingOpen}
          onClose={() => setIsBookingOpen(false)}
        />
      </div>
    </div>
  );
}

export default function DoctorsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen p-8 text-center">Loading...</div>}>
      <DoctorSearchContent />
    </Suspense>
  );
}
