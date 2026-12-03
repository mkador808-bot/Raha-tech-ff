import { NextRequest, NextResponse } from 'next/server';
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
} from '@/lib/supabase/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import { createManagedUserAsAdmin } from '@/lib/supabase/admin-users';

/**
 * Admin-only User Management API:
 * - GET: lists & searches real patient and doctor accounts (RLS-enforced as admin).
 * - POST: creates a patient or doctor via Supabase Auth Admin API + linked
 *   `public.profiles` and `public.patients`/`public.doctors` rows with rollback safety.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireServerRole(['admin']);
    if (auth.errorResponse) return auth.errorResponse;

    const { searchParams } = new URL(request.url);
    const roleFilter = (searchParams.get('role') ?? 'all').toLowerCase();
    const search = (searchParams.get('search') ?? '').trim().toLowerCase();

    const supabase = await createSupabaseServerClient();

    const [patientsRes, doctorsRes, bookingsCountRes, pendingVerifsRes] = await Promise.all([
      roleFilter === 'doctor'
        ? Promise.resolve({ data: [], error: null })
        : supabase
            .from('patients')
            .select('id, name, email, phone, age, gender, governorate, medical_conditions, created_at')
            .order('created_at', { ascending: false }),
      roleFilter === 'patient'
        ? Promise.resolve({ data: [], error: null })
        : supabase
            .from('doctors')
            .select(
              'id, name_ar, name_en, email, phone, age, gender, governorate, classification, primary_specialty, online_available, is_verified_admin, rating, reviews_count, years_of_experience, created_at'
            )
            .order('created_at', { ascending: false }),
      supabase.from('bookings').select('*', { count: 'exact', head: true }),
      supabase
        .from('doctor_verification_documents')
        .select('*', { count: 'exact', head: true })
        .eq('review_status', 'preliminary_pending_admin_review'),
    ]);

    if (patientsRes.error) {
      return NextResponse.json(
        { success: false, error: patientsRes.error.message },
        { status: 400 }
      );
    }
    if (doctorsRes.error) {
      return NextResponse.json(
        { success: false, error: doctorsRes.error.message },
        { status: 400 }
      );
    }

    let patients = patientsRes.data ?? [];
    let doctors = doctorsRes.data ?? [];

    if (search) {
      patients = patients.filter(
        (p) =>
          String(p.name ?? '').toLowerCase().includes(search) ||
          String(p.email ?? '').toLowerCase().includes(search) ||
          String(p.phone ?? '').toLowerCase().includes(search) ||
          String(p.governorate ?? '').toLowerCase().includes(search)
      );
      doctors = doctors.filter(
        (d) =>
          String(d.name_ar ?? '').toLowerCase().includes(search) ||
          String(d.name_en ?? '').toLowerCase().includes(search) ||
          String(d.email ?? '').toLowerCase().includes(search) ||
          String(d.phone ?? '').toLowerCase().includes(search) ||
          String(d.governorate ?? '').toLowerCase().includes(search) ||
          String(d.primary_specialty ?? '').toLowerCase().includes(search)
      );
    }

    const verifiedDoctors = doctors.filter((d) => Boolean(d.is_verified_admin)).length;

    return NextResponse.json({
      success: true,
      counts: {
        patients: patients.length,
        doctors: doctors.length,
      },
      stats: {
        totalPatients: patients.length,
        totalDoctors: doctors.length,
        verifiedDoctors,
        unverifiedDoctors: doctors.length - verifiedDoctors,
        pendingVerifications: pendingVerifsRes.count ?? 0,
        totalBookings: bookingsCountRes.count ?? 0,
      },
      patients,
      doctors,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load users';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireServerRole(['admin']);
    if (auth.errorResponse) return auth.errorResponse;

    const body = (await request.json()) as Record<string, unknown>;
    const doctorId = String(body?.doctorId ?? '').trim();
    const isVerifiedAdmin = Boolean(body?.isVerifiedAdmin);

    if (!doctorId) {
      return NextResponse.json(
        { success: false, error: 'doctorId is required.' },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from('doctors')
      .update({ is_verified_admin: isVerifiedAdmin })
      .eq('id', doctorId)
      .select('id, is_verified_admin')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Doctor not found.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ success: true, doctor: data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update doctor status';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireServerRole(['admin']);
    if (auth.errorResponse) return auth.errorResponse;

    if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Server-side SUPABASE_SERVICE_ROLE_KEY is not configured in .env.local. It is required for Admin Auth user creation.',
        },
        { status: 503 }
      );
    }

    const body = (await request.json()) as Record<string, unknown>;
    const origin = new URL(request.url).origin;
    const adminClient = createSupabaseAdminClient();

    const result = await createManagedUserAsAdmin(adminClient, {
      ...body,
      redirectTo: `${origin}/api/auth/callback`,
    });

    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(
      { success: true, user: result.user },
      { status: result.status }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to create user';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
