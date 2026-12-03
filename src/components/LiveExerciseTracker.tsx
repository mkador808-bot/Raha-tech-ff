'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import type { ExercisePrescription } from '@/lib/types';
import {
  normalizeMobileCameraStreamUrl,
  resolveDefaultMobileCameraUrl,
} from '@/lib/rehabilitation/mobile-camera';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Laptop,
  Loader2,
  Pencil,
  Play,
  ShieldCheck,
  Smartphone,
  Square,
  StopCircle,
  WifiOff,
} from 'lucide-react';

interface CvWarning {
  code?: string;
  message?: string;
  severity?: string;
}

interface SessionFrameUpdate {
  session_id: string;
  exercise_id: string;
  frame_index: number;
  timestamp_sec: number;
  pose_detected: boolean;
  is_frame_valid: boolean;
  camera_view: string;
  camera_view_supported: boolean;
  phase: string;
  primary_joint_angle?: {
    joint_name?: string;
    angle_deg?: number;
    confidence?: number;
  } | null;
  valid_repetitions: number;
  invalid_repetitions: number;
  interrupted_attempts: number;
  hold_duration_sec?: number | null;
  rep_completed_this_frame: boolean;
  warnings: CvWarning[];
}

interface ExerciseSessionSummary {
  session_id: string;
  patient_id?: string | null;
  exercise_id: string;
  exercise_name: string;
  duration_sec: number;
  frames_processed: number;
  valid_frames: number;
  camera_view: string;
  evaluation_reliable: boolean;
  rom_summary?: {
    average_rom?: number | null;
    max_rom?: number | null;
    min_rom?: number | null;
  };
  repetition_summary?: {
    total_repetitions?: number;
    valid_repetitions?: number;
    invalid_repetitions?: number;
  };
  movement_quality?: {
    movement_consistency?: string;
    tracking_quality?: string;
    feedback_messages?: string[];
  };
  warnings?: CvWarning[];
  review_status?: string;
  disclaimer?: string;
}

type TrackerStatus =
  | 'idle'
  | 'testing_mobile_camera'
  | 'initializing'
  | 'requesting_camera'
  | 'connecting'
  | 'tracking'
  | 'finalizing'
  | 'saving'
  | 'saved'
  | 'error';

type CameraSource = 'laptop' | 'mobile';

export interface LiveExerciseTrackerProps {
  exercise: ExercisePrescription;
  bookingId: string;
  onSessionSaved?: (payload: { session: unknown; romPoint: unknown }) => void;
  onClose?: () => void;
}

const TARGET_FPS = 6;
const FRAME_INTERVAL_MS = Math.round(1000 / TARGET_FPS); // ~167 ms
const MAX_WS_BUFFERED_BYTES = 256 * 1024;

