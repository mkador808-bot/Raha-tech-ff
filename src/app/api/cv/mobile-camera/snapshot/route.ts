import { NextRequest, NextResponse } from 'next/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import { validateMobileCameraUrl } from '@/lib/rehabilitation/mobile-camera';
import {
  fetchMobileCameraJpeg,
  isPrivateLanHost,
} from '@/lib/rehabilitation/mobile-camera-http';

/**
 * GET /api/cv/mobile-camera/snapshot?url=<encodedStreamUrl>
 *
 * Fetches a single transient JPEG frame in memory from the local Mobile Camera
 * (IP Webcam) using lenient node:http parsing (supports `/shot.jpg` and MJPEG
 * `/video` frame extraction). Never writes frames to disk.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireServerRole(['patient']);
    if (auth.errorResponse) return auth.errorResponse;

    const rawUrl = request.nextUrl.searchParams.get('url') ?? '';
    const validation = validateMobileCameraUrl(rawUrl);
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
    if (process.env.VERCEL === '1' && isPrivateLanHost(parsed.hostname)) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'CLOUD_CANNOT_REACH_LAN',
          error: `Vercel cloud cannot reach local Wi-Fi camera ${parsed.host}. Run Raha-Tech locally at http://localhost:3000.`,
        },
        { status: 400 }
      );
    }

    const result = await fetchMobileCameraJpeg(streamUrl);
    if (!result.ok || !result.jpeg) {
      return NextResponse.json(
        {
          success: false,
          errorCode: result.errorCode || 'SNAPSHOT_FAILED',
          error: result.detail || 'Failed to read a JPEG frame from the mobile camera.',
        },
        { status: 502 }
      );
    }

    return new NextResponse(new Uint8Array(result.jpeg), {
      status: 200,
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Mobile camera snapshot failed.';
    return NextResponse.json(
      { success: false, errorCode: 'INTERNAL_ERROR', error: message },
      { status: 500 }
    );
  }
}
