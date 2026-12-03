import { NextRequest, NextResponse } from 'next/server';
import { requireServerRole } from '@/lib/supabase/auth-server';
import {
  deriveShotJpegUrl,
  extractFirstJpegFrame,
  validateMobileCameraUrl,
} from '@/lib/rehabilitation/mobile-camera';

const SNAPSHOT_TIMEOUT_MS = 2500;
const MAX_MJPEG_PROBE_BYTES = 512 * 1024;

async function fetchSingleJpeg(streamUrl: string): Promise<Buffer | null> {
  // 1. Prefer Android IP Webcam's fast single-frame `/shot.jpg` endpoint
  const shotUrl = deriveShotJpegUrl(streamUrl);
  if (shotUrl) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), SNAPSHOT_TIMEOUT_MS);
    try {
      const res = await fetch(shotUrl, { cache: 'no-store', signal: ctrl.signal });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
          return buf;
        }
      }
    } catch {
      // Fall through to MJPEG extraction
    } finally {
      clearTimeout(timer);
    }
  }

  // 2. Fallback: extract first complete JPEG frame from the MJPEG stream in memory
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SNAPSHOT_TIMEOUT_MS);
  try {
    const res = await fetch(streamUrl, { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok || !res.body) return null;

    const reader = res.body.getReader();
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    while (totalBytes < MAX_MJPEG_PROBE_BYTES) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      chunks.push(Buffer.from(value));
      totalBytes += value.byteLength;
      const combined = Buffer.concat(chunks);
      const frame = extractFirstJpegFrame(combined);
      if (frame) {
        await reader.cancel().catch(() => {});
        return frame;
      }
    }
    await reader.cancel().catch(() => {});
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
}

/**
 * GET /api/cv/mobile-camera/snapshot?url=<encodedStreamUrl>
 *
 * Fetches a single transient JPEG frame in memory from the local Mobile Camera
 * (IP Webcam) so the browser can stream it over the authenticated CV WebSocket
 * without CORS tainted-canvas errors. Never writes frames to disk.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireServerRole(['patient']);
    if (auth.errorResponse) return auth.errorResponse;

    const rawUrl = request.nextUrl.searchParams.get('url') ?? '';
    const validation = validateMobileCameraUrl(rawUrl);
    if (!validation.valid || !validation.normalizedUrl) {
      return NextResponse.json(
        { success: false, error: validation.error || 'Invalid mobile camera URL.' },
        { status: 400 }
      );
    }

    const jpeg = await fetchSingleJpeg(validation.normalizedUrl);
    if (!jpeg) {
      return NextResponse.json(
        { success: false, error: 'Failed to read a JPEG frame from the mobile camera.' },
        { status: 502 }
      );
    }

    return new NextResponse(new Uint8Array(jpeg), {
      status: 200,
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Mobile camera snapshot failed.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
