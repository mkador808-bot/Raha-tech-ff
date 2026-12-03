/**
 * Local Demo Mobile Camera (IP Webcam) Configuration & URL Helpers.
 *
 * Single source of truth for the local demo IP Webcam default URL.
 * Configurable via `NEXT_PUBLIC_DEFAULT_MOBILE_CAMERA_URL`.
 * NOTE: This is a local demo default, not a permanent IP across different Wi-Fi networks.
 */

export const DEFAULT_MOBILE_CAMERA_BASE_URL = 'http://192.168.137.168:8080';
export const DEFAULT_MOBILE_CAMERA_STREAM_URL = `${DEFAULT_MOBILE_CAMERA_BASE_URL}/video`;

const JPEG_SOI = Buffer.from([0xff, 0xd8]);
const JPEG_EOI = Buffer.from([0xff, 0xd9]);

/**
 * Resolves the default Mobile Camera MJPEG stream URL.
 * Uses `NEXT_PUBLIC_DEFAULT_MOBILE_CAMERA_URL` if configured; otherwise falls back
 * to the local demo default (`http://192.168.137.168:8080/video`).
 */
export function resolveDefaultMobileCameraUrl(envOverride?: string | null): string {
  const raw = String(
    envOverride !== undefined
      ? envOverride ?? ''
      : process.env.NEXT_PUBLIC_DEFAULT_MOBILE_CAMERA_URL ?? ''
  ).trim();

  if (!raw) {
    return DEFAULT_MOBILE_CAMERA_STREAM_URL;
  }

  return normalizeMobileCameraStreamUrl(raw);
}

/**
 * Normalizes a user-supplied base or stream URL (e.g., `http://192.168.137.168:8080`
 * becomes `http://192.168.137.168:8080/video`, while an explicit path like `/video`
 * or `/mjpeg` is preserved).
 */
export function normalizeMobileCameraStreamUrl(input: string): string {
  const trimmed = String(input || '').trim();
  if (!trimmed) return DEFAULT_MOBILE_CAMERA_STREAM_URL;

  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname === '' || parsed.pathname === '/') {
      parsed.pathname = '/video';
    }
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

/**
 * Validates that a Mobile Camera URL uses `http:` or `https:` and has a valid host.
 */
export function validateMobileCameraUrl(input: string): {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
} {
  const trimmed = String(input || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Mobile camera URL cannot be empty.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: 'Invalid URL format. Expected an http:// or https:// address (e.g., http://<phone-ip>:8080/video).',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'Only http:// and https:// camera stream URLs are supported.',
    };
  }

  if (!parsed.hostname) {
    return { valid: false, error: 'Camera URL must include a valid host or IP address.' };
  }

  return {
    valid: true,
    normalizedUrl: normalizeMobileCameraStreamUrl(parsed.toString()),
  };
}

/**
 * Derives the standard Android IP Webcam single-frame JPEG endpoint (`/shot.jpg`)
 * from a `/video` MJPEG stream URL.
 */
export function deriveShotJpegUrl(streamUrl: string): string | null {
  try {
    const parsed = new URL(streamUrl);
    if (parsed.pathname === '/video' || parsed.pathname === '/' || parsed.pathname === '') {
      parsed.pathname = '/shot.jpg';
      parsed.search = '';
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Extracts the first complete JPEG image (`FFD8 ... FFD9`) from an MJPEG byte buffer.
 */
export function extractFirstJpegFrame(buffer: Buffer): Buffer | null {
  const start = buffer.indexOf(JPEG_SOI);
  if (start === -1) return null;
  const end = buffer.indexOf(JPEG_EOI, start + 2);
  if (end === -1) return null;
  return buffer.subarray(start, end + 2);
}
