import { NextRequest, NextResponse } from 'next/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import { validateMobileCameraUrl } from '@/lib/rehabilitation/mobile-camera';
import {
  isPrivateLanHost,
  probeMobileCameraStream,
} from '@/lib/rehabilitation/mobile-camera-http';

/**
 * POST /api/cv/mobile-camera/test
 *
 * Tests reachability of a local-demo Mobile Camera (IP Webcam) stream URL before
 * starting a CV session. Uses lenient node:http MJPEG probing and returns exact
 * diagnostic errors rather than hiding failures behind generic messages.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireServerRole(['patient']);
    if (auth.errorResponse) return auth.errorResponse;

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const validation = validateMobileCameraUrl(String(body.url ?? ''));
    if (!validation.valid || !validation.normalizedUrl) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'INVALID_URL',
          error: validation.error || 'Invalid mobile camera URL.',
        },
        { status: 400 }
      );
    }

    const streamUrl = validation.normalizedUrl;
    const parsed = new URL(streamUrl);

    // Explicitly detect Vercel cloud trying to reach a private LAN IP
    if (process.env.VERCEL === '1' && isPrivateLanHost(parsed.hostname)) {
      return NextResponse.json(
        {
          success: false,
          streamUrl,
          errorCode: 'CLOUD_CANNOT_REACH_LAN',
          error: `This site is running on Vercel cloud, which cannot reach your local Wi-Fi camera (${parsed.host}). Open Raha-Tech locally at http://localhost:3000 with the local Python CV service running on 127.0.0.1:8001.`,
        },
        { status: 400 }
      );
    }

    const probe = await probeMobileCameraStream(streamUrl);
    if (!probe.ok) {
      const codeSuffix = probe.errorCode ? ` [${probe.errorCode}]` : '';
      const detailText = probe.detail ? ` (${probe.detail})` : '';
      return NextResponse.json(
        {
          success: false,
          streamUrl,
          errorCode: probe.errorCode || 'CAMERA_UNREACHABLE',
          detail: probe.detail || null,
          error: `Unable to connect to Mobile Camera at ${streamUrl}${codeSuffix}${detailText}. Confirm IP Webcam is started on your phone on the same Wi-Fi network.`,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      streamUrl,
      testedUrl: probe.testedUrl,
      contentType: probe.contentType || null,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Mobile camera connection test failed.';
    return NextResponse.json(
      { success: false, errorCode: 'INTERNAL_ERROR', error: message },
      { status: 500 }
    );
  }
}
