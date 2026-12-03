'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import type { ExercisePrescription } from '@/lib/types';
import {
  DEFAULT_MOBILE_CAMERA_HOST,
  cancelMobileCameraPrompt,
  clearActiveMobileCameraSession,
  createInitialMobileCameraPromptState,
  openMobileCameraPrompt,
  submitMobileCameraPrompt,
  validateMobileCameraUrl,
  type MobileCameraPromptState,
} from '@/lib/rehabilitation/mobile-camera';
import { ExerciseAudioAlerts } from '@/lib/rehabilitation/audio-alerts';
import {
  CORE_AI_EXERCISE_GUIDES,
  findCoreExerciseGuide,
} from '@/lib/rehabilitation/exercise-guides';
import SkeletonOverlayCanvas, { type OverlayLandmark } from '@/components/SkeletonOverlayCanvas';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Award,
  Camera,
  CheckCircle2,
  Info,
  Laptop,
  Loader2,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  StopCircle,
  Volume2,
  VolumeX,
  WifiOff,
  X,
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
  // Advanced biomechanical & overlay fields
  specialized_phase?: string | null;
  joint_angles?: Record<string, number>;
  target_ranges?: Record<string, Record<string, number>>;
  form_score?: number | null;
  form_breakdown?: Record<string, number>;
  feedback_messages?: string[];
  left_repetitions?: number | null;
  right_repetitions?: number | null;
  tracking_confidence?: number;
  has_technique_warning?: boolean;
  overlay_landmarks?: Record<string, OverlayLandmark>;
  camera_positioning_instructions?: string | null;
  diagnostics?: {
    exercise_id?: string;
    analyzer_status?: string;
    selected_side?: string;
    camera_view?: string;
    camera_view_supported?: boolean;
    phase?: string;
    previous_phase?: string;
    landmark_confidence?: number;
    last_transition_reason?: string | null;
    rejection_reason?: string | null;
    // Elbow Extension dedicated live diagnostics (from backend analyzer)
    raw_left_elbow?: number | null;
    raw_right_elbow?: number | null;
    smoothed_left_elbow?: number | null;
    smoothed_right_elbow?: number | null;
    shoulder_elevation?: number | null;
    torso_lean?: number | null;
    hip_visible?: boolean;
    landmark_visibility?: {
      shoulder?: number | null;
      elbow?: number | null;
      wrist?: number | null;
      hip?: number | null;
    };
    valid_repetitions?: number;
    invalid_repetitions?: number;
    blocking_condition?: string | null;
  };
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
  form_score?: number | null;
  form_breakdown?: Record<string, number>;
  left_repetitions?: number | null;
  right_repetitions?: number | null;
  improvement_suggestions?: string[];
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
  assignedExercises?: ExercisePrescription[];
  bookingId: string;
  initialCameraSource?: CameraSource;
  autoStart?: boolean;
  onSessionSaved?: (payload: { session: unknown; romPoint: unknown }) => void;
  onClose?: () => void;
}

const TARGET_FPS = 6;
const FRAME_INTERVAL_MS = Math.round(1000 / TARGET_FPS); // ~167 ms
const MAX_WS_BUFFERED_BYTES = 256 * 1024;
const PHASE_STEPS = ['START', 'MOVING', 'PEAK', 'RETURN', 'COMPLETED'] as const;

function formatAngleLabel(key: string, isAr: boolean): string {
  const labels: Record<string, [string, string]> = {
    elbow: ['زاوية المرفق', 'Elbow'],
    knee: ['زاوية الركبة', 'Knee'],
    hip: ['زاوية الورك', 'Hip'],
    shoulder: ['زاوية الكتف', 'Shoulder'],
    ankle: ['زاوية الكاحل', 'Ankle'],
    shoulder_elevation: ['ارتفاع الكتف', 'Shoulder Elevation'],
    back_alignment: ['استقامة الظهر', 'Back Alignment'],
    left_shoulder: ['الكتف الأيسر', 'Left Shoulder'],
    right_shoulder: ['الكتف الأيمن', 'Right Shoulder'],
    left_elbow: ['المرفق الأيسر', 'Left Elbow'],
    right_elbow: ['المرفق الأيمن', 'Right Elbow'],
    left_hip: ['الورك الأيسر', 'Left Hip'],
    right_hip: ['الورك الأيمن', 'Right Hip'],
    torso_lean: ['ميل الجذع', 'Torso Lean'],
  };
  const pair = labels[key];
  if (!pair) return key.replace(/_/g, ' ');
  return isAr ? pair[0] : pair[1];
}

function formatTargetRange(range?: Record<string, number>): string | null {
  if (!range) return null;
  if (range.peak_max !== undefined && range.start_min !== undefined && range.peak_min === undefined) {
    return `< ${Math.round(range.peak_max)}° Peak / > ${Math.round(range.start_min)}° Start`;
  }
  if (range.peak_min !== undefined && range.peak_max !== undefined) {
    return `${Math.round(range.peak_min)}–${Math.round(range.peak_max)}°`;
  }
  if (range.min !== undefined && range.max !== undefined) {
    return `${Math.round(range.min)}–${Math.round(range.max)}°`;
  }
  return null;
}

