import { NextRequest, NextResponse } from 'next/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import { invokePythonAI } from '@/lib/ai/python-bridge';

export async function POST(request: NextRequest) {
  try {
    const auth = await requireServerRole(['patient', 'doctor']);
    if (auth.errorResponse) return auth.errorResponse;

    const body = await request.json();
    const res = await invokePythonAI('pain_guard', {
      pain_level: Math.min(10, Math.max(0, Number(body?.painLevel ?? 0))),
      baseline_pain_level:
        body?.baselinePainLevel !== undefined ? Number(body.baselinePainLevel) : null,
      pain_location: body?.painLocation || null,
      symptoms_text: String(body?.symptomsText ?? ''),
      difficulty_level: body?.difficultyLevel || null,
      rom_drop_percent:
        body?.romDropPercent !== undefined ? Number(body.romDropPercent) : null,
      compensation_detected: Boolean(body?.compensationDetected),
    });

    if (!res.ok || !res.data) {
      return NextResponse.json(
        { success: false, error: res.error || 'Smart Pain Guard evaluation failed.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, assessment: res.data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Smart Pain Guard error';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
