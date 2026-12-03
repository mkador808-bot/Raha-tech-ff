import { NextRequest, NextResponse } from 'next/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import {
  deriveShotJpegUrl,
  validateMobileCameraUrl,
} from '@/lib/rehabilitation/mobile-camera';

const PROBE_TIMEOUT_MS = 3500;

async function probeEndpoint(targetUrl: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return false;
    // Read just the first chunk to confirm the stream is actively serving data, then abort.
    const reader = res.body?.getReader();
    if (reader) {
      await reader.read();
      await reader.cancel().catch(() => {});
    }
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

/**
 * POST /api/cv/mobile-camera/test
 *
 * Tests reachability of a local-demo Mobile Camera (IP Webcam) stream URL before
 * starting a CV session. Requires an authenticated patient session.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireServerRole(['patient']);
    if (auth.errorResponse) return auth.errorResponse;

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const validation = validateMobileCameraUrl(String(body.url ?? ''));
    if (!validation.valid || !validation.normalizedUrl) {
      return NextResponse.json(
        { success: false, error: validation.error || 'Invalid mobile camera URL.' },
        { status: 400 }
      );
    }

    const streamUrl = validation.normalizedUrl;
    const shotUrl = deriveShotJpegUrl(streamUrl);

    const reachable =
      (shotUrl ? await probeEndpoint(shotUrl) : false) || (await probeEndpoint(streamUrl));

    if (!reachable) {
      return NextResponse.json(
        {
          success: false,
          streamUrl,
          error: `Unable to connect to Mobile Camera at ${streamUrl}. Confirm IP Webcam is started on your phone, both devices are on the same Wi-Fi network, and the IP address has not changed.`,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      streamUrl,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Mobile camera connection test failed.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
