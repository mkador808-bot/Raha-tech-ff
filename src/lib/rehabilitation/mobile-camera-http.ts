/**
 * Server-side Mobile Camera (IP Webcam) HTTP/MJPEG Probe & Snapshot Client.
 *
 * Uses `node:http` / `node:https` with `insecureHTTPParser: true` instead of strict
 * `undici` `fetch()` because Android IP Webcam and similar LAN MJPEG servers often
 * emit HTTP/1.0 or lenient headers and infinite `multipart/x-mixed-replace` bodies.
 *
 * Never writes frames or video to disk.
 */

import http from 'node:http';
import https from 'node:https';

const JPEG_SOI = Buffer.from([0xff, 0xd8]);
const JPEG_EOI = Buffer.from([0xff, 0xd9]);

function deriveShotJpegUrl(streamUrl: string): string | null {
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

function extractFirstJpegFrame(buffer: Buffer): Buffer | null {
  const start = buffer.indexOf(JPEG_SOI);
  if (start === -1) return null;
  const end = buffer.indexOf(JPEG_EOI, start + 2);
  if (end === -1) return null;
  return buffer.subarray(start, end + 2);
}

export interface MobileCameraProbeResult {
  ok: boolean;
  testedUrl: string;
  statusCode?: number;
  contentType?: string;
  errorCode?: string;
  detail?: string;
}

export interface MobileCameraJpegResult {
  ok: boolean;
  jpeg?: Buffer;
  sourceUrl?: string;
  errorCode?: string;
  detail?: string;
}

const DEFAULT_PROBE_TIMEOUT_MS = 6000;
const DEFAULT_SNAPSHOT_TIMEOUT_MS = 4000;
const MAX_MJPEG_BUFFER_BYTES = 1024 * 1024; // 1 MB cap for extracting a single JPEG frame

export function isPrivateLanHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;
  if (host.startsWith('127.') || host.startsWith('10.') || host.startsWith('192.168.')) {
    return true;
  }
  const m = /^172\.(\d{1,3})\./.exec(host);
  if (m) {
    const second = Number(m[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function getTransport(urlStr: string) {
  return urlStr.startsWith('https://') ? https : http;
}

function probeSingleUrl(targetUrl: string, timeoutMs: number): Promise<MobileCameraProbeResult> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: MobileCameraProbeResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const transport = getTransport(targetUrl);
    let req: http.ClientRequest;
    try {
      req = transport.get(
        targetUrl,
        {
          insecureHTTPParser: true,
          headers: {
            Accept: 'multipart/x-mixed-replace, image/jpeg, */*',
            Connection: 'close',
          },
        },
        (res) => {
          const statusCode = res.statusCode ?? 0;
          const contentType = String(res.headers['content-type'] ?? '');

          if (statusCode < 200 || statusCode >= 300) {
            req.destroy();
            finish({
              ok: false,
              testedUrl: targetUrl,
              statusCode,
              contentType,
              errorCode: `HTTP_${statusCode}`,
              detail: `Camera responded with HTTP ${statusCode} (${res.statusMessage || 'error'}).`,
            });
            return;
          }

          // Succeed as soon as the first non-empty chunk arrives (safe for infinite MJPEG streams)
          res.once('data', (chunk: Buffer) => {
            req.destroy();
            if (chunk && chunk.length > 0) {
              finish({ ok: true, testedUrl: targetUrl, statusCode, contentType });
            } else {
              finish({
                ok: false,
                testedUrl: targetUrl,
                statusCode,
                contentType,
                errorCode: 'EMPTY_STREAM',
                detail: 'Camera returned an empty response body.',
              });
            }
          });

          res.once('end', () => {
            finish({
              ok: false,
              testedUrl: targetUrl,
              statusCode,
              contentType,
              errorCode: 'EMPTY_STREAM',
              detail: 'Camera closed the connection before sending image data.',
            });
          });

          res.once('error', (err: NodeJS.ErrnoException) => {
            finish({
              ok: false,
              testedUrl: targetUrl,
              statusCode,
              contentType,
              errorCode: err.code || 'STREAM_READ_ERROR',
              detail: err.message,
            });
          });
        }
      );
    } catch (err: unknown) {
      const e = err as NodeJS.ErrnoException;
      finish({
        ok: false,
        testedUrl: targetUrl,
        errorCode: e?.code || 'REQUEST_INIT_ERROR',
        detail: e?.message || 'Failed to initiate HTTP request to camera.',
      });
      return;
    }

    req.once('error', (err: NodeJS.ErrnoException) => {
      finish({
        ok: false,
        testedUrl: targetUrl,
        errorCode: err.code || 'NETWORK_ERROR',
        detail: err.message,
      });
    });

    const timer = setTimeout(() => {
      req.destroy();
      finish({
        ok: false,
        testedUrl: targetUrl,
        errorCode: 'TIMEOUT',
        detail: `Timed out after ${timeoutMs}ms waiting for camera stream.`,
      });
    }, timeoutMs);
  });
}

function fetchJpegFromUrl(
  targetUrl: string,
  timeoutMs: number,
  isMjpegStream: boolean
): Promise<MobileCameraJpegResult> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: MobileCameraJpegResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const transport = getTransport(targetUrl);
    let req: http.ClientRequest;
    try {
      req = transport.get(
        targetUrl,
        {
          insecureHTTPParser: true,
          headers: {
            Accept: isMjpegStream ? 'multipart/x-mixed-replace, image/jpeg, */*' : 'image/jpeg, */*',
            Connection: 'close',
          },
        },
        (res) => {
          const statusCode = res.statusCode ?? 0;
          if (statusCode < 200 || statusCode >= 300) {
            req.destroy();
            finish({
              ok: false,
              sourceUrl: targetUrl,
              errorCode: `HTTP_${statusCode}`,
              detail: `Camera returned HTTP ${statusCode}.`,
            });
            return;
          }

          const chunks: Buffer[] = [];
          let totalBytes = 0;

          res.on('data', (chunk: Buffer) => {
            if (settled) return;
            chunks.push(chunk);
            totalBytes += chunk.length;

            if (isMjpegStream) {
              const combined = Buffer.concat(chunks);
              const frame = extractFirstJpegFrame(combined);
              if (frame) {
                req.destroy();
                finish({ ok: true, jpeg: frame, sourceUrl: targetUrl });
                return;
              }
            }

            if (totalBytes > MAX_MJPEG_BUFFER_BYTES) {
              req.destroy();
              finish({
                ok: false,
                sourceUrl: targetUrl,
                errorCode: 'FRAME_NOT_FOUND',
                detail: 'Exceeded 1 MB without finding a complete JPEG frame.',
              });
            }
          });

          res.once('end', () => {
            if (settled) return;
            const combined = Buffer.concat(chunks);
            const frame = extractFirstJpegFrame(combined);
            if (frame) {
              finish({ ok: true, jpeg: frame, sourceUrl: targetUrl });
            } else {
              finish({
                ok: false,
                sourceUrl: targetUrl,
                errorCode: 'INVALID_JPEG',
                detail: 'Response did not contain valid JPEG image bytes.',
              });
            }
          });

          res.once('error', (err: NodeJS.ErrnoException) => {
            finish({
              ok: false,
              sourceUrl: targetUrl,
              errorCode: err.code || 'STREAM_READ_ERROR',
              detail: err.message,
            });
          });
        }
      );
    } catch (err: unknown) {
      const e = err as NodeJS.ErrnoException;
      finish({
        ok: false,
        sourceUrl: targetUrl,
        errorCode: e?.code || 'REQUEST_INIT_ERROR',
        detail: e?.message || 'Failed to initiate snapshot request.',
      });
      return;
    }

    req.once('error', (err: NodeJS.ErrnoException) => {
      finish({
        ok: false,
        sourceUrl: targetUrl,
        errorCode: err.code || 'NETWORK_ERROR',
        detail: err.message,
      });
    });

    const timer = setTimeout(() => {
      req.destroy();
      finish({
        ok: false,
        sourceUrl: targetUrl,
        errorCode: 'TIMEOUT',
        detail: `Timed out after ${timeoutMs}ms waiting for JPEG frame.`,
      });
    }, timeoutMs);
  });
}

