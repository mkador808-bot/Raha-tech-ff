/**
 * Server-only HMAC-SHA256 token signer & summary verifier compatible with
 * `raha_ai_engine/server/cv_api.py`.
 *
 * Zero runtime `@/` imports so Node `--test` can directly test cross-language compatibility.
 */

import crypto from 'node:crypto';

export const DEFAULT_LOCAL_CV_WS_URL = 'ws://127.0.0.1:8001/ws/cv/session';
export const DEFAULT_CV_TOKEN_TTL_SEC = 600; // 10 minutes
export const MIN_SIGNING_SECRET_LEN = 16;

export interface CvSessionTokenClaims {
  session_id: string;
  patient_id: string;
  booking_id: string;
  prescription_id: string;
  exercise_id: string;
  iat: number;
  exp: number;
  side?: 'left' | 'right';
  camera_view?: 'front' | 'side_left' | 'side_right' | 'side_either' | 'oblique_45' | 'back' | 'unknown';
  target_fps?: number;
  clinician_target_rom?: number | null;
}

function assertServerOnly(): void {
  if (typeof window !== 'undefined') {
    throw new Error('Security violation: cv-token signing is server-only and cannot run in the browser.');
  }
}

export function resolveCvSigningSecret(explicitSecret?: string | null): string {
  assertServerOnly();
  const secret = String(explicitSecret ?? process.env.CV_SESSION_SIGNING_SECRET ?? '').trim();
  if (secret.length < MIN_SIGNING_SECRET_LEN) {
    throw new Error(
      'CV_SESSION_SIGNING_SECRET is not configured on the server (must be at least 16 characters).'
    );
  }
  return secret;
}

export function resolveCvWebSocketUrl(explicitUrl?: string | null): string {
  const configured = String(
    explicitUrl ?? process.env.CV_WS_URL ?? process.env.NEXT_PUBLIC_CV_WS_URL ?? ''
  ).trim();
  if (!configured) {
    return DEFAULT_LOCAL_CV_WS_URL;
  }
  const normalized = configured.replace(/\/+$/, '');
  return normalized.endsWith('/ws/cv/session') ? normalized : `${normalized}/ws/cv/session`;
}

function base64UrlEncode(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function sortObjectKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeysDeep);
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortObjectKeysDeep((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Signs a short-lived HMAC-SHA256 token in the exact `<payload_b64>.<sig_b64>` format
 * verified by `raha_ai_engine/server/cv_api.py:verify_session_token`.
 */
export function signCvSessionToken(
  claims: CvSessionTokenClaims,
  explicitSecret?: string | null
): string {
  const secret = resolveCvSigningSecret(explicitSecret);
  const canonicalPayload = JSON.stringify(sortObjectKeysDeep(claims));
  const payloadB64 = base64UrlEncode(Buffer.from(canonicalPayload, 'utf-8'));
  const sig = crypto.createHmac('sha256', secret).update(payloadB64, 'ascii').digest();
  return `${payloadB64}.${base64UrlEncode(sig)}`;
}

/**
 * Verifies an HMAC-SHA256 signature computed over a canonical JSON summary payload
 * (matches `raha_ai_engine/server/cv_api.py:sign_session_summary`).
 */
export function verifyCvSummarySignature(
  summary: Record<string, unknown>,
  providedSignature: string,
  explicitSecret?: string | null
): boolean {
  if (!providedSignature || typeof providedSignature !== 'string') {
    return false;
  }
  let secret: string;
  try {
    secret = resolveCvSigningSecret(explicitSecret);
  } catch {
    return false;
  }
  const canonical = JSON.stringify(sortObjectKeysDeep(summary));
  const expected = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(canonical, 'utf-8').digest()
  );
  const a = Buffer.from(providedSignature.trim(), 'utf-8');
  const b = Buffer.from(expected, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
