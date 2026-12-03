/**
 * Local Demo Mobile Camera (IP Webcam) Configuration & URL Helpers.
 *
 * Single source of truth for the local demo IP Webcam default address and
 * user-entered IP normalization/validation.
 * NOTE: Entered mobile camera IPs are NEVER persisted to localStorage,
 * sessionStorage, or cookies — users confirm/enter the IP on each new session.
 */

export const DEFAULT_MOBILE_CAMERA_HOST = '10.171.240.122:8080';
export const DEFAULT_MOBILE_CAMERA_BASE_URL = `http://${DEFAULT_MOBILE_CAMERA_HOST}`;
export const DEFAULT_MOBILE_CAMERA_STREAM_URL = `${DEFAULT_MOBILE_CAMERA_BASE_URL}/video`;

const JPEG_SOI = Buffer.from([0xff, 0xd8]);
const JPEG_EOI = Buffer.from([0xff, 0xd9]);

const IPV4_REGEX = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const EXPLICIT_SCHEME_REGEX = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

function isValidIpv4(host: string): boolean {
  const match = IPV4_REGEX.exec(host);
  if (!match) return false;
  return match.slice(1).every((octet) => {
    const num = Number(octet);
    return Number.isInteger(num) && num >= 0 && num <= 255;
  });
}

function isValidCameraHostname(hostname: string): boolean {
  if (!hostname) return false;
  if (hostname === 'localhost') return true;
  // Reject malformed all-numeric/dotted strings like 999.1.1.1
  if (/^[\d.]+$/.test(hostname)) {
    return isValidIpv4(hostname);
  }
  // Allow LAN hostnames / domains containing at least one dot (e.g., phone.local)
  if (hostname.includes('.') && !hostname.startsWith('.') && !hostname.endsWith('.')) {
    return /^[a-zA-Z0-9.-]+$/.test(hostname);
  }
  return false;
}

/**
 * Resolves the default Mobile Camera MJPEG stream URL (used for placeholder/reference).
 * Uses `NEXT_PUBLIC_DEFAULT_MOBILE_CAMERA_URL` if configured; otherwise falls back
 * to the local demo default (`http://10.171.240.122:8080/video`).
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
 * Normalizes a user-supplied IP, host:port, or full URL into a valid stream URL.
 * Examples:
 * - `10.171.240.122:8080` -> `http://10.171.240.122:8080/video`
 * - `10.171.240.122:8080/video` -> `http://10.171.240.122:8080/video`
 * - `http://10.171.240.122:8080` -> `http://10.171.240.122:8080/video`
 * - `http://10.171.240.122:8080/mjpeg` -> `http://10.171.240.122:8080/mjpeg`
 */
export function normalizeMobileCameraStreamUrl(input: string): string {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';

  const withScheme = EXPLICIT_SCHEME_REGEX.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.pathname === '' || parsed.pathname === '/') {
      parsed.pathname = '/video';
    }
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

/**
 * Validates user-supplied Mobile Camera IP/URL input (with or without `http://`
 * and with or without `/video`). Never silently falls back to a default IP.
 */