/**
 * Probes a Mobile Camera MJPEG stream URL (and `/shot.jpg` fallback) using lenient
 * HTTP parsing so Android IP Webcam streams succeed reliably.
 */
export async function probeMobileCameraStream(
  streamUrl: string,
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS
): Promise<MobileCameraProbeResult> {
  const primary = await probeSingleUrl(streamUrl, timeoutMs);
  if (primary.ok) return primary;

  const shotUrl = deriveShotJpegUrl(streamUrl);
  if (shotUrl) {
    const fallback = await probeSingleUrl(shotUrl, Math.min(timeoutMs, 3500));
    if (fallback.ok) return fallback;
  }

  return primary;
}

/**
 * Fetches a single JPEG frame in memory from `/shot.jpg` (preferred) or extracts the
 * first complete JPEG frame directly from the MJPEG `/video` stream.
 */
export async function fetchMobileCameraJpeg(
  streamUrl: string,
  timeoutMs = DEFAULT_SNAPSHOT_TIMEOUT_MS
): Promise<MobileCameraJpegResult> {
  const shotUrl = deriveShotJpegUrl(streamUrl);
  if (shotUrl) {
    const shotRes = await fetchJpegFromUrl(shotUrl, Math.min(timeoutMs, 2500), false);
    if (shotRes.ok && shotRes.jpeg) return shotRes;
  }
  return fetchJpegFromUrl(streamUrl, timeoutMs, true);
}
