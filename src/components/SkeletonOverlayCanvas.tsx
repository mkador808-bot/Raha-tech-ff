'use client';

import React, { useEffect, useRef } from 'react';

export interface OverlayLandmark {
  x: number;
  y: number;
  visibility: number;
}

interface SkeletonOverlayCanvasProps {
  landmarks: Record<string, OverlayLandmark>;
  jointAngles?: Record<string, number>;
  hasTechniqueWarning: boolean;
  minVisibility?: number;
}

const SKELETON_EDGES: ReadonlyArray<[string, string]> = [
  ['left_shoulder', 'right_shoulder'],
  ['left_shoulder', 'left_elbow'],
  ['left_elbow', 'left_wrist'],
  ['right_shoulder', 'right_elbow'],
  ['right_elbow', 'right_wrist'],
  ['left_shoulder', 'left_hip'],
  ['right_shoulder', 'right_hip'],
  ['left_hip', 'right_hip'],
  ['left_hip', 'left_knee'],
  ['left_knee', 'left_ankle'],
  ['right_hip', 'right_knee'],
  ['right_knee', 'right_ankle'],
];

const ANGLE_LABEL_ANCHORS: ReadonlyArray<{
  key: string;
  landmark: string;
  altLandmark?: string;
  label: string;
}> = [
  { key: 'elbow', landmark: 'right_elbow', altLandmark: 'left_elbow', label: 'Elbow' },
  { key: 'knee', landmark: 'right_knee', altLandmark: 'left_knee', label: 'Knee' },
  { key: 'hip', landmark: 'right_hip', altLandmark: 'left_hip', label: 'Hip' },
  { key: 'shoulder', landmark: 'right_shoulder', altLandmark: 'left_shoulder', label: 'Shoulder' },
  { key: 'ankle', landmark: 'right_ankle', altLandmark: 'left_ankle', label: 'Ankle' },
  { key: 'shoulder_elevation', landmark: 'right_shoulder', altLandmark: 'left_shoulder', label: 'Sh Elev' },
  { key: 'back_alignment', landmark: 'right_hip', altLandmark: 'left_hip', label: 'Back' },
  { key: 'left_shoulder', landmark: 'left_shoulder', label: 'L Sh' },
  { key: 'right_shoulder', landmark: 'right_shoulder', label: 'R Sh' },
  { key: 'left_elbow', landmark: 'left_elbow', label: 'L Elb' },
  { key: 'right_elbow', landmark: 'right_elbow', label: 'R Elb' },
  { key: 'left_hip', landmark: 'left_hip', label: 'L Hip' },
  { key: 'right_hip', landmark: 'right_hip', label: 'R Hip' },
];

export default function SkeletonOverlayCanvas({
  landmarks,
  jointAngles = {},
  hasTechniqueWarning,
  minVisibility = 0.5,
}: SkeletonOverlayCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (!landmarks || Object.keys(landmarks).length === 0) return;

    const strokeColor = hasTechniqueWarning ? '#EF4444' : '#10B981';
    const glowColor = hasTechniqueWarning ? 'rgba(239, 68, 68, 0.55)' : 'rgba(16, 185, 129, 0.55)';

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = strokeColor;
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 8;

    // Draw bones
    for (const [fromKey, toKey] of SKELETON_EDGES) {
      const a = landmarks[fromKey];
      const b = landmarks[toKey];
      if (!a || !b || a.visibility < minVisibility || b.visibility < minVisibility) continue;
      ctx.beginPath();
      ctx.moveTo(a.x * w, a.y * h);
      ctx.lineTo(b.x * w, b.y * h);
      ctx.stroke();
    }

    // Draw joint nodes
    ctx.shadowBlur = 4;
    for (const lm of Object.values(landmarks)) {
      if (lm.visibility < minVisibility) continue;
      ctx.beginPath();
      ctx.arc(lm.x * w, lm.y * h, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = strokeColor;
      ctx.stroke();
    }

    // Draw floating joint angle badges
    ctx.shadowBlur = 0;
    ctx.font = 'bold 12px ui-monospace, SFMono-Regular, monospace';
    for (const anchor of ANGLE_LABEL_ANCHORS) {
      const angle = jointAngles[anchor.key];
      if (angle === undefined || !Number.isFinite(angle)) continue;
      const primaryLm = landmarks[anchor.landmark];
      const altLm = anchor.altLandmark ? landmarks[anchor.altLandmark] : undefined;
      const lm =
        primaryLm && altLm
          ? altLm.visibility > primaryLm.visibility
            ? altLm
            : primaryLm
          : primaryLm || altLm;
      if (!lm || lm.visibility < minVisibility) continue;

      const text = `${Math.round(angle)}°`;
      const x = Math.min(w - 54, Math.max(8, lm.x * w + 10));
      const y = Math.min(h - 14, Math.max(20, lm.y * h - 10));
      const metrics = ctx.measureText(text);
      const padX = 6;
      const boxW = metrics.width + padX * 2;
      const boxH = 20;

      ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
      ctx.beginPath();
      ctx.roundRect(x, y - 14, boxW, boxH, 6);
      ctx.fill();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(text, x + padX, y);
    }

    ctx.restore();
  }, [landmarks, jointAngles, hasTechniqueWarning, minVisibility]);

  return (
    <canvas
      ref={canvasRef}
      width={640}
      height={480}
      className="pointer-events-none absolute inset-0 w-full h-full object-cover"
    />
  );
}