export default function LiveExerciseTracker({
  exercise: initialExercise,
  assignedExercises,
  bookingId,
  initialCameraSource = 'mobile',
  autoStart = false,
  onSessionSaved,
  onClose,
}: LiveExerciseTrackerProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const [activeExercise, setActiveExercise] = useState<ExercisePrescription>(initialExercise);
  const exercise = activeExercise;
  const activeGuide = useMemo(
    () => findCoreExerciseGuide(exercise.canonicalExerciseId),
    [exercise.canonicalExerciseId]
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<number | null>(null);
  const activeExerciseIdRef = useRef<string>(exercise.canonicalExerciseId || '');
  const finalizingRef = useRef<boolean>(false);
  const startingRef = useRef<boolean>(false);
  const mobileFetchInFlightRef = useRef<boolean>(false);
  const activeMobileUrlRef = useRef<string>('');
  const autoStartedRef = useRef<boolean>(false);
  const audioRef = useRef<ExerciseAudioAlerts | null>(null);
  const prevValidRepsRef = useRef<number>(0);

  const [cameraSource, setCameraSource] = useState<CameraSource>(initialCameraSource);
  const [mobilePrompt, setMobilePrompt] = useState<MobileCameraPromptState>(() =>
    createInitialMobileCameraPromptState()
  );
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showDiagnostics, setShowDiagnostics] = useState<boolean>(
    process.env.NODE_ENV === 'development'
  );
  const [muted, setMuted] = useState<boolean>(false);
  const [verifiedMobileStreamUrl, setVerifiedMobileStreamUrl] = useState<string | null>(null);

  const [side, setSide] = useState<'right' | 'left'>('right');
  const [status, setStatus] = useState<TrackerStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [latestUpdate, setLatestUpdate] = useState<SessionFrameUpdate | null>(null);
  const [finalSummary, setFinalSummary] = useState<ExerciseSessionSummary | null>(null);
  const [framesSent, setFramesSent] = useState(0);

  if (!audioRef.current) {
    audioRef.current = new ExerciseAudioAlerts();
  }

  const cleanupMediaAndSocket = useCallback(() => {
    mobileFetchInFlightRef.current = false;
    activeMobileUrlRef.current = '';
    startingRef.current = false;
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

  // Guaranteed cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupMediaAndSocket();
      audioRef.current?.dispose();
    };
  }, [cleanupMediaAndSocket]);

  const handleCloseModal = useCallback(() => {
    finalizingRef.current = true;
    cleanupMediaAndSocket();
    onClose?.();
  }, [cleanupMediaAndSocket, onClose]);

  const handleSelectCoreExercise = useCallback(
    (guideId: string) => {
      const pool = assignedExercises && assignedExercises.length > 0 ? assignedExercises : [initialExercise];
      const matched = pool.find(
        (rx) => rx.canonicalExerciseId?.toLowerCase() === guideId.toLowerCase()
      );
      if (!matched) return;

      // Safely reset all exercise state, stale warnings, counters, and active streams
      finalizingRef.current = true;
      cleanupMediaAndSocket();
      prevValidRepsRef.current = 0;
      activeExerciseIdRef.current = matched.canonicalExerciseId || guideId;
      setActiveExercise(matched);
      setLatestUpdate(null);
      setFinalSummary(null);
      setErrorMessage(null);
      setFramesSent(0);
      setStatus('idle');
    },
    [assignedExercises, cleanupMediaAndSocket, initialExercise]
  );

  // Escape key closes modal cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleCloseModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCloseModal]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    audioRef.current?.setMuted(next);
    if (!next) {
      audioRef.current?.unlock();
    }
  };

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
        onSessionSaved?.({ session: data.session, romPoint: data.romPoint ?? null });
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
            .catch(() => {});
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
        .catch(() => {})
        .finally(() => {
          mobileFetchInFlightRef.current = false;
        });
    }, FRAME_INTERVAL_MS);
  }, []);

  const openMobileIpModal = useCallback(() => {
    setShowSettings(false);
    setErrorMessage(null);
    setVerifiedMobileStreamUrl(null);
    activeMobileUrlRef.current = '';
    setMobilePrompt(openMobileCameraPrompt());
  }, []);

  const handleCancelMobileIpModal = useCallback(() => {
    setMobilePrompt((prev) => cancelMobileCameraPrompt(prev));
  }, []);

  const handleStartTracking = async (
    overrideSource?: CameraSource,
    verifiedMobileStreamOverride?: string
  ) => {
    if (startingRef.current) return;
    const selectedSource: CameraSource = overrideSource ?? cameraSource;

    // Mobile Camera ALWAYS requires a freshly entered & tested IP from the modal
    if (selectedSource === 'mobile' && !verifiedMobileStreamOverride) {
      openMobileIpModal();
      return;
    }

    startingRef.current = true;
    audioRef.current?.unlock();

    setCameraSource(selectedSource);
    setShowSettings(false);

    cleanupMediaAndSocket();
    startingRef.current = true;
    finalizingRef.current = false;
    prevValidRepsRef.current = 0;
    setErrorMessage(null);
    setFinalSummary(null);
    setLatestUpdate(null);
    setFramesSent(0);

    const verifiedMobileUrl: string | null =
      selectedSource === 'mobile' ? verifiedMobileStreamOverride ?? null : null;
    if (verifiedMobileUrl) {
      setVerifiedMobileStreamUrl(verifiedMobileUrl);
    } else {
      setVerifiedMobileStreamUrl(null);
    }

    setStatus('initializing');

    // 1. Request authenticated short-lived HMAC session token from Next.js
    let startData: { wsUrl: string; token: string; exerciseId: string };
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

    // 2. For Laptop Camera only, request browser camera permission
    if (selectedSource === 'laptop') {
      setStatus('requesting_camera');
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        cleanupMediaAndSocket();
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
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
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
              ? 'تم رفض إذن الكاميرا. يرجى السماح بالوصول للكاميرا من إعدادات المتصفح.'
              : 'Camera permission was denied. Please allow camera access in your browser settings.'
          );
        } else if (name === 'NotFoundError') {
          setErrorMessage(
            isAr ? 'لم يتم العثور على كاميرا متصلة بهذا الجهاز.' : 'No camera device was found.'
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
          startingRef.current = false;
          setStatus('tracking');
          if (selectedSource === 'mobile' && verifiedMobileUrl) {
            startMobileFrameCaptureLoop(ws, verifiedMobileUrl);
          } else {
            startFrameCaptureLoop(ws);
          }
          return;
        }
        if (msg.type === 'frame_update' && msg.update) {
          const upd = msg.update as SessionFrameUpdate;
          setLatestUpdate(upd);

          if (upd.valid_repetitions > prevValidRepsRef.current) {
            prevValidRepsRef.current = upd.valid_repetitions;
            audioRef.current?.playValidRep();
          } else if (upd.has_technique_warning) {
            audioRef.current?.playTechniqueWarning();
          }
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
        // Ignore malformed messages
      }
    };

    ws.onerror = () => {
      if (!finalizingRef.current) {
        cleanupMediaAndSocket();
        setStatus('error');
        setErrorMessage(
          isAr
            ? `تعذر الاتصال بخدمة التحليل الحركي (${startData.wsUrl}). تأكد من تشغيل خدمة Python المحلية على 127.0.0.1:8001.`
            : `Could not connect to the CV WebSocket service (${startData.wsUrl}). Ensure the local Python service is running on 127.0.0.1:8001.`
        );
      }
    };

    ws.onclose = (ev) => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      startingRef.current = false;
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

  const handleConnectMobileCamera = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (mobilePrompt.isTesting) return;

    setMobilePrompt((prev) => ({ ...prev, isTesting: true, error: null }));

    const { nextState, connectedStreamUrl } = await submitMobileCameraPrompt(
      mobilePrompt,
      async (normalizedUrl) => {
        const testRes = await fetch('/api/cv/mobile-camera/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: normalizedUrl }),
        });
        const testJson = (await testRes.json().catch(() => null)) as {
          success?: boolean;
          streamUrl?: string;
          error?: string;
        } | null;

        if (!testRes.ok || !testJson?.success || !testJson?.streamUrl) {
          return {
            ok: false,
            error:
              testJson?.error?.trim() ||
              (isAr
                ? `فشل اختبار اتصال كاميرا الهاتف (HTTP ${testRes.status}) على الرابط ${normalizedUrl}.`
                : `Unable to connect to Mobile Camera at ${normalizedUrl} (HTTP ${testRes.status}).`),
          };
        }

        return {
          ok: true,
          streamUrl: String(testJson.streamUrl),
        };
      }
    );

    setMobilePrompt(nextState);
    if (connectedStreamUrl) {
      await handleStartTracking('mobile', connectedStreamUrl);
    }
  };

  useEffect(() => {
    if (autoStart && !autoStartedRef.current) {
      autoStartedRef.current = true;
      if (initialCameraSource === 'mobile') {
        openMobileIpModal();
      } else {
        void handleStartTracking(initialCameraSource);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, initialCameraSource]);

  const handleStopWithoutSaving = () => {
    finalizingRef.current = true;
    cleanupMediaAndSocket();
    activeMobileUrlRef.current = '';
    setVerifiedMobileStreamUrl(null);
    setMobilePrompt((prev) => clearActiveMobileCameraSession(prev));
    setStatus('idle');
    setErrorMessage(null);
  };

  const handleFinishSession = () => {
    if (finalizingRef.current) return;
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

  const validReps =
    latestUpdate?.valid_repetitions ?? finalSummary?.repetition_summary?.valid_repetitions ?? 0;
  const invalidReps =
    latestUpdate?.invalid_repetitions ?? finalSummary?.repetition_summary?.invalid_repetitions ?? 0;
  const totalReps = validReps + invalidReps;
  const targetReps = Math.max(1, exercise.repetitions || 10);
  const completionPct = Math.min(100, Math.round((validReps / targetReps) * 100));

  const currentPhase = useMemo(() => {
    const raw = (latestUpdate?.specialized_phase || latestUpdate?.phase || 'START').toUpperCase();
    if (PHASE_STEPS.includes(raw as (typeof PHASE_STEPS)[number])) return raw;
    if (raw === 'IDLE' || raw === 'INTERRUPTED') return 'START';
    if (raw === 'MOVING_TO_PEAK') return 'MOVING';
    if (raw === 'HOLDING' || raw === 'HOLDING_STRETCH') return 'PEAK';
    if (raw === 'RETURNING') return 'RETURN';
    return 'MOVING';
  }, [latestUpdate]);

  const formScore =
    latestUpdate?.form_score ?? finalSummary?.form_score ?? null;
  const formBreakdown =
    latestUpdate?.form_breakdown && Object.keys(latestUpdate.form_breakdown).length > 0
      ? latestUpdate.form_breakdown
      : finalSummary?.form_breakdown ?? {};

  const jointAngles = useMemo(() => {
    if (latestUpdate?.joint_angles && Object.keys(latestUpdate.joint_angles).length > 0) {
      return latestUpdate.joint_angles;
    }
    if (latestUpdate?.primary_joint_angle?.angle_deg !== undefined) {
      return {
        [latestUpdate.primary_joint_angle.joint_name || 'joint']:
          latestUpdate.primary_joint_angle.angle_deg,
      };
    }
    return {};
  }, [latestUpdate]);

  const confidencePct = Math.round((latestUpdate?.tracking_confidence ?? 0) * 100);
  const outOfFrameWarning = latestUpdate?.warnings?.some(
    (w) => w.code === 'UNRELIABLE_LANDMARKS' || w.code === 'NO_POSE_DETECTED'
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xl flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'لوحة التتبع الحركي الذكي' : 'AI Physiotherapy Exercise Monitor'}
    >
      <div className="w-full max-w-6xl max-h-[95vh] overflow-y-auto rounded-3xl border border-white/15 bg-slate-900/90 text-slate-100 shadow-2xl flex flex-col">
        {/* TOP BAR */}
        <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/10 bg-slate-950/60">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-raha-gold-500 to-amber-600 flex items-center justify-center text-slate-950 shrink-0 shadow-lg shadow-amber-500/20">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-white truncate">
                {isAr ? exercise.titleAr : exercise.titleEn}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 text-slate-200 font-semibold">
                  {cameraSource === 'mobile' ? (
                    <Smartphone className="w-3 h-3 text-raha-gold-400" />
                  ) : (
                    <Laptop className="w-3 h-3 text-raha-gold-400" />
                  )}
                  {cameraSource === 'mobile'
                    ? isAr
                      ? 'كاميرا الهاتف (IP Webcam)'
                      : 'Mobile Camera (IP Webcam)'
                    : isAr
                      ? 'كاميرا الجهاز'
                      : 'Laptop Camera'}
                </span>

                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-bold ${
                    isTracking
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : status === 'error'
                        ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isTracking
                        ? 'bg-emerald-400 animate-pulse'
                        : status === 'error'
                          ? 'bg-red-400'
                          : 'bg-amber-400'
                    }`}
                  />
                  {status.replace(/_/g, ' ').toUpperCase()}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              className="p-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 transition-colors"
              title={muted ? (isAr ? 'تشغيل الصوت' : 'Unmute Audio') : isAr ? 'كتم الصوت' : 'Mute Audio'}
            >
              {muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
            </button>

            {!isTracking && !isBusy && (
              <button
                type="button"
                onClick={() => setShowSettings((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  showSettings
                    ? 'border-raha-gold-400 bg-raha-gold-500/20 text-raha-gold-300'
                    : 'border-white/15 bg-white/5 hover:bg-white/10 text-slate-200'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>{isAr ? 'إعدادات' : 'Settings'}</span>
              </button>
            )}

            {process.env.NODE_ENV === 'development' && (
              <button
                type="button"
                onClick={() => setShowDiagnostics((v) => !v)}
                className={`px-2.5 py-2 rounded-xl border text-[11px] font-mono font-bold transition-colors ${
                  showDiagnostics
                    ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                    : 'border-white/15 bg-white/5 hover:bg-white/10 text-slate-300'
                }`}
                title="Toggle Live CV Diagnostics (Development Only)"
              >
                DEV
              </button>
            )}

            <button
              type="button"
              onClick={handleCloseModal}
              className="p-2 rounded-xl border border-white/15 bg-white/5 hover:bg-red-500/20 hover:border-red-500/40 text-slate-200 hover:text-red-200 transition-colors"
              title={isAr ? 'إغلاق' : 'Close'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Optional Advanced Settings Drawer (Hidden by Default) */}
        {showSettings && !isTracking && !isBusy && (
          <div className="px-5 py-3.5 bg-slate-950/70 border-b border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
            <div className="text-slate-400">
              {isAr
                ? 'سيُطلب إدخال عنوان IP كاميرا الهاتف في كل مرة تبدأ فيها جلسة كاميرا الهاتف.'
                : 'Your phone camera IP is requested fresh each time you start a Mobile Camera session.'}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-slate-400 font-semibold">{isAr ? 'الجانب:' : 'Side:'}</span>
              {(['right', 'left'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSide(opt)}
                  className={`px-3 py-1 rounded-lg font-bold border ${
                    side === opt
                      ? 'border-raha-gold-400 bg-raha-gold-500 text-slate-950'
                      : 'border-white/15 bg-white/5 text-slate-300'
                  }`}
                >
                  {opt === 'right' ? (isAr ? 'يمين' : 'Right') : isAr ? 'يسار' : 'Left'}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 4-Exercise Selector Bar (1. Wall Push-Ups, 2. Shoulder Abduction, 3. Standing March, 4. Elbow Extension) */}
        <div className="px-5 py-2.5 bg-slate-950/40 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {CORE_AI_EXERCISE_GUIDES.map((guide) => {
              const pool =
                assignedExercises && assignedExercises.length > 0
                  ? assignedExercises
                  : [initialExercise];
              const isAssigned = pool.some((rx) =>
                guide.aliases.some(
                  (a) => a.toLowerCase() === (rx.canonicalExerciseId || '').toLowerCase()
                )
              );
              const isCurrent =
                activeGuide?.id === guide.id;
              return (
                <button
                  key={guide.id}
                  type="button"
                  disabled={!isAssigned || isBusy}
                  onClick={() => handleSelectCoreExercise(guide.id)}
                  title={
                    isAssigned
                      ? `${guide.number}. ${guide.nameEn} (${guide.cameraBadgeEn})`
                      : isAr
                        ? 'غير موصوف لهذه الجلسة'
                        : 'Not assigned in this booking'
                  }
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                    isCurrent
                      ? 'border-raha-gold-400 bg-raha-gold-500 text-slate-950 shadow-sm'
                      : isAssigned
                        ? 'border-white/15 bg-white/5 hover:bg-white/15 text-slate-200'
                        : 'border-white/5 bg-white/[0.02] text-slate-500 opacity-60 cursor-not-allowed'
                  }`}
                >
                  {guide.number}. {isAr ? guide.nameAr : guide.nameEn}
                </button>
              );
            })}
          </div>
          {activeGuide && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-400/30 text-[11px] font-bold text-sky-300">
              <Camera className="w-3 h-3" />
              {isAr ? activeGuide.cameraBadgeAr : activeGuide.cameraBadgeEn}
            </span>
          )}
        </div>

        {/* MAIN SPLIT BODY: LEFT CAMERA + SKELETON | RIGHT ANALYTICS */}
        <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* LEFT PANEL */}
          <div className="lg:col-span-7 space-y-4">
            <div className="relative aspect-video rounded-2xl overflow-hidden bg-slate-950 border border-white/15 shadow-inner flex items-center justify-center">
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
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={verifiedMobileStreamUrl}
                    alt="Mobile Camera Live Stream"
                    className="w-full h-full object-cover"
                  />
                )}
              <canvas ref={canvasRef} className="hidden" />

              {/* Real MediaPipe Skeleton Overlay (Green = OK, Red = Technique Warning) */}
              {isTracking && latestUpdate?.overlay_landmarks && (
                <SkeletonOverlayCanvas
                  landmarks={latestUpdate.overlay_landmarks}
                  jointAngles={jointAngles}
                  hasTechniqueWarning={Boolean(latestUpdate.has_technique_warning)}
                />
              )}

              {/* Idle / Loading Overlay */}
              {!(status === 'tracking' || status === 'connecting' || status === 'finalizing') && (
                <div className="text-center p-6 space-y-2 text-slate-400">
                  {isBusy ? (
                    <>
                      <Loader2 className="w-9 h-9 text-raha-gold-400 animate-spin mx-auto" />
                      <p className="text-xs font-semibold text-slate-200">
                        {status === 'testing_mobile_camera' &&
                          (isAr ? 'جاري فحص بث IP Webcam...' : 'Testing IP Webcam stream...')}
                        {status === 'initializing' &&
                          (isAr ? 'جاري التحقق من التمرين الموصوف...' : 'Authorizing assigned prescription...')}
                        {status === 'requesting_camera' &&
                          (isAr ? 'يرجى السماح بالوصول للكاميرا...' : 'Requesting camera permission...')}
                        {status === 'saving' &&
                          (isAr ? 'جاري حفظ الجلسة...' : 'Saving session to your medical record...')}
                      </p>
                    </>
                  ) : (
                    <>
                      <Camera className="w-10 h-10 mx-auto opacity-60" />
                      <p className="text-xs">
                        {isAr
                          ? 'اختر بدء كاميرا الهاتف أو كاميرا الجهاز للبدء.'
                          : 'Click Start Mobile Camera AI or Laptop Camera to begin.'}
                      </p>
                    </>
                  )}
                </div>
              )}

              {/* Top-left LIVE + Confidence HUD */}
              {isTracking && (
                <div className="absolute top-3 start-3 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/80 border border-white/15 text-[11px] font-bold text-white">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    LIVE • {framesSent}f
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-950/80 border text-[11px] font-bold ${
                      confidencePct >= 65
                        ? 'border-emerald-500/40 text-emerald-300'
                        : 'border-amber-500/40 text-amber-300'
                    }`}
                  >
                    {isAr ? 'الثقة:' : 'Confidence:'} {confidencePct}%
                  </span>
                </div>
              )}

              {/* Out-of-Frame / Low-Visibility Alert */}
              {isTracking && outOfFrameWarning && (
                <div className="absolute top-3 end-3 px-3 py-1.5 rounded-xl bg-amber-500/90 text-slate-950 text-[11px] font-extrabold flex items-center gap-1.5 shadow-lg">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تأكد من ظهور جسمك بالكامل داخل الإطار' : 'Step fully into frame'}</span>
                </div>
              )}

              {/* Camera Positioning Guidance */}
              {latestUpdate?.camera_positioning_instructions && isTracking && (
                <div className="absolute bottom-3 start-3 end-3 px-3 py-2 rounded-xl bg-slate-950/75 backdrop-blur-md border border-white/10 text-[11px] text-slate-200 flex items-center gap-2">
                  <Info className="w-3.5 h-3.5 text-raha-gold-400 shrink-0" />
                  <span className="truncate">{latestUpdate.camera_positioning_instructions}</span>
                </div>
              )}
            </div>

            {/* Action Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {!isTracking && !isBusy && (
                  <>
                    <button
                      type="button"
                      onClick={openMobileIpModal}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-raha-gold-600 to-amber-500 hover:from-raha-gold-500 hover:to-amber-400 text-slate-950 shadow-lg shadow-amber-500/20 transition-all"
                    >
                      <Smartphone className="w-4 h-4" />
                      <span>{isAr ? 'بدء كاميرا الهاتف AI' : 'Start Mobile Camera AI'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleStartTracking('laptop')}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/15 text-white border border-white/15 transition-colors"
                    >
                      <Laptop className="w-4 h-4 text-raha-gold-400" />
                      <span>{isAr ? 'كاميرا الجهاز' : 'Laptop Camera'}</span>
                    </button>
                  </>
                )}

                {isTracking && (
                  <>
                    <button
                      type="button"
                      onClick={handleFinishSession}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/20 transition-all"
                    >
                      <Activity className="w-4 h-4" />
                      <span>{isAr ? 'إنهاء وحفظ الجلسة' : 'Complete & Save Session'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleStopWithoutSaving}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/15 text-slate-200 border border-white/15 transition-colors"
                    >
                      <StopCircle className="w-4 h-4 text-red-400" />
                      <span>{isAr ? 'إيقاف' : 'Stop'}</span>
                    </button>
                  </>
                )}

                {isBusy && (
                  <button
                    type="button"
                    onClick={handleStopWithoutSaving}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-white/10 text-slate-200 border border-white/15"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إلغاء' : 'Cancel'}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>{isAr ? 'لا يتم تسجيل أو حفظ أي فيديو' : 'Zero video recorded or stored'}</span>
              </div>
            </div>

            {/* Inline Reference Visual Guide (e.g. Elbow Extension image + setup instructions) */}
            {activeGuide && (
              <div className="p-3 rounded-2xl bg-white/5 border border-white/10 flex flex-col sm:flex-row items-center gap-3 text-xs">
                {activeGuide.referenceImageUrl && (
                  <div className="w-40 shrink-0 rounded-xl overflow-hidden border border-white/15 bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={activeGuide.referenceImageUrl}
                      alt={isAr ? activeGuide.nameAr : activeGuide.nameEn}
                      className="w-full h-auto object-contain"
                    />
                  </div>
                )}
                <div className="space-y-1 text-[11px] text-slate-300">
                  <div className="font-bold text-white flex flex-wrap items-center gap-2">
                    <span>
                      {activeGuide.number}. {isAr ? activeGuide.nameAr : activeGuide.nameEn}
                    </span>
                    <span className="text-raha-gold-300 font-mono text-[10px]">
                      {isAr ? activeGuide.targetSummaryAr : activeGuide.targetSummaryEn}
                    </span>
                  </div>
                  <p className="text-slate-400">
                    {isAr ? activeGuide.setupAr : activeGuide.setupEn}
                  </p>
                  <p>
                    <strong className="text-slate-200">{isAr ? 'البداية:' : 'Start:'}</strong>{' '}
                    {isAr ? activeGuide.stepsAr.start : activeGuide.stepsEn.start}
                  </p>
                </div>
              </div>
            )}

            {/* Development-Only Live CV Diagnostics Panel */}
            {process.env.NODE_ENV === 'development' && showDiagnostics && (
              <div className="p-3 rounded-2xl bg-slate-950/90 border border-sky-500/40 font-mono text-[11px] text-slate-300 space-y-1">
                <div className="text-sky-400 font-bold uppercase tracking-wider">
                  Live CV Diagnostics (Dev Only)
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
                  <div>
                    <span className="text-slate-500">exercise_id:</span>{' '}
                    {latestUpdate?.diagnostics?.exercise_id || latestUpdate?.exercise_id || exercise.canonicalExerciseId || '--'}
                  </div>
                  <div>
                    <span className="text-slate-500">side:</span>{' '}
                    {latestUpdate?.diagnostics?.selected_side || side}
                  </div>
                  <div>
                    <span className="text-slate-500">phase:</span>{' '}
                    <span className="text-amber-300 font-bold">{currentPhase}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">status:</span>{' '}
                    {latestUpdate?.diagnostics?.analyzer_status || (isTracking ? 'waiting' : status)}
                  </div>
                  <div>
                    <span className="text-slate-500">confidence:</span>{' '}
                    {confidencePct}%
                  </div>
                  <div>
                    <span className="text-slate-500">reps:</span>{' '}
                    {validReps} valid / {invalidReps} invalid
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">angles:</span>{' '}
                  {Object.keys(jointAngles).length > 0
                    ? Object.entries(jointAngles)
                        .map(([k, v]) => `${k}=${v.toFixed(1)}°`)
                        .join(', ')
                    : 'none'}
                </div>
                {latestUpdate?.diagnostics?.blocking_condition !== undefined && (
                  <div className="pt-1 mt-1 border-t border-sky-500/20 space-y-0.5">
                    <div>
                      <span className="text-slate-500">raw L/R elbow:</span>{' '}
                      {latestUpdate.diagnostics.raw_left_elbow != null ? `${latestUpdate.diagnostics.raw_left_elbow.toFixed(1)}°` : '--'} /{' '}
                      {latestUpdate.diagnostics.raw_right_elbow != null ? `${latestUpdate.diagnostics.raw_right_elbow.toFixed(1)}°` : '--'}
                      {' · '}
                      <span className="text-slate-500">smooth L/R:</span>{' '}
                      {latestUpdate.diagnostics.smoothed_left_elbow != null ? `${latestUpdate.diagnostics.smoothed_left_elbow.toFixed(1)}°` : '--'} /{' '}
                      {latestUpdate.diagnostics.smoothed_right_elbow != null ? `${latestUpdate.diagnostics.smoothed_right_elbow.toFixed(1)}°` : '--'}
                    </div>
                    <div>
                      <span className="text-slate-500">sh_elev:</span>{' '}
                      {latestUpdate.diagnostics.shoulder_elevation != null ? `${latestUpdate.diagnostics.shoulder_elevation.toFixed(1)}°` : '--'}
                      {' · '}
                      <span className="text-slate-500">torso_lean:</span>{' '}
                      {latestUpdate.diagnostics.torso_lean != null ? `${latestUpdate.diagnostics.torso_lean.toFixed(1)}°` : '--'}
                      {' · '}
                      <span className="text-slate-500">prev→phase:</span>{' '}
                      {latestUpdate.diagnostics.previous_phase || '--'}→{latestUpdate.diagnostics.phase || currentPhase}
                    </div>
                    {latestUpdate.diagnostics.landmark_visibility && (
                      <div>
                        <span className="text-slate-500">vis (sh/el/wr/hp):</span>{' '}
                        {latestUpdate.diagnostics.landmark_visibility.shoulder ?? '--'} /{' '}
                        {latestUpdate.diagnostics.landmark_visibility.elbow ?? '--'} /{' '}
                        {latestUpdate.diagnostics.landmark_visibility.wrist ?? '--'} /{' '}
                        {latestUpdate.diagnostics.landmark_visibility.hip ?? '--'}
                      </div>
                    )}
                    <div>
                      <span className="text-slate-500">blocking:</span>{' '}
                      <span className="text-amber-300">
                        {latestUpdate.diagnostics.blocking_condition || 'none'}
                      </span>
                    </div>
                  </div>
                )}
                {latestUpdate?.diagnostics?.last_transition_reason && (
                  <div>
                    <span className="text-slate-500">transition:</span>{' '}
                    <span className="text-emerald-300">
                      {latestUpdate.diagnostics.last_transition_reason}
                    </span>
                  </div>
                )}
                {latestUpdate?.diagnostics?.rejection_reason && (
                  <div>
                    <span className="text-slate-500">rejected:</span>{' '}
                    <span className="text-red-300">
                      {latestUpdate.diagnostics.rejection_reason}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Error Alert */}
            {errorMessage && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-red-500/15 border border-red-500/40 text-xs text-red-200">
                {errorMessage.includes('127.0.0.1') || errorMessage.includes('8001') || errorMessage.includes('ECONNREFUSED') ? (
                  <WifiOff className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                )}
                <span>{errorMessage}</span>
              </div>
            )}
          </div>

          {/* RIGHT PANEL: SECTIONS A – G */}
          <div className="lg:col-span-5 space-y-3.5">
            {/* G. FINAL SESSION SUMMARY (shown prominently when completed & saved) */}
            {finalSummary && status === 'saved' ? (
              <div className="p-5 rounded-2xl bg-gradient-to-b from-emerald-500/15 to-slate-900 border border-emerald-500/40 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
                    <Award className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-white">
                      {isAr ? 'ملخص جلسة التمرين' : 'Session Summary'}
                    </h3>
                    <p className="text-[11px] text-emerald-300 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {isAr ? 'تم الحفظ — بانتظار مراجعة الأخصائي' : 'Saved — Pending Physiotherapist Review'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-center">
                  <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                    <div className="text-[10px] text-slate-400">{isAr ? 'صحيحة / إجمالي' : 'Valid / Total'}</div>
                    <div className="text-lg font-black text-emerald-400 font-mono">
                      {finalSummary.repetition_summary?.valid_repetitions ?? validReps} /{' '}
                      {finalSummary.repetition_summary?.total_repetitions ?? totalReps}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                    <div className="text-[10px] text-slate-400">{isAr ? 'متوسط ROM' : 'Avg ROM'}</div>
                    <div className="text-lg font-black text-raha-gold-400 font-mono">
                      {finalSummary.rom_summary?.average_rom != null
                        ? `${Math.round(finalSummary.rom_summary.average_rom)}°`
                        : '--'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                    <div className="text-[10px] text-slate-400">{isAr ? 'درجة الأداء' : 'Form Score'}</div>
                    <div className="text-lg font-black text-sky-400 font-mono">
                      {finalSummary.form_score != null ? `${Math.round(finalSummary.form_score)}%` : '--'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                    <div className="text-[10px] text-slate-400">{isAr ? 'المدة' : 'Duration'}</div>
                    <div className="text-sm font-bold text-white font-mono">
                      {Math.round(finalSummary.duration_sec || 0)}s
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                    <div className="text-[10px] text-slate-400">{isAr ? 'الثبات' : 'Consistency'}</div>
                    <div className="text-sm font-bold text-white uppercase">
                      {finalSummary.movement_quality?.movement_consistency ?? 'fair'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                    <div className="text-[10px] text-slate-400">{isAr ? 'غير مكتملة' : 'Invalid'}</div>
                    <div className="text-sm font-bold text-amber-300 font-mono">
                      {finalSummary.repetition_summary?.invalid_repetitions ?? invalidReps}
                    </div>
                  </div>
                </div>

                {finalSummary.left_repetitions != null && finalSummary.right_repetitions != null && (
                  <div className="flex items-center justify-around p-2.5 rounded-xl bg-white/5 border border-white/10 text-xs">
                    <span>
                      {isAr ? 'اليسار:' : 'Left:'}{' '}
                      <strong className="text-white font-mono">{finalSummary.left_repetitions}</strong>
                    </span>
                    <span>
                      {isAr ? 'اليمين:' : 'Right:'}{' '}
                      <strong className="text-white font-mono">{finalSummary.right_repetitions}</strong>
                    </span>
                  </div>
                )}

                {finalSummary.improvement_suggestions && finalSummary.improvement_suggestions.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-950/60 border border-white/10 space-y-1 text-xs">
                    <div className="font-bold text-raha-gold-300">
                      {isAr ? 'مقترحات التحسين:' : 'Improvement Suggestions:'}
                    </div>
                    {finalSummary.improvement_suggestions.map((s, idx) => (
                      <p key={idx} className="text-slate-300">• {s}</p>
                    ))}
                  </div>
                )}

                <p className="text-[10px] text-slate-400 leading-relaxed">
                  {isAr
                    ? 'ملاحظة: جميع القياسات تقديرية (2D CV) ومؤقتة لحين مراجعة أخصائي العلاج الطبيعي، ولا تمثل تشخيصاً طبياً.'
                    : 'Note: All metrics are provisional 2D CV estimates pending physiotherapist review and are not a medical diagnosis.'}
                </p>
              </div>
            ) : (
              <>
                {/* A. REPETITION COUNTER */}
                <div className="p-4 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {isAr ? 'عداد التكرارات الصحيحة' : 'Repetition Counter'}
                    </div>
                    <div className="text-4xl font-black font-mono tracking-tight text-white mt-1">
                      <span className="text-emerald-400">
                        {String(validReps).padStart(2, '0')}
                      </span>
                      <span className="text-slate-500 text-2xl"> / {String(targetReps).padStart(2, '0')}</span>
                    </div>
                    {latestUpdate?.left_repetitions != null && latestUpdate?.right_repetitions != null && (
                      <div className="flex items-center gap-3 mt-1.5 text-[11px] text-slate-300 font-mono">
                        <span>L: <strong className="text-sky-300">{latestUpdate.left_repetitions}</strong></span>
                        <span>R: <strong className="text-amber-300">{latestUpdate.right_repetitions}</strong></span>
                      </div>
                    )}
                  </div>

                  {/* F. SESSION PROGRESS RING/STATS */}
                  <div className="text-end space-y-1">
                    <div className="text-2xl font-black text-raha-gold-400 font-mono">{completionPct}%</div>
                    <div className="text-[10px] text-slate-400">
                      {isAr ? 'إجمالي:' : 'Total:'} <strong className="text-white">{totalReps}</strong> •{' '}
                      {isAr ? 'غير مكتمل:' : 'Invalid:'}{' '}
                      <strong className="text-amber-300">{invalidReps}</strong>
                    </div>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-raha-gold-500 to-emerald-400 transition-all duration-300"
                    style={{ width: `${completionPct}%` }}
                  />
                </div>

                {/* D. MOVEMENT PHASE */}
                <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {isAr ? 'مرحلة الحركة' : 'Movement Phase'}
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {PHASE_STEPS.map((step) => {
                      const active = currentPhase === step;
                      return (
                        <div
                          key={step}
                          className={`py-1.5 rounded-lg text-center text-[10px] font-extrabold transition-all ${
                            active
                              ? 'bg-raha-gold-500 text-slate-950 shadow shadow-amber-500/30'
                              : 'bg-white/5 text-slate-400'
                          }`}
                        >
                          {step}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* B. JOINT ANGLES */}
                <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {isAr ? 'زوايا المفاصل والمدى المستهدف' : 'Joint Angles & Target Ranges'}
                  </div>
                  {Object.keys(jointAngles).length > 0 ? (
                    <div className="grid grid-cols-2 gap-2">
                      {Object.entries(jointAngles).map(([key, val]) => {
                        const targetStr = formatTargetRange(latestUpdate?.target_ranges?.[key]);
                        return (
                          <div
                            key={key}
                            className="p-2.5 rounded-xl bg-slate-950/60 border border-white/10 flex items-center justify-between"
                          >
                            <div>
                              <div className="text-[10px] text-slate-400">{formatAngleLabel(key, isAr)}</div>
                              {targetStr && (
                                <div className="text-[10px] text-slate-500">
                                  {isAr ? 'هدف:' : 'Target:'} {targetStr}
                                </div>
                              )}
                            </div>
                            <span className="text-base font-black font-mono text-raha-gold-400">
                              {Math.round(val)}°
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500 py-1">
                      {isAr ? 'بانتظار قراءة زوايا المفاصل...' : 'Waiting for live joint angle readings...'}
                    </div>
                  )}
                </div>

                {/* C. FORM ACCURACY */}
                <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {isAr ? 'دقة الأداء الحركي' : 'Form Accuracy (Provisional)'}
                    </span>
                    <span className="text-base font-black font-mono text-sky-400">
                      {formScore != null ? `${Math.round(formScore)}%` : '--'}
                    </span>
                  </div>
                  {Object.keys(formBreakdown).length > 0 && (
                    <div className="grid grid-cols-4 gap-1.5 text-center text-[10px]">
                      {(['alignment', 'rom', 'smoothness', 'consistency'] as const).map((k) => (
                        <div key={k} className="p-1.5 rounded-lg bg-slate-950/60 border border-white/10">
                          <div className="text-slate-400 capitalize">{k}</div>
                          <div className="font-bold text-white font-mono">
                            {formBreakdown[k] != null ? `${Math.round(formBreakdown[k])}%` : '--'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-[10px] text-slate-500">
                    {isAr
                      ? 'الحساب: الاستقامة 30% + المدى الحركي 30% + السلاسة 20% + الثبات 20% (تقدير 2D CV غير تشخيصي).'
                      : 'Formula: Alignment 30% + ROM 30% + Smoothness 20% + Consistency 20% (non-diagnostic 2D CV estimate).'}
                  </p>
                </div>

                {/* E. LIVE AI FEEDBACK */}
                <div
                  className={`p-3.5 rounded-2xl border space-y-1.5 ${
                    latestUpdate?.has_technique_warning
                      ? 'bg-red-500/15 border-red-500/40 text-red-100'
                      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-100'
                  }`}
                >
                  <div className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                    {latestUpdate?.has_technique_warning ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    <span>{isAr ? 'التوجيه الذكي المباشر' : 'Live AI Feedback'}</span>
                  </div>
                  {(latestUpdate?.feedback_messages && latestUpdate.feedback_messages.length > 0
                    ? latestUpdate.feedback_messages
                    : [
                        isAr
                          ? 'ابدأ الحركة ببطء وثبات داخل إطار الكاميرا.'
                          : 'Begin moving smoothly within the camera frame.',
                      ]
                  )
                    .slice(0, 2)
                    .map((msg, i) => (
                      <p key={i} className="text-xs font-semibold">
                        • {msg}
                      </p>
                    ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Camera IP Prompt Modal (Requested Fresh Every Time) */}
      {mobilePrompt.isOpen && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="connect-phone-camera-title"
        >
          <form
            onSubmit={handleConnectMobileCamera}
            className="w-full max-w-md rounded-3xl bg-slate-900/95 border border-white/15 shadow-2xl p-6 space-y-5 text-white"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-raha-gold-500 to-amber-600 flex items-center justify-center shadow-lg shadow-amber-500/20 shrink-0">
                  <Smartphone className="w-5 h-5 text-slate-950" />
                </div>
                <div>
                  <h3
                    id="connect-phone-camera-title"
                    className="text-base font-extrabold tracking-tight text-white"
                  >
                    {isAr ? 'ربط كاميرا الهاتف' : 'Connect Your Phone Camera'}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isAr
                      ? 'أدخل عنوان IP الظاهر في تطبيق IP Webcam على هاتفك.'
                      : 'Enter the IP address displayed in your IP Webcam application.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={mobilePrompt.isTesting}
                onClick={handleCancelMobileIpModal}
                className="p-1.5 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 text-slate-300 disabled:opacity-40 transition-colors"
                aria-label={isAr ? 'إلغاء' : 'Cancel'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="mobile-camera-ip-input"
                className="block text-xs font-bold text-slate-300"
              >
                {isAr ? 'عنوان IP كاميرا الهاتف' : 'Phone Camera IP Address'}
              </label>
              <input
                id="mobile-camera-ip-input"
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                autoFocus
                disabled={mobilePrompt.isTesting}
                value={mobilePrompt.ipInput}
                onChange={(e) =>
                  setMobilePrompt((prev) => ({
                    ...prev,
                    ipInput: e.target.value,
                    error: null,
                  }))
                }
                placeholder={DEFAULT_MOBILE_CAMERA_HOST}
                className="w-full px-4 py-3 rounded-2xl border border-white/15 bg-slate-950/90 font-mono text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-raha-gold-400 focus:ring-2 focus:ring-raha-gold-500/20 disabled:opacity-50"
              />

              {(() => {
                const trimmed = mobilePrompt.ipInput.trim();
                if (!trimmed) return null;
                const preview = validateMobileCameraUrl(trimmed);
                if (!preview.valid || !preview.normalizedUrl) return null;
                return (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-mono text-emerald-200 break-all">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>{preview.normalizedUrl}</span>
                  </div>
                );
              })()}
            </div>

            {mobilePrompt.error && (
              <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-red-500/15 border border-red-500/40 text-xs text-red-200">
                <WifiOff className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span className="break-words">{mobilePrompt.error}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={mobilePrompt.isTesting}
                onClick={handleCancelMobileIpModal}
                className="px-4 py-2.5 rounded-xl text-xs font-bold border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-40 transition-colors"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={mobilePrompt.isTesting}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-raha-gold-600 to-amber-500 hover:from-raha-gold-500 hover:to-amber-400 text-slate-950 shadow-lg shadow-amber-500/20 disabled:opacity-60 transition-all"
              >
                {mobilePrompt.isTesting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{isAr ? 'جاري فحص الاتصال...' : 'Testing Camera...'}</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    <span>{isAr ? 'ربط الكاميرا' : 'Connect Camera'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
