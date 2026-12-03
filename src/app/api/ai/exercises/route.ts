import { NextResponse } from 'next/server';
import { invokePythonAI } from '@/lib/ai/python-bridge';

export async function GET() {
  try {
    const res = await invokePythonAI('list_exercises');
    if (!res.ok || !res.data) {
      return NextResponse.json(
        { success: false, error: res.error || 'Failed to list exercises from AI Engine.' },
        { status: 500 }
      );
    }
    return NextResponse.json({ success: true, ...res.data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load exercise library';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
