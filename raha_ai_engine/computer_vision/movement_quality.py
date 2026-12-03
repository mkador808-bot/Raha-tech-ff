"""Configuration-driven Movement Quality Assessment (Phase 2E ONLY).

Evaluates measurable 2D kinematic quality indicators from pose landmarks,
estimated joint angles, ROM, and repetition summaries:
1. Estimated ROM and movement completion.
2. Movement smoothness (dimensionless angular acceleration / jerk roughness).
3. Configurable observable compensatory movement patterns (trunk lean, knee bend
   deviation, secondary joint drift).
4. Left/right bilateral symmetry comparison where applicable.
5. Repetition consistency across a session (ROM & duration variability).
6. Tracking quality, missing landmarks, low visibility, and camera-view suitability.

Clinical Safety & Scope Note (Phase 2E):
- All metrics are 2D computer-vision estimates (`ESTIMATED_2D_CV`), NOT medical
  diagnoses or clinically validated goniometric measurements.
- Built-in thresholds are provisional and configurable per patient.
- Real-time coaching feedback and clinical recommendations are intentionally
  excluded from this module.
"""

from __future__ import annotations

import math
from typing import Literal

import numpy as np
from pydantic import BaseModel, Field

from raha_ai_engine.computer_vision.coordinates import is_landmark_usable
from raha_ai_engine.computer_vision.joint_angle_calculator import (
    JointAngleCalculator,
    JointSide,
    SupportedJointName,
)
from raha_ai_engine.computer_vision.repetition_counter import RepetitionCounter
from raha_ai_engine.computer_vision.rom_analyzer import ROMAnalyzer
from raha_ai_engine.schemas.common import (
    BaseContract,
    CLINICAL_DISCLAIMER,
    DataProvenance,
    QualityGrade,
    SeverityLevel,
    WarningItem,
)
from raha_ai_engine.schemas.exercise import ExerciseConfig, JointAngleRule, MovementMode
from raha_ai_engine.schemas.movement import (
    CameraView,
    JointAngleMeasurement,
    LandmarkPoint,
    PoseFrameResult,
    ROMSummary,
    RepetitionSummary,
)

UNSUPPORTED_CAMERA_MESSAGE = "Movement evaluation unavailable with the current camera position."


class QualityMetricScore(BaseModel):
    """Structured score for an individual observable movement quality dimension."""

    metric_name: str
    score_0_to_100: float | None = Field(default=None, ge=0.0, le=100.0)
    grade: QualityGrade = QualityGrade.UNRELIABLE
    raw_value: float | None = None
    unit: str | None = None
    is_available: bool = False
    note: str = ""
    provenance: DataProvenance = Field(default=DataProvenance.ESTIMATED_2D_CV)


class MovementQualityReport(BaseContract):
    """Structured Phase 2E movement quality output (estimates only, no feedback)."""

    exercise_id: str
    exercise_name: str
    config_version: str
    side: Literal["left", "right", "bilateral"] = "right"
    camera_view_used: CameraView = CameraView.UNKNOWN
    camera_view_supported: bool = False
    evaluation_reliable: bool = False
    unavailability_reason: str | None = None
    thresholds_are_provisional: bool = True
    provenance: DataProvenance = Field(default=DataProvenance.ESTIMATED_2D_CV)

    total_frames: int = 0
    valid_frames: int = 0
    valid_frame_ratio: float = Field(default=0.0, ge=0.0, le=1.0)
    average_confidence: float = Field(default=0.0, ge=0.0, le=1.0)

    rom_summary: ROMSummary
    repetition_summary: RepetitionSummary
    metrics: dict[str, QualityMetricScore] = Field(default_factory=dict)
    overall_grade: QualityGrade = QualityGrade.UNRELIABLE
    detected_issues: list[str] = Field(default_factory=list)
    warnings: list[WarningItem] = Field(default_factory=list)
    disclaimer: str = CLINICAL_DISCLAIMER


