/**
 * Raha تك - Computer Vision & Movement Analysis Architecture Foundation
 * Prepares integration boundaries for Phase 2:
 * - Camera-based Pose Detection (MediaPipe / TensorFlow.js)
 * - Joint 3D Vector Angle Computation
 * - Range of Motion (ROM) Continuous Calculation
 * - Repetition Evaluation State Machine
 * - Smart Pain Guard Early Detection
 */

export interface PoseLandmark {
  x: number; // Normalized 0..1
  y: number; // Normalized 0..1
  z: number; // Depth estimation
  visibility?: number;
}

export type JointType =
  | 'knee_left'
  | 'knee_right'
  | 'hip_left'
  | 'hip_right'
  | 'shoulder_left'
  | 'shoulder_right'
  | 'elbow_left'
  | 'elbow_right'
  | 'lumbar_spine';

export interface JointAngleMeasurement {
  joint: JointType;
  currentAngle: number;
  targetAngle: number;
  minAngleAchieved: number;
  maxAngleAchieved: number;
  isTargetReached: boolean;
  timestamp: number;
}

export interface RepetitionState {
  stage: 'idle' | 'eccentric' | 'inflection_peak' | 'concentric' | 'completed';
  completedCount: number;
  targetCount: number;
  lastRepQualityScore: number; // 0..100
  faultDetected?: string;
}

/**
 * Calculates angle between three 2D/3D points (A-B-C where B is the vertex joint)
 */
export function calculateJointAngle(
  pointA: PoseLandmark,
  pointB: PoseLandmark,
  pointC: PoseLandmark
): number {
  const radians =
    Math.atan2(pointC.y - pointB.y, pointC.x - pointB.x) -
    Math.atan2(pointA.y - pointB.y, pointA.x - pointB.x);
  let angle = Math.abs((radians * 180.0) / Math.PI);
  if (angle > 180.0) {
    angle = 360 - angle;
  }
  return Math.round(angle);
}

/**
 * Evaluates repetition movement quality and ROM compliance
 */
export function evaluateRepetitionQuality(
  measuredAngle: number,
  targetAngle: number,
  toleranceDeg: number = 8
): { isValid: boolean; defect?: string } {
  const diff = Math.abs(measuredAngle - targetAngle);
  if (diff <= toleranceDeg) {
    return { isValid: true };
  }
  if (measuredAngle < targetAngle - toleranceDeg) {
    return {
      isValid: false,
      defect: 'Incomplete movement range (Under-extension / Under-flexion)',
    };
  }
  return {
    isValid: false,
    defect: 'Excessive hyperextension beyond recommended therapeutic ROM',
  };
}

/**
 * Smart Pain Guard Trigger Evaluator
 * Detects velocity spikes, tremors, or verbal/reported pain and pauses execution
 */
export function evaluatePainGuardSafety(
  patientReportedPainLevel: number,
  movementInstabilityMetric: number
): { shouldHaltExercise: boolean; notifyDoctor: boolean; reason?: string } {
  if (patientReportedPainLevel >= 7) {
    return {
      shouldHaltExercise: true,
      notifyDoctor: true,
      reason: 'Acute pain threshold exceeded (>= 7/10)',
    };
  }
  if (movementInstabilityMetric > 0.85) {
    return {
      shouldHaltExercise: true,
      notifyDoctor: true,
      reason: 'Severe motor compensation or joint instability detected by CV',
    };
  }
  return {
    shouldHaltExercise: false,
    notifyDoctor: false,
  };
}