export default function LiveExerciseTracker({
  exercise,
  bookingId,
  onSessionSaved,
  onClose,
}: LiveExerciseTrackerProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<number | null>(null);
  const activeExerciseIdRef = useRef<string>(exercise.canonicalExerciseId || '');
  const finalizingRef = useRef<boolean>(false);
  const mobileFetchInFlightRef = useRef<boolean>(false);
  const activeMobileUrlRef = useRef<string>('');

  const [cameraSource, setCameraSource] = useState<CameraSource>('laptop');
  const [mobileCameraUrl, setMobileCameraUrl] = useState<string>(() =>
    resolveDefaultMobileCameraUrl()
  );
  const [editingMobileUrl, setEditingMobileUrl] = useState<boolean>(false);
  const [verifiedMobileStreamUrl, setVerifiedMobileStreamUrl] = useState<string | null>(null);

  const [side, setSide] = useState<'right' | 'left'>('right');
  const [status, setStatus] = useState<TrackerStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [latestUpdate, setLatestUpdate] = useState<SessionFrameUpdate | null>(null);
  const [finalSummary, setFinalSummary] = useState<ExerciseSessionSummary | null>(null);
  const [framesSent, setFramesSent] = useState(0);

  const cleanupMediaAndSocket = useCallback(() => {
    mobileFetchInFlightRef.current = false;
    activeMobileUrlRef.current = '';
    setVerifiedMobileStreamUrl(null);
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (wsRef.current) {
      try {
        if (
          wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING
        ) {
          wsRef.current.close(1000, 'CLIENT_CLEANUP');
        }
      } catch {
        // Ignore close errors
      }
      wsRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  // Always release camera and WebSocket on component unmount
  useEffect(() => {
    return () => {
      cleanupMediaAndSocket();
    };
  }, [cleanupMediaAndSocket]);

  const persistSummaryToWorkspace = useCallback(
    async (summary: ExerciseSessionSummary, signature: string) => {
      setStatus('saving');
      setErrorMessage(null);
      try {
        const res = await fetch(`/api/workspace/${encodeURIComponent(bookingId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'add_session',
            prescriptionId: exercise.id,
            exerciseId: summary.exercise_id || activeExerciseIdRef.current,
            cvSummary: summary,
            cvSummarySignature: signature,
            painLevel: 0,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          setStatus('error');
          setErrorMessage(
            data?.error ||
              (isAr
                ? 'تم إنهاء الجلسة ولكن تعذر حفظ النتائج في سجلك.'
                : 'Session finished, but saving results to your record failed.')
          );
          return;
        }
        setStatus('saved');
        if (onSessionSaved) {
          onSessionSaved({ session: data.session, romPoint: data.romPoint ?? null });
        }
      } catch {
        setStatus('error');
        setErrorMessage(
          isAr
            ? 'تعذر الاتصال بالخادم لحفظ نتائج الجلسة.'
            : 'Network error while saving session results.'
        );
      }
    },
    [bookingId, exercise.id, isAr, onSessionSaved]
  );

  const startFrameCaptureLoop = useCallback((ws: WebSocket) => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
    }

    timerRef.current = window.setInterval(() => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || ws.readyState !== WebSocket.OPEN) return;
      if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return;
      if (ws.bufferedAmount > MAX_WS_BUFFERED_BYTES) return;

      const scale = Math.min(1, 640 / video.videoWidth);
      const targetW = Math.max(160, Math.round(video.videoWidth * scale));
      const targetH = Math.max(120, Math.round(video.videoHeight * scale));
      if (canvas.width !== targetW) canvas.width = targetW;
      if (canvas.height !== targetH) canvas.height = targetH;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, targetW, targetH);

      canvas.toBlob(
        (blob) => {
          if (!blob || ws.readyState !== WebSocket.OPEN) return;
          blob
            .arrayBuffer()
            .then((buf) => {
              if (ws.readyState === WebSocket.OPEN && !finalizingRef.current) {
                ws.send(buf);
                setFramesSent((n) => n + 1);
              }
            })
            .catch(() => {
              // Ignore transient frame encoding error
            });
        },
        'image/jpeg',
        0.72
      );
    }, FRAME_INTERVAL_MS);
  }, []);

  const startMobileFrameCaptureLoop = useCallback((ws: WebSocket, streamUrl: string) => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
    }
    activeMobileUrlRef.current = streamUrl;

    timerRef.current = window.setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN || finalizingRef.current) return;
      if (ws.bufferedAmount > MAX_WS_BUFFERED_BYTES) return;
      if (mobileFetchInFlightRef.current) return;

      mobileFetchInFlightRef.current = true;
      fetch(`/api/cv/mobile-camera/snapshot?url=${encodeURIComponent(streamUrl)}`, {
        cache: 'no-store',
      })
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((buf) => {
          if (buf && ws.readyState === WebSocket.OPEN && !finalizingRef.current) {
            ws.send(buf);
            setFramesSent((n) => n + 1);
          }
        })
        .catch(() => {
          // Transient mobile snapshot drop; next interval will retry
        })
        .finally(() => {
          mobileFetchInFlightRef.current = false;
        });
    }, FRAME_INTERVAL_MS);
  }, []);

  const handleStartTracking = async () => {
    cleanupMediaAndSocket();
    finalizingRef.current = false;
    setErrorMessage(null);
    setFinalSummary(null);
    setLatestUpdate(null);
    setFramesSent(0);

    // 0. If Mobile Camera (IP Webcam) is selected, test the stream URL BEFORE starting the CV session
    let verifiedMobileUrl: string | null = null;
    if (cameraSource === 'mobile') {
      setStatus('testing_mobile_camera');
      const normalized = normalizeMobileCameraStreamUrl(mobileCameraUrl);
      setMobileCameraUrl(normalized);
      try {
        const testRes = await fetch('/api/cv/mobile-camera/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: normalized }),
        });
        const testJson = await testRes.json();
        if (!testRes.ok || !testJson?.success || !testJson?.streamUrl) {
          setStatus('error');
          setErrorMessage(
            testJson?.error ||
              (isAr
                ? `تعذر الاتصال بكاميرا الهاتف على الرابط ${normalized}. تأكد من تشغيل تطبيق IP Webcam على نفس شبكة الواي فاي أو عدّل عنوان IP.`
                : `Could not reach Mobile Camera at ${normalized}. Make sure IP Webcam is running on the same Wi-Fi network or edit the URL.`)
          );
          return;
        }
        verifiedMobileUrl = String(testJson.streamUrl);
        setVerifiedMobileStreamUrl(verifiedMobileUrl);
      } catch {
        setStatus('error');
        setErrorMessage(
          isAr
            ? 'تعذر فحص اتصال كاميرا الهاتف. تحقق من الاتصال بالخادم المحلي.'
            : 'Failed to test Mobile Camera connection. Check your local server connection.'
        );
        return;
      }
    }

    setStatus('initializing');

    // 1. Request authenticated short-lived HMAC session token from Next.js
    let startData: {
      wsUrl: string;
      token: string;
      exerciseId: string;
    };
    try {
      const res = await fetch('/api/cv/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId,
          prescriptionId: exercise.id,
          side,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success || !json?.wsUrl || !json?.token) {
        cleanupMediaAndSocket();
        setStatus('error');
        setErrorMessage(
          json?.error ||
            (isAr
              ? 'تعذر بدء جلسة التتبع الذكي. تأكد من صلاحية التمرين الموصوف وإعداد الخادم.'
              : 'Could not initialize AI tracking session. Verify the assigned prescription and server configuration.')
        );
        return;
      }
      startData = {
        wsUrl: String(json.wsUrl),
        token: String(json.token),
        exerciseId: String(json.exerciseId),
      };
      activeExerciseIdRef.current = startData.exerciseId;
    } catch {
      cleanupMediaAndSocket();
      setStatus('error');
      setErrorMessage(
        isAr
          ? 'تعذر الاتصال بخادم المنصة لبدء الجلسة.'
          : 'Network error while requesting CV session token.'
      );
      return;
    }

    // 2. For Laptop Camera only, request browser camera permission (independent of Mobile Camera)
    if (cameraSource === 'laptop') {
      setStatus('requesting_camera');
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setErrorMessage(
          isAr
            ? 'المتصفح لا يدعم الوصول إلى الكاميرا (getUserMedia غير متاح).'
            : 'This browser does not support camera access (getUserMedia unavailable).'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            facingMode: 'user',
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err: unknown) {
        cleanupMediaAndSocket();
        setStatus('error');
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMessage(
            isAr
              ? 'تم رفض إذن الكاميرا. يرجى السماح بالوصول للكاميرا من إعدادات المتصفح ثم المحاولة مجدداً.'
              : 'Camera permission was denied. Please allow camera access in your browser settings and try again.'
          );
        } else if (name === 'NotFoundError') {
          setErrorMessage(
            isAr
              ? 'لم يتم العثور على كاميرا متصلة بهذا الجهاز.'
              : 'No camera device was found on this machine.'
          );
        } else {
          setErrorMessage(
            isAr
              ? 'تعذر تشغيل الكاميرا. تأكد من عدم استخدامها في تطبيق آخر.'
              : 'Could not start the camera. Make sure no other app is locking it.'
          );
        }
        return;
      }
    }

    // 3. Connect WebSocket to the local Python FastAPI CV service
    setStatus('connecting');
    const wsEndpoint = `${startData.wsUrl}?token=${encodeURIComponent(startData.token)}`;
    const ws = new WebSocket(wsEndpoint);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data));
        if (msg.type === 'session_started') {
          setStatus('tracking');
          if (cameraSource === 'mobile' && verifiedMobileUrl) {
            startMobileFrameCaptureLoop(ws, verifiedMobileUrl);
          } else {
            startFrameCaptureLoop(ws);
          }
          return;
        }
        if (msg.type === 'frame_update' && msg.update) {
          setLatestUpdate(msg.update as SessionFrameUpdate);
          return;
        }
        if (msg.type === 'session_summary' && msg.summary) {
          const summary = msg.summary as ExerciseSessionSummary;
          const signature = String(msg.summary_signature ?? '');
          setFinalSummary(summary);
          cleanupMediaAndSocket();
          void persistSummaryToWorkspace(summary, signature);
          return;
        }
        if (msg.type === 'error') {
          setErrorMessage(
            msg.message ||
              (isAr ? 'حدث خطأ أثناء تحليل الإطار.' : 'Tracking error reported by CV service.')
          );
        }
      } catch {
        // Ignore malformed non-JSON messages
      }
    };

    ws.onerror = () => {
      if (!finalizingRef.current) {
        cleanupMediaAndSocket();
        setStatus('error');
        setErrorMessage(
          isAr
            ? `تعذر الاتصال بخدمة التحليل الحركي (${startData.wsUrl}). تأكد من تشغيل خدمة Python المحلية على المنفذ 8001.`
            : `Could not connect to the CV WebSocket service (${startData.wsUrl}). Ensure the local Python service is running on 127.0.0.1:8001.`
        );
      }
    };

    ws.onclose = (ev) => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (!finalizingRef.current && ev.code !== 1000) {
        cleanupMediaAndSocket();
        setStatus((prev) => (prev === 'saved' || prev === 'saving' ? prev : 'error'));
        setErrorMessage((prev) =>
          prev ||
          (isAr
            ? `انقطع الاتصال بخدمة التتبع (رمز ${ev.code}).`
            : `Disconnected from CV service (code ${ev.code}).`)
        );
      }
    };
  };

  const handleStopWithoutSaving = () => {
    finalizingRef.current = true;
    cleanupMediaAndSocket();
    setStatus('idle');
    setErrorMessage(null);
  };

  const handleFinishSession = () => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      cleanupMediaAndSocket();
      setStatus('error');
      setErrorMessage(
        isAr
          ? 'الاتصال بخدمة التتبع غير مفتوح لإنهاء الجلسة.'
          : 'CV connection is not open to finalize the session.'
      );
      return;
    }

    finalizingRef.current = true;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setStatus('finalizing');
    ws.send(JSON.stringify({ type: 'finalize' }));
  };

  const isTracking = status === 'tracking';
  const isBusy =
    status === 'testing_mobile_camera' ||
    status === 'initializing' ||
    status === 'requesting_camera' ||
    status === 'connecting' ||
    status === 'finalizing' ||
    status === 'saving';

  const currentAngle = latestUpdate?.primary_joint_angle?.angle_deg;
  const currentConfidence = latestUpdate?.primary_joint_angle?.confidence;

  return (
    <div className="rounded-2xl border-2 border-raha-gold-400/70 bg-slate-50 dark:bg-slate-950/70 p-4 sm:p-5 space-y-4">
      {/* Header + Privacy Notice */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Camera className="w-5 h-5 text-raha-gold-500" />
          <h3 className="text-sm font-black text-slate-900 dark:text-white">
            {isAr ? 'التتبع الحركي المباشر بالذكاء الاصطناعي' : 'Live AI Exercise Tracking'}
          </h3>
        </div>
        {onClose && !isTracking && !isBusy && (
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white"
          >
            {isAr ? 'إغلاق' : 'Close'}
          </button>
        )}
      </div>

      <div className="flex items-start gap-2 p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-[11px] text-blue-900 dark:text-blue-200">
        <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
        <span>
          {isAr
            ? 'الخصوصية والأمان: يتم تحليل إطارات الكاميرا مؤقتاً في الذاكرة فقط (~6 إطارات/ثانية) ولا يتم تسجيل أو حفظ أي فيديو. القياسات تقديرية (2D CV) وتخضع لمراجعة أخصائي العلاج الطبيعي وليست تشخيصاً طبياً.'
            : 'Privacy & Safety: Camera frames are analyzed transiently in memory (~6 FPS) and are never recorded or stored. Metrics are estimated 2D CV drafts pending physiotherapist review, not a clinical diagnosis.'}
        </span>
      </div>

      {/* Camera Source & Side Selector before starting */}
      {status === 'idle' || status === 'error' || status === 'saved' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {isAr ? 'مصدر الكاميرا:' : 'Camera Source:'}
            </span>
            <button
              type="button"
              onClick={() => {
                setCameraSource('laptop');
                setErrorMessage(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold border transition-colors ${
                cameraSource === 'laptop'
                  ? 'border-raha-gold-500 bg-raha-gold-500 text-slate-950'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Laptop className="w-3.5 h-3.5" />
              <span>{isAr ? 'كاميرا الجهاز' : 'Laptop Camera'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setCameraSource('mobile');
                if (!mobileCameraUrl.trim()) {
                  setMobileCameraUrl(resolveDefaultMobileCameraUrl());
                }
                setErrorMessage(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold border transition-colors ${
                cameraSource === 'mobile'
                  ? 'border-raha-gold-500 bg-raha-gold-500 text-slate-950'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>{isAr ? 'كاميرا الهاتف (IP Webcam)' : 'Mobile Camera (IP Webcam)'}</span>
            </button>
          </div>

          {cameraSource === 'mobile' && (
            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-slate-600 dark:text-slate-300">
                  <span className="font-semibold">
                    {isAr ? 'رابط البث الافتراضي (تجريبي محلي): ' : 'Stream URL (local demo): '}
                  </span>
                  <code className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                    {mobileCameraUrl}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingMobileUrl((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-raha-gold-600 dark:text-raha-gold-400 hover:underline"
                >
                  <Pencil className="w-3 h-3" />
                  <span>{editingMobileUrl ? (isAr ? 'إخفاء' : 'Done') : isAr ? 'تعديل الرابط' : 'Edit URL'}</span>
                </button>
              </div>

              {editingMobileUrl && (
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="url"
                    value={mobileCameraUrl}
                    onChange={(e) => setMobileCameraUrl(e.target.value)}
                    placeholder={resolveDefaultMobileCameraUrl()}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setMobileCameraUrl(resolveDefaultMobileCameraUrl())}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                  >
                    {isAr ? 'استعادة الافتراضي' : 'Reset Default'}
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              {isAr ? 'الجانب المستهدف:' : 'Tracked Side:'}
            </span>
            {(['right', 'left'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setSide(opt)}
                className={`px-3 py-1 rounded-lg font-bold border transition-colors ${
                  side === opt
                    ? 'border-raha-gold-500 bg-raha-gold-500 text-slate-950'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {opt === 'right' ? (isAr ? 'اليمين' : 'Right') : isAr ? 'اليسار' : 'Left'}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Live Video Preview & Telemetry */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 relative aspect-video rounded-2xl overflow-hidden bg-slate-900 border border-slate-700 flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full object-cover ${
              cameraSource === 'laptop' &&
              (status === 'tracking' || status === 'connecting' || status === 'finalizing')
                ? 'block'
                : 'hidden'
            }`}
          />
          {cameraSource === 'mobile' &&
            verifiedMobileStreamUrl &&
            (status === 'tracking' || status === 'connecting' || status === 'finalizing') && (
              // Native MJPEG preview from local IP Webcam stream
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={verifiedMobileStreamUrl}
                alt="Mobile Camera Live Stream"
                className="w-full h-full object-cover"
              />
            )}
          <canvas ref={canvasRef} className="hidden" />

          {!(status === 'tracking' || status === 'connecting' || status === 'finalizing') && (
            <div className="text-center p-6 space-y-2 text-slate-400">
              {isBusy ? (
                <>
                  <Loader2 className="w-8 h-8 text-raha-gold-500 animate-spin mx-auto" />
                  <p className="text-xs font-semibold text-slate-200">
                    {status === 'testing_mobile_camera' &&
                      (isAr ? 'جاري اختبار اتصال كاميرا الهاتف...' : 'Testing Mobile Camera stream...')}
                    {status === 'initializing' &&
                      (isAr ? 'جاري التحقق من التمرين الموصوف...' : 'Authorizing assigned exercise...')}
                    {status === 'requesting_camera' &&
                      (isAr ? 'يرجى السماح بالوصول للكاميرا...' : 'Waiting for camera permission...')}
                    {status === 'saving' &&
                      (isAr ? 'جاري حفظ نتائج الجلسة...' : 'Saving session results...')}
                  </p>
                </>
              ) : (
                <>
                  <Camera className="w-9 h-9 mx-auto opacity-70" />
                  <p className="text-xs">
                    {cameraSource === 'mobile'
                      ? isAr
                        ? 'اضغط "بدء التتبع" لفحص بث IP Webcam وبدء التتبع المباشر.'
                        : 'Click "Start" to test the IP Webcam stream and begin live tracking.'
                      : isAr
                        ? 'اضغط "بدء التتبع" لتشغيل الكاميرا والبدء.'
                        : 'Click "Start" to enable your camera and begin real-time tracking.'}
                  </p>
                </>
              )}
            </div>
          )}

          {isTracking && (
            <div className="absolute top-3 start-3 flex items-center gap-2 px-2.5 py-1 rounded-full bg-black/70 text-white text-[11px] font-bold">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>
                {isAr ? 'مباشر' : 'LIVE'} • {framesSent} {isAr ? 'إطار' : 'frames'}
              </span>
            </div>
          )}
        </div>

        {/* Real-Time Metrics Panel */}
        <div className="lg:col-span-5 space-y-3">
          <div className="grid grid-cols-2 gap-2.5 text-center">
            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] font-semibold text-slate-500">
                {isAr ? 'التكرارات الصحيحة' : 'Valid Reps'}
              </div>
              <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono">
                {latestUpdate?.valid_repetitions ?? finalSummary?.repetition_summary?.valid_repetitions ?? 0}
                <span className="text-xs text-slate-400"> / {exercise.repetitions}</span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] font-semibold text-slate-500">
                {isAr ? 'الزاوية / المدى (ROM)' : 'Joint Angle / ROM'}
              </div>
              <div className="text-2xl font-black text-raha-gold-600 dark:text-raha-gold-400 font-mono">
                {currentAngle !== undefined
                  ? `${Math.round(currentAngle)}°`
                  : finalSummary?.rom_summary?.average_rom != null
                    ? `${Math.round(finalSummary.rom_summary.average_rom)}°`
                    : '--'}
              </div>
              <div className="text-[10px] text-slate-400">
                {isAr ? 'الهدف' : 'Target'}: {exercise.targetRomAngle}°
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] font-semibold text-slate-500">
                {isAr ? 'مرحلة الحركة' : 'Movement Phase'}
              </div>
              <div className="text-xs font-extrabold text-slate-900 dark:text-white uppercase mt-1">
                {latestUpdate?.phase ?? 'idle'}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] font-semibold text-slate-500">
                {isAr ? 'جودة التتبع' : 'Tracking Status'}
              </div>
              <div className="text-xs font-extrabold mt-1">
                {latestUpdate ? (
                  latestUpdate.pose_detected ? (
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {isAr ? 'تم رصد الجسم' : 'Pose Detected'}
                      {currentConfidence !== undefined ? ` (${Math.round(currentConfidence * 100)}%)` : ''}
                    </span>
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400">
                      {isAr ? 'الجسم غير واضح' : 'No Pose'}
                    </span>
                  )
                ) : (
                  <span className="text-slate-400">--</span>
                )}
              </div>
            </div>
          </div>

          {/* Live Warnings */}
          {latestUpdate && latestUpdate.warnings.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-1 text-[11px] text-amber-900 dark:text-amber-200">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                <span>{isAr ? 'تنبيهات التتبع المباشر:' : 'Live Tracking Warnings:'}</span>
              </div>
              {latestUpdate.warnings.slice(0, 3).map((w, idx) => (
                <p key={idx}>• {w.message || w.code}</p>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Error State */}
      {errorMessage && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
          {errorMessage.includes('127.0.0.1') || errorMessage.includes('8001') ? (
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Saved Final Summary */}
      {finalSummary && status === 'saved' && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 space-y-2 text-xs text-emerald-900 dark:text-emerald-200">
          <div className="flex items-center gap-2 font-black text-sm">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <span>
              {isAr
                ? 'تم إنهاء الجلسة وحفظ النتائج في سجلك الطبي (بانتظار مراجعة الأخصائي)'
                : 'Session Completed & Saved (Pending Physiotherapist Review)'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            <div>
              <span className="text-[10px] block opacity-75">{isAr ? 'التكرارات الصحيحة' : 'Valid Reps'}</span>
              <span className="font-bold">
                {finalSummary.repetition_summary?.valid_repetitions ?? 0} /{' '}
                {finalSummary.repetition_summary?.total_repetitions ?? 0}
              </span>
            </div>
            <div>
              <span className="text-[10px] block opacity-75">{isAr ? 'متوسط المدى' : 'Avg ROM'}</span>
              <span className="font-bold">
                {finalSummary.rom_summary?.average_rom != null
                  ? `${Math.round(finalSummary.rom_summary.average_rom)}°`
                  : '--'}
              </span>
            </div>
            <div>
              <span className="text-[10px] block opacity-75">{isAr ? 'ثبات الحركة' : 'Consistency'}</span>
              <span className="font-bold uppercase">
                {finalSummary.movement_quality?.movement_consistency ?? 'unreliable'}
              </span>
            </div>
            <div>
              <span className="text-[10px] block opacity-75">{isAr ? 'جودة التتبع' : 'Tracking Quality'}</span>
              <span className="font-bold uppercase">
                {finalSummary.movement_quality?.tracking_quality ?? 'unreliable'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Controls: Start / Stop / Finish Session */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {!isTracking && !isBusy && (
          <button
            type="button"
            onClick={handleStartTracking}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-raha-gold-600 to-raha-gold-500 hover:from-raha-gold-700 hover:to-raha-gold-600 text-white shadow-sm transition-all"
          >
            <Play className="w-4 h-4" />
            <span>{isAr ? 'بدء التتبع بالكاميرا' : 'Start Camera Tracking'}</span>
          </button>
        )}

        {isTracking && (
          <>
            <button
              type="button"
              onClick={handleFinishSession}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-all"
            >
              <Activity className="w-4 h-4" />
              <span>{isAr ? 'إنهاء وحفظ الجلسة' : 'Finish Session'}</span>
            </button>

            <button
              type="button"
              onClick={handleStopWithoutSaving}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 transition-colors"
            >
              <StopCircle className="w-4 h-4 text-red-500" />
              <span>{isAr ? 'إيقاف' : 'Stop'}</span>
            </button>
          </>
        )}

        {isBusy && (
          <button
            type="button"
            onClick={handleStopWithoutSaving}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
          >
            <Square className="w-3.5 h-3.5" />
            <span>{isAr ? 'إلغاء' : 'Cancel'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
