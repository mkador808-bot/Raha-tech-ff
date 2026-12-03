import { NextRequest, NextResponse } from 'next/server';
import { SPECIALTIES } from '@/data/specialties';
import {
  BOTPRESS_CORS_HEADERS,
  BOTPRESS_NON_DIAGNOSTIC_DISCLAIMER_AR,
  BOTPRESS_NON_DIAGNOSTIC_DISCLAIMER_EN,
  BOTPRESS_READ_ONLY_NOTICE_AR,
  BOTPRESS_READ_ONLY_NOTICE_EN,
} from '@/lib/botpress/doctor-discovery';

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: BOTPRESS_CORS_HEADERS });
}

/**
 * Strictly READ-ONLY GET endpoint returning the 9 physiotherapy specialties,
 * common conditions (AR/EN), and guidance on how patients check booking status.
 */
export async function GET(request: NextRequest) {
  const forwardedHost = request.headers.get('x-forwarded-host');
  const forwardedProto = request.headers.get('x-forwarded-proto') || 'https';
  const origin = forwardedHost
    ? `${forwardedProto}://${forwardedHost}`
    : process.env.NEXT_PUBLIC_SITE_URL?.trim() || new URL(request.url).origin;
  const cleanOrigin = origin.replace(/\/+$/, '');

  return NextResponse.json(
    {
      success: true,
      count: SPECIALTIES.length,
      specialties: SPECIALTIES.map((s) => ({
        id: s.id,
        nameAr: s.nameAr,
        nameEn: s.nameEn,
        shortDescAr: s.shortDescAr,
        shortDescEn: s.shortDescEn,
        commonConditionsAr: s.commonConditionsAr,
        commonConditionsEn: s.commonConditionsEn,
        directoryUrl: `${cleanOrigin}/doctors?specialty=${encodeURIComponent(s.id)}`,
      })),
      howToCheckBookingStatus: {
        en: `Sign in to your patient account and open ${cleanOrigin}/patient/dashboard to view your booking status (Pending, Approved, Rejected, or Completed).`,
        ar: `قم بتسجيل الدخول بحساب المريض وافتح ${cleanOrigin}/patient/dashboard لمتابعة حالة الحجز (قيد الانتظار، مقبول، مرفوض، أو مكتمل).`,
      },
      disclaimer: {
        en: BOTPRESS_NON_DIAGNOSTIC_DISCLAIMER_EN,
        ar: BOTPRESS_NON_DIAGNOSTIC_DISCLAIMER_AR,
      },
      readOnlyNotice: {
        en: BOTPRESS_READ_ONLY_NOTICE_EN,
        ar: BOTPRESS_READ_ONLY_NOTICE_AR,
      },
    },
    { headers: BOTPRESS_CORS_HEADERS }
  );
}