export function validateMobileCameraUrl(input: string): {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
} {
  const trimmed = String(input || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      error: `Please enter the IP address shown in your IP Webcam app (e.g., ${DEFAULT_MOBILE_CAMERA_HOST}).`,
    };
  }

  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      error: `Camera address cannot contain spaces (e.g., ${DEFAULT_MOBILE_CAMERA_HOST}).`,
    };
  }

  // Detect explicit non-http(s) schemes like file:, javascript:, ftp:, while
  // allowing bare host:port like 10.171.240.122:8080 (starts with digit, not letter).
  const hasExplicitScheme = EXPLICIT_SCHEME_REGEX.test(trimmed);
  const candidate = hasExplicitScheme ? trimmed : `http://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      valid: false,
      error: `Invalid camera IP or URL. Enter an address like ${DEFAULT_MOBILE_CAMERA_HOST} or ${DEFAULT_MOBILE_CAMERA_STREAM_URL}.`,
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'Only http:// and https:// camera stream URLs are supported.',
    };
  }

  if (!isValidCameraHostname(parsed.hostname)) {
    return {
      valid: false,
      error: `Invalid IP address or host "${parsed.hostname}". Example: ${DEFAULT_MOBILE_CAMERA_HOST}`,
    };
  }

  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return {
        valid: false,
        error: `Invalid port "${parsed.port}". Port must be between 1 and 65535.`,
      };
    }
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

/**
 * Pure, ephemeral state controller for the "Connect Your Phone Camera" IP prompt modal.
 *
 * Guarantees:
 * - Never reads from or writes to localStorage, sessionStorage, or cookies.
 * - Opening a new session always clears any prior input/error and asks for the IP fresh.
 * - Validates and normalizes the IP before calling the camera test endpoint.
 * - On failure, surfaces the exact error and keeps the modal open for retry.
 */

export interface MobileCameraPromptState {
  isOpen: boolean;
  ipInput: string;
  isTesting: boolean;
  error: string | null;
  /** Temporary verified stream URL held only in component memory for the active session. */
  activeSessionStreamUrl: string | null;
}

export interface MobileCameraTestResult {
  ok: boolean;
  streamUrl?: string;
  error?: string;
}

export function createInitialMobileCameraPromptState(): MobileCameraPromptState {
  return {
    isOpen: false,
    ipInput: '',
    isTesting: false,
    error: null,
    activeSessionStreamUrl: null,
  };
}

/**
 * Opens the IP prompt fresh for a new Mobile Camera session.
 * Always clears any previous IP input and activeSessionStreamUrl so old IPs are never silently reused.
 */
export function openMobileCameraPrompt(): MobileCameraPromptState {
  return {
    isOpen: true,
    ipInput: '',
    isTesting: false,
    error: null,
    activeSessionStreamUrl: null,
  };
}

/**
 * Closes the IP prompt cleanly when the user clicks Cancel.
 */
export function cancelMobileCameraPrompt(
  prev: MobileCameraPromptState
): MobileCameraPromptState {
  return {
    ...prev,
    isOpen: false,
    ipInput: '',
    isTesting: false,
    error: null,
  };
}

/**
 * Ends the current mobile camera session and clears temporary in-memory stream URL
 * so the next session will ask for the IP again.
 */
export function clearActiveMobileCameraSession(
  prev: MobileCameraPromptState
): MobileCameraPromptState {
  return {
    ...prev,
    isTesting: false,
    activeSessionStreamUrl: null,
  };
}

/**
 * Validates, normalizes, and tests a user-entered mobile camera IP/URL.
 * Does NOT start a CV session or close the modal if validation or connection fails.
 */
export async function submitMobileCameraPrompt(
  state: MobileCameraPromptState,
  testConnection: (normalizedUrl: string) => Promise<MobileCameraTestResult>
): Promise<{
  nextState: MobileCameraPromptState;
  connectedStreamUrl: string | null;
}> {
  const validation = validateMobileCameraUrl(state.ipInput);
  if (!validation.valid || !validation.normalizedUrl) {
    return {
      nextState: {
        ...state,
        isOpen: true,
        isTesting: false,
        error: validation.error || 'Invalid mobile camera IP address.',
        activeSessionStreamUrl: null,
      },
      connectedStreamUrl: null,
    };
  }

  const normalizedUrl = validation.normalizedUrl;

  try {
    const result = await testConnection(normalizedUrl);
    if (!result.ok || !result.streamUrl) {
      return {
        nextState: {
          ...state,
          isOpen: true,
          isTesting: false,
          error:
            result.error ||
            `Unable to connect to Mobile Camera at ${normalizedUrl}.`,
          activeSessionStreamUrl: null,
        },
        connectedStreamUrl: null,
      };
    }

    return {
      nextState: {
        isOpen: false,
        ipInput: '',
        isTesting: false,
        error: null,
        activeSessionStreamUrl: result.streamUrl,
      },
      connectedStreamUrl: result.streamUrl,
    };
  } catch (err: unknown) {
    const msg =
      err instanceof Error && err.message
        ? err.message
        : `Failed to connect to Mobile Camera at ${normalizedUrl}.`;
    return {
      nextState: {
        ...state,
        isOpen: true,
        isTesting: false,
        error: msg,
        activeSessionStreamUrl: null,
      },
      connectedStreamUrl: null,
    };
  }
}
