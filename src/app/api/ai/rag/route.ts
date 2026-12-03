import { NextRequest, NextResponse } from 'next/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import { invokePythonAI } from '@/lib/ai/python-bridge';

export async function POST(request: NextRequest) {
  try {
    const auth = await requireServerRole(['patient', 'doctor', 'admin']);
    if (auth.errorResponse) return auth.errorResponse;

    const body = await request.json();
    const question = String(body?.question ?? '').trim();
    if (!question) {
      return NextResponse.json(
        { success: false, error: 'Question is required.' },
        { status: 400 }
      );
    }

    const res = await invokePythonAI('rag_query', {
      question,
      top_k: Math.min(5, Math.max(1, Number(body?.topK ?? 3))),
    });

    if (!res.ok || !res.data) {
      return NextResponse.json(
        { success: false, error: res.error || 'RAG query failed.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, result: res.data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'RAG service error';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