def _score_to_grade(score: float | None) -> QualityGrade:
    if score is None:
        return QualityGrade.UNRELIABLE
    if score >= 80.0:
        return QualityGrade.GOOD
    if score >= 60.0:
        return QualityGrade.FAIR
    return QualityGrade.POOR


def _is_camera_view_supported(
    detected_view: CameraView, required_views: list[CameraView]
) -> bool:
    if detected_view in required_views:
        return True
    if CameraView.SIDE_EITHER in required_views and detected_view in {
        CameraView.SIDE_LEFT,
        CameraView.SIDE_RIGHT,
    }:
        return True
    return False


def _compute_trunk_lean_degrees(
    landmarks: dict[str, LandmarkPoint],
    *,
    side: JointSide,
    min_visibility: float,
) -> float | None:
    """Compute heuristic 2D angle of torso axis relative to vertical `(0, -1)`."""
    l_sh, r_sh = landmarks.get("left_shoulder"), landmarks.get("right_shoulder")
    l_hp, r_hp = landmarks.get("left_hip"), landmarks.get("right_hip")

    if (
        is_landmark_usable(l_sh, min_visibility=min_visibility)
        and is_landmark_usable(r_sh, min_visibility=min_visibility)
        and is_landmark_usable(l_hp, min_visibility=min_visibility)
        and is_landmark_usable(r_hp, min_visibility=min_visibility)
    ):
        assert l_sh and r_sh and l_hp and r_hp
        sx, sy = 0.5 * (l_sh.x + r_sh.x), 0.5 * (l_sh.y + r_sh.y)
        hx, hy = 0.5 * (l_hp.x + r_hp.x), 0.5 * (l_hp.y + r_hp.y)
    else:
        sh = landmarks.get(f"{side}_shoulder")
        hp = landmarks.get(f"{side}_hip")
        if not (
            is_landmark_usable(sh, min_visibility=min_visibility)
            and is_landmark_usable(hp, min_visibility=min_visibility)
        ):
            return None
        assert sh and hp
        sx, sy, hx, hy = sh.x, sh.y, hp.x, hp.y

    dx, dy = sx - hx, sy - hy
    norm = math.hypot(dx, dy)
    if norm < 1e-6:
        return None
    # Vertical upward vector in image coordinates is (0, -1)
    cos_val = max(-1.0, min(1.0, (-dy) / norm))
    return round(math.degrees(math.acos(cos_val)), 2)


def _compute_smoothness_score(
    timestamps: list[float], angles: list[float]
) -> QualityMetricScore:
    """Estimate angular movement smoothness from second-difference roughness."""
    if len(angles) < 5:
        return QualityMetricScore(
            metric_name="movement_smoothness",
            score_0_to_100=None,
            grade=QualityGrade.UNRELIABLE,
            is_available=False,
            note="Insufficient valid angle samples (< 5) to estimate smoothness.",
        )

    arr = np.asarray(angles, dtype=np.float64)
    angle_span = float(np.max(arr) - np.min(arr))
    if angle_span < 1.0:
        # Static / stationary hold is smooth if variance is tiny
        std_val = float(np.std(arr))
        score = round(max(0.0, min(100.0, 100.0 - std_val * 10.0)), 2)
        return QualityMetricScore(
            metric_name="movement_smoothness",
            score_0_to_100=score,
            grade=_score_to_grade(score),
            raw_value=round(std_val, 3),
            unit="deg_std",
            is_available=True,
            note="Estimated from angular stability during static/low-range movement.",
        )

    # Dimensionless normalized second-difference roughness
    second_diff = np.diff(arr, n=2)
    rms_accel = float(np.sqrt(np.mean(second_diff ** 2)))
    roughness_ratio = rms_accel / angle_span

    # Smooth ramps/sinusoids have roughness_ratio < 0.05; jerky oscillations > 0.25
    score = round(max(0.0, min(100.0, 100.0 * math.exp(-4.5 * roughness_ratio))), 2)
    return QualityMetricScore(
        metric_name="movement_smoothness",
        score_0_to_100=score,
        grade=_score_to_grade(score),
        raw_value=round(roughness_ratio, 4),
        unit="normalized_roughness",
        is_available=True,
        note="2D angular smoothness estimate (higher indicates smoother trajectory).",
    )


