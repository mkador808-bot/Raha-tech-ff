import { NextRequest, NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { mapDoctorRow } from '@/lib/supabase/repositories';
import type { SpecialtyId } from '@/lib/types';

export async function GET(request: NextRequest) {
  try {
    if (!isSupabaseConfigured()) {
      return NextResponse.json(
        { success: false, error: 'Supabase is not configured.' },
        { status: 503 }
      );
    }

    const { searchParams } = new URL(request.url);
    const specialty = searchParams.get('specialty');
    const governorate = searchParams.get('governorate');
    const classification = searchParams.get('classification');
    const search = searchParams.get('search')?.toLowerCase().trim() || '';

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from('doctors')
      .select('*')
      .order('rating', { ascending: false });

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }

    let doctors = (data ?? []).map((row) => mapDoctorRow(row as Record<string, unknown>));

    if (specialty) {
      doctors = doctors.filter((doc) => {
        const isSpecializedInIt =
          doc.primarySpecialty === specialty ||
          Boolean(doc.additionalSpecialties?.includes(specialty as SpecialtyId));
        const isGeneral =
          doc.classification === 'general' || doc.classification === 'general_specialized';
        return isSpecializedInIt || isGeneral;
      });
    }

    if (governorate && governorate !== 'all') {
      doctors = doctors.filter(
        (doc) => doc.governorate.toLowerCase() === governorate.toLowerCase()
      );
    }

    if (classification && classification !== 'all') {
      doctors = doctors.filter((doc) => doc.classification === classification);
    }

    if (search) {
      doctors = doctors.filter((doc) => {
        const matchName =
          doc.nameAr.toLowerCase().includes(search) ||
          doc.nameEn.toLowerCase().includes(search);
        const matchConditions =
          doc.supportedConditionsAr.some((c) => c.toLowerCase().includes(search)) ||
          doc.supportedConditionsEn.some((c) => c.toLowerCase().includes(search));
        const matchAbout =
          doc.aboutAr.toLowerCase().includes(search) ||
          doc.aboutEn.toLowerCase().includes(search);
        return matchName || matchConditions || matchAbout;
      });
    }

    return NextResponse.json({ success: true, count: doctors.length, doctors });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load doctors';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