def _get_primary_rule(config: ExerciseConfig) -> JointAngleRule:
    for rule in config.joint_angle_rules:
        if rule.role == "primary":
            return rule
    return config.joint_angle_rules[0]


class MovementQualityAnalyzer:
    """Configuration-driven analyzer for observable 2D movement quality."""

    def __init__(
        self,
        config: ExerciseConfig,
        *,
        side: JointSide = "right",
        angle_calculator: JointAngleCalculator | None = None,
    ) -> None:
        self._config = config.model_copy(deep=True)
        self._side: JointSide = side
        self._primary_rule = _get_primary_rule(self._config)
        self._angle_calculator = angle_calculator or JointAngleCalculator(
            min_visibility=self._config.confidence_requirements
        )
        self._rom_analyzer = ROMAnalyzer(
            min_confidence=self._config.quality_rules.min_confidence,
            min_valid_ratio=self._config.quality_rules.min_valid_frame_ratio,
        )

    def evaluate_sequence(
        self,
        frames: list[PoseFrameResult],
        *,
        camera_view: CameraView | None = None,
        repetition_summary: RepetitionSummary | None = None,
        clinician_target_rom: float | None = None,
        image_width: int | None = None,
        image_height: int | None = None,
    ) -> MovementQualityReport:
        """Evaluate movement quality over a sequence of `PoseFrameResult` frames."""
        resolved_view = camera_view
        if resolved_view is None:
            detected_views = [
                f.estimated_camera_view
                for f in frames
                if f.estimated_camera_view != CameraView.UNKNOWN
            ]
            resolved_view = detected_views[0] if detected_views else CameraView.UNKNOWN

        side_label: Literal["left", "right", "bilateral"] = (
            "bilateral"
            if self._config.movement_mode == MovementMode.ALTERNATING_BILATERAL
            else self._side
        )

        # 1. Camera view validation — suspend evaluation if view is unsupported
        camera_supported = _is_camera_view_supported(
            resolved_view, self._config.required_camera_views
        )
        if not camera_supported:
            empty_rom = ROMSummary(
                joint=self._primary_rule.joint_name,
                side=side_label,
                target_rom=clinician_target_rom,
                measurement_quality=QualityGrade.UNRELIABLE,
                provenance=DataProvenance.ESTIMATED_2D_CV,
            )
            return MovementQualityReport(
                exercise_id=self._config.exercise_id,
                exercise_name=self._config.exercise_name,
                config_version=self._config.config_version,
                side=side_label,
                camera_view_used=resolved_view,
                camera_view_supported=False,
                evaluation_reliable=False,
                unavailability_reason=UNSUPPORTED_CAMERA_MESSAGE,
                thresholds_are_provisional=self._config.thresholds_are_provisional,
                total_frames=len(frames),
                valid_frames=0,
                valid_frame_ratio=0.0,
                average_confidence=0.0,
                rom_summary=empty_rom,
                repetition_summary=repetition_summary or RepetitionSummary(),
                metrics={},
                overall_grade=QualityGrade.UNRELIABLE,
                detected_issues=["unsupported_camera_view"],
                warnings=[
                    WarningItem(
                        code="UNSUPPORTED_CAMERA_VIEW",
                        message=UNSUPPORTED_CAMERA_MESSAGE,
                        severity=SeverityLevel.HIGH,
                        source=DataProvenance.ESTIMATED_2D_CV,
                    )
                ],
            )

        # 2. Extract primary & bilateral joint angles across frames
        primary_joint: SupportedJointName = self._primary_rule.joint_name  # type: ignore[assignment]
        primary_measurements: list[JointAngleMeasurement] = []
        left_measurements: list[JointAngleMeasurement] = []
        right_measurements: list[JointAngleMeasurement] = []
        valid_timestamps: list[float] = []
        valid_angles: list[float] = []
        frame_confidences: list[float] = []

        # Compensation tracking
        trunk_lean_violations = 0
        trunk_lean_samples = 0
        max_observed_trunk_lean = 0.0
        knee_bend_violations = 0
        knee_bend_samples = 0
        max_observed_knee_dev = 0.0

        # Optional repetition counting if caller didn't pass one
        rep_counter = (
            None
            if repetition_summary is not None
            else RepetitionCounter(
                self._config, side=self._side, angle_calculator=self._angle_calculator
            )
        )

        for frame in frames:
            if rep_counter is not None:
                rep_counter.process_pose_frame(
                    frame, image_width=image_width, image_height=image_height
                )

            if not frame.detected or not frame.landmarks:
                primary_measurements.append(
                    JointAngleMeasurement(
                        joint_name=primary_joint,
                        side=self._side,
                        angle_degrees=None,
                        timestamp_sec=frame.timestamp_sec,
                        confidence=0.0,
                        is_valid=False,
                        relevant_landmarks=[],
                        invalid_reason="Pose not detected in frame.",
                    )
                )
                continue

            frame_confidences.append(frame.overall_confidence)
            m_primary = self._angle_calculator.calculate_joint_angle(
                frame.landmarks,
                joint=primary_joint,
                side=self._side,
                timestamp_sec=frame.timestamp_sec,
                image_width=image_width,
                image_height=image_height,
            )
            primary_measurements.append(m_primary)
            if m_primary.is_valid and m_primary.angle_degrees is not None:
                valid_timestamps.append(frame.timestamp_sec)
                valid_angles.append(m_primary.angle_degrees)

            # Bilateral angle extraction when both sides are present
            m_left = self._angle_calculator.calculate_joint_angle(
                frame.landmarks,
                joint=primary_joint,
                side="left",
                timestamp_sec=frame.timestamp_sec,
                image_width=image_width,
                image_height=image_height,
            )
            m_right = self._angle_calculator.calculate_joint_angle(
                frame.landmarks,
                joint=primary_joint,
                side="right",
                timestamp_sec=frame.timestamp_sec,
                image_width=image_width,
                image_height=image_height,
            )
            if m_left.is_valid:
                left_measurements.append(m_left)
            if m_right.is_valid:
                right_measurements.append(m_right)

            # Compensation check 1: trunk lean
            if self._config.quality_rules.max_trunk_lean_degrees is not None:
                lean = _compute_trunk_lean_degrees(
                    frame.landmarks,
                    side=self._side,
                    min_visibility=self._config.confidence_requirements,
                )
                if lean is not None:
                    trunk_lean_samples += 1
                    max_observed_trunk_lean = max(max_observed_trunk_lean, lean)
                    if lean > self._config.quality_rules.max_trunk_lean_degrees:
                        trunk_lean_violations += 1

            # Compensation check 2: unintended knee bend deviation from straight (180 deg)
            if self._config.quality_rules.max_knee_bend_deviation_degrees is not None:
                m_knee = self._angle_calculator.calculate_joint_angle(
                    frame.landmarks,
                    joint="knee",
                    side=self._side,
                    timestamp_sec=frame.timestamp_sec,
                    image_width=image_width,
                    image_height=image_height,
                )
                if m_knee.is_valid and m_knee.angle_degrees is not None:
                    knee_bend_samples += 1
                    deviation = abs(180.0 - m_knee.angle_degrees)
                    max_observed_knee_dev = max(max_observed_knee_dev, deviation)
                    if deviation > self._config.quality_rules.max_knee_bend_deviation_degrees:
                        knee_bend_violations += 1

        rep_summary = (
            repetition_summary
            if repetition_summary is not None
            else (rep_counter.get_summary() if rep_counter is not None else RepetitionSummary())
        )

        # 3. Tracking quality & reliability gate
        total_frames = len(frames)
        valid_frames = len(valid_angles)
        valid_ratio = round(valid_frames / total_frames, 4) if total_frames > 0 else 0.0
        avg_conf = (
            round(sum(frame_confidences) / len(frame_confidences), 4)
            if frame_confidences
            else 0.0
        )

        rom_summary = self._rom_analyzer.analyze(
            primary_measurements,
            joint=primary_joint,
            side=side_label,
            min_valid_rom=self._primary_rule.min_valid_rom,
            target_rom=clinician_target_rom,
        )

        detected_issues: list[str] = []
        warnings: list[WarningItem] = []

        tracking_ok = (
            total_frames > 0
            and valid_ratio >= self._config.quality_rules.min_valid_frame_ratio
            and avg_conf >= self._config.quality_rules.min_confidence
        )
        if not tracking_ok:
            if valid_ratio < self._config.quality_rules.min_valid_frame_ratio:
                detected_issues.append("insufficient_valid_frames")
            if avg_conf < self._config.quality_rules.min_confidence:
                detected_issues.append("low_tracking_confidence")
            warnings.append(
                WarningItem(
                    code="UNRELIABLE_TRACKING",
                    message=(
                        f"Tracking reliability below provisional threshold "
                        f"(valid_ratio={valid_ratio:.2f}, avg_confidence={avg_conf:.2f})."
                    ),
                    severity=SeverityLevel.HIGH,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )

        # 4. Individual metric scores
        metrics: dict[str, QualityMetricScore] = {}

        # 4a. Tracking quality metric
        tracking_score = round(min(100.0, 100.0 * (0.5 * valid_ratio + 0.5 * avg_conf)), 2)
        metrics["tracking_quality"] = QualityMetricScore(
            metric_name="tracking_quality",
            score_0_to_100=tracking_score if total_frames > 0 else None,
            grade=_score_to_grade(tracking_score) if tracking_ok else QualityGrade.UNRELIABLE,
            raw_value=valid_ratio,
            unit="valid_frame_ratio",
            is_available=total_frames > 0,
            note="Heuristic landmark visibility and valid-frame ratio.",
        )

        # 4b. Estimated ROM & movement completion metric
        rom_metric = self._score_rom_and_completion(
            rom_summary, rep_summary, clinician_target_rom, detected_issues
        )
        metrics["estimated_rom_completion"] = rom_metric

        # 4c. Movement smoothness metric
        smoothness_metric = _compute_smoothness_score(valid_timestamps, valid_angles)
        if smoothness_metric.is_available and (smoothness_metric.score_0_to_100 or 0.0) < 60.0:
            detected_issues.append("jerky_or_inconsistent_trajectory")
        metrics["movement_smoothness"] = smoothness_metric

        # 4d. Compensation control metric
        comp_metric = self._score_compensations(
            trunk_lean_samples=trunk_lean_samples,
            trunk_lean_violations=trunk_lean_violations,
            max_observed_trunk_lean=max_observed_trunk_lean,
            knee_bend_samples=knee_bend_samples,
            knee_bend_violations=knee_bend_violations,
            max_observed_knee_dev=max_observed_knee_dev,
            detected_issues=detected_issues,
        )
        metrics["compensation_control"] = comp_metric

        # 4e. Left/right bilateral symmetry metric (when applicable & both sides visible)
        symmetry_metric = self._score_bilateral_symmetry(
            left_measurements, right_measurements, detected_issues
        )
        metrics["bilateral_symmetry"] = symmetry_metric

        # 4f. Repetition consistency metric (when >= 2 valid reps exist)
        consistency_metric = self._score_repetition_consistency(
            rep_summary, detected_issues
        )
        metrics["repetition_consistency"] = consistency_metric

        # 5. Overall grade (strictly UNRELIABLE when tracking fails)
        if not tracking_ok:
            overall_grade = QualityGrade.UNRELIABLE
        else:
            available_scores = [
                m.score_0_to_100
                for m in metrics.values()
                if m.is_available and m.score_0_to_100 is not None
            ]
            overall_score = (
                sum(available_scores) / len(available_scores) if available_scores else None
            )
            overall_grade = _score_to_grade(overall_score)

        return MovementQualityReport(
            exercise_id=self._config.exercise_id,
            exercise_name=self._config.exercise_name,
            config_version=self._config.config_version,
            side=side_label,
            camera_view_used=resolved_view,
            camera_view_supported=True,
            evaluation_reliable=tracking_ok,
            unavailability_reason=None if tracking_ok else "Insufficient tracking quality.",
            thresholds_are_provisional=self._config.thresholds_are_provisional,
            total_frames=total_frames,
            valid_frames=valid_frames,
            valid_frame_ratio=valid_ratio,
            average_confidence=avg_conf,
            rom_summary=rom_summary,
            repetition_summary=rep_summary,
            metrics=metrics,
            overall_grade=overall_grade,
            detected_issues=detected_issues,
            warnings=warnings,
        )

    def _score_rom_and_completion(
        self,
        rom_summary: ROMSummary,
        rep_summary: RepetitionSummary,
        clinician_target_rom: float | None,
        detected_issues: list[str],
    ) -> QualityMetricScore:
        if rom_summary.estimated_rom is None:
            return QualityMetricScore(
                metric_name="estimated_rom_completion",
                score_0_to_100=None,
                grade=QualityGrade.UNRELIABLE,
                is_available=False,
                note="No valid primary joint angles available to estimate ROM.",
            )

        reference_rom = (
            clinician_target_rom
            if clinician_target_rom is not None and clinician_target_rom > 0
            else max(self._primary_rule.min_valid_rom, 1.0)
        )
        rom_ratio = min(1.0, rom_summary.estimated_rom / reference_rom)
        if rom_summary.incomplete_movement_detected:
            detected_issues.append("insufficient_estimated_rom")

        if self._config.movement_mode == MovementMode.STATIC_STRETCH_HOLD:
            target_hold = max(self._config.quality_rules.min_hold_duration_sec, 1.0)
            observed_hold = rep_summary.hold_duration_sec or 0.0
            completion_ratio = min(1.0, observed_hold / target_hold)
            if observed_hold < self._config.quality_rules.min_hold_duration_sec:
                detected_issues.append("insufficient_stretch_hold_duration")
        elif rep_summary.total_attempts > 0:
            completion_ratio = rep_summary.valid_repetitions / rep_summary.total_attempts
            if rep_summary.invalid_repetitions > 0:
                detected_issues.append("incomplete_or_invalid_repetitions")
        else:
            completion_ratio = rom_ratio

        score = round(100.0 * (0.6 * rom_ratio + 0.4 * completion_ratio), 2)
        return QualityMetricScore(
            metric_name="estimated_rom_completion",
            score_0_to_100=score,
            grade=_score_to_grade(score),
            raw_value=rom_summary.estimated_rom,
            unit="degrees_2d_estimated",
            is_available=True,
            note="Estimated 2D ROM and movement completion against provisional or clinician-supplied thresholds.",
        )

    def _score_compensations(
        self,
        *,
        trunk_lean_samples: int,
        trunk_lean_violations: int,
        max_observed_trunk_lean: float,
        knee_bend_samples: int,
        knee_bend_violations: int,
        max_observed_knee_dev: float,
        detected_issues: list[str],
    ) -> QualityMetricScore:
        violation_ratios: list[float] = []
        notes: list[str] = []

        if trunk_lean_samples > 0:
            ratio = trunk_lean_violations / trunk_lean_samples
            violation_ratios.append(ratio)
            if ratio > 0.15:
                detected_issues.append("trunk_lean_compensation")
            notes.append(f"max_trunk_lean={max_observed_trunk_lean:.1f}deg")

        if knee_bend_samples > 0:
            ratio = knee_bend_violations / knee_bend_samples
            violation_ratios.append(ratio)
            if ratio > 0.15:
                detected_issues.append("excessive_knee_bend_deviation")
            notes.append(f"max_knee_dev={max_observed_knee_dev:.1f}deg")

        if not violation_ratios:
            return QualityMetricScore(
                metric_name="compensation_control",
                score_0_to_100=None,
                grade=QualityGrade.UNRELIABLE,
                is_available=False,
                note="No configurable compensation landmarks configured or visible for this exercise.",
            )

        worst_violation = max(violation_ratios)
        score = round(max(0.0, min(100.0, 100.0 * (1.0 - worst_violation))), 2)
        return QualityMetricScore(
            metric_name="compensation_control",
            score_0_to_100=score,
            grade=_score_to_grade(score),
            raw_value=round(worst_violation, 4),
            unit="violation_frame_ratio",
            is_available=True,
            note="; ".join(notes),
        )

    def _score_bilateral_symmetry(
        self,
        left_measurements: list[JointAngleMeasurement],
        right_measurements: list[JointAngleMeasurement],
        detected_issues: list[str],
    ) -> QualityMetricScore:
        max_asym = self._config.quality_rules.max_bilateral_asymmetry_degrees
        applicable = (
            max_asym is not None
            or self._config.movement_mode == MovementMode.ALTERNATING_BILATERAL
        )
        if not applicable or len(left_measurements) < 3 or len(right_measurements) < 3:
            return QualityMetricScore(
                metric_name="bilateral_symmetry",
                score_0_to_100=None,
                grade=QualityGrade.UNRELIABLE,
                is_available=False,
                note="Bilateral comparison not applicable or both sides not simultaneously visible.",
            )

        left_angles = [float(m.angle_degrees) for m in left_measurements if m.angle_degrees is not None]
        right_angles = [float(m.angle_degrees) for m in right_measurements if m.angle_degrees is not None]
        left_rom = max(left_angles) - min(left_angles)
        right_rom = max(right_angles) - min(right_angles)
        asym_deg = round(abs(left_rom - right_rom), 2)

        threshold = max_asym if max_asym is not None else 15.0
        if asym_deg > threshold:
            detected_issues.append("bilateral_asymmetry_observed")

        score = round(max(0.0, min(100.0, 100.0 * (1.0 - asym_deg / (2.0 * threshold)))), 2)
        return QualityMetricScore(
            metric_name="bilateral_symmetry",
            score_0_to_100=score,
            grade=_score_to_grade(score),
            raw_value=asym_deg,
            unit="degrees_rom_difference",
            is_available=True,
            note=f"Estimated 2D ROM difference between left ({left_rom:.1f}deg) and right ({right_rom:.1f}deg).",
        )

    def _score_repetition_consistency(
        self,
        rep_summary: RepetitionSummary,
        detected_issues: list[str],
    ) -> QualityMetricScore:
        valid_events = [e for e in rep_summary.events if e.is_valid]
        if len(valid_events) < 2:
            return QualityMetricScore(
                metric_name="repetition_consistency",
                score_0_to_100=None,
                grade=QualityGrade.UNRELIABLE,
                is_available=False,
                note="Requires at least 2 valid repetitions to evaluate session consistency.",
            )

        roms = [float(e.estimated_rom) for e in valid_events if e.estimated_rom is not None]
        durations = [float(e.duration_sec) for e in valid_events if e.duration_sec > 0]

        cvs: list[float] = []
        if len(roms) >= 2 and np.mean(roms) > 1e-6:
            cvs.append(float(np.std(roms) / np.mean(roms)))
        if len(durations) >= 2 and np.mean(durations) > 1e-6:
            cvs.append(float(np.std(durations) / np.mean(durations)))

        if not cvs:
            return QualityMetricScore(
                metric_name="repetition_consistency",
                score_0_to_100=None,
                grade=QualityGrade.UNRELIABLE,
                is_available=False,
                note="Insufficient numeric rep metrics for consistency.",
            )

        mean_cv = sum(cvs) / len(cvs)
        if mean_cv > 0.25:
            detected_issues.append("inconsistent_repetitions")

        score = round(max(0.0, min(100.0, 100.0 * (1.0 - min(1.0, mean_cv / 0.5)))), 2)
        return QualityMetricScore(
            metric_name="repetition_consistency",
            score_0_to_100=score,
            grade=_score_to_grade(score),
            raw_value=round(mean_cv, 4),
            unit="coefficient_of_variation",
            is_available=True,
            note=f"Computed across {len(valid_events)} valid repetitions.",
        )
