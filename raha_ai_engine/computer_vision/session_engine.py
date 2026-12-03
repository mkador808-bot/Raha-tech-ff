"""Real-Time Exercise Session Engine (Phase 2F).

Integrates existing Computer Vision modules into a single reusable pipeline
supporting live webcam frames, frame streams, and prerecorded video files:
- Pose detection (`MediaPipePoseDetector` / `PoseDetectorProtocol` + `CausalEMASmoother`)
- 2D joint angle calculation (`JointAngleCalculator`)
- Phase detection & repetition/hold counting (`RepetitionCounter`)
- Estimated 2D ROM & movement quality assessment (`MovementQualityAnalyzer`)

Clinical Safety & Privacy Notes:
- All joint angles, ROM values, and movement quality metrics are labeled
  `DataProvenance.ESTIMATED_2D_CV` and are NOT clinically validated measurements
  or medical diagnoses.
- Frames are processed in memory and never persisted to disk.
- All final reports are drafts (`DRAFT_PENDING_CLINICIAN_REVIEW`).
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Iterable, Literal
from uuid import uuid4

import cv2
import numpy as np
from pydantic import BaseModel, Field

from raha_ai_engine.computer_vision.joint_angle_calculator import (
    JointAngleCalculator,
    JointSide,
    SupportedJointName,
)
from raha_ai_engine.computer_vision.landmark_detector import (
    MediaPipePoseDetector,
    PoseDetectorProtocol,
)
from raha_ai_engine.computer_vision.movement_quality import (
    UNSUPPORTED_CAMERA_MESSAGE,
    MovementQualityAnalyzer,
    MovementQualityReport,
    _is_camera_view_supported,
)
from raha_ai_engine.computer_vision.repetition_counter import RepetitionCounter
from raha_ai_engine.computer_vision.smoother import CausalEMASmoother
from raha_ai_engine.computer_vision.specialized_analyzers import (
    BaseSpecializedAnalyzer,
    create_specialized_analyzer,
    extract_overlay_landmarks,
)
from raha_ai_engine.config.logging_config import get_logger
from raha_ai_engine.schemas.common import (
    BaseContract,
    CLINICAL_DISCLAIMER,
    DataProvenance,
    QualityGrade,
    ReviewStatus,
    SeverityLevel,
    WarningItem,
)
from raha_ai_engine.schemas.exercise import ExerciseConfig, MovementMode
from raha_ai_engine.schemas.movement import (
    CameraView,
    JointAngleMeasurement,
    MovementPhase,
    PoseFrameResult,
    ROMSummary,
    RepetitionSummary,
)

logger = get_logger(__name__)


class SessionFrameUpdate(BaseContract):
    """Structured per-frame update emitted during a real-time exercise session."""

    session_id: str
    exercise_id: str
    frame_index: int = Field(..., ge=0)
    timestamp_sec: float = Field(..., ge=0.0)
    skipped_by_fps_limit: bool = False
    pose_detected: bool = False
    is_frame_valid: bool = False
    camera_view: CameraView = CameraView.UNKNOWN
    camera_view_supported: bool = False
    phase: MovementPhase = MovementPhase.IDLE
    primary_joint_angle: JointAngleMeasurement | None = None
    valid_repetitions: int = 0
    invalid_repetitions: int = 0
    interrupted_attempts: int = 0
    hold_duration_sec: float | None = None
    rep_completed_this_frame: bool = False
    warnings: list[WarningItem] = Field(default_factory=list)
    provenance: DataProvenance = Field(default=DataProvenance.ESTIMATED_2D_CV)

    # Advanced biomechanical & skeleton overlay telemetry (optional, backward-compatible)
    specialized_phase: str | None = None
    joint_angles: dict[str, float] = Field(default_factory=dict)
    target_ranges: dict[str, dict[str, float]] = Field(default_factory=dict)
    form_score: float | None = None
    form_breakdown: dict[str, float] = Field(default_factory=dict)
    feedback_messages: list[str] = Field(default_factory=list)
    left_repetitions: int | None = None
    right_repetitions: int | None = None
    tracking_confidence: float = 0.0
    has_technique_warning: bool = False
    overlay_landmarks: dict[str, dict[str, float]] = Field(default_factory=dict)
    camera_positioning_instructions: str | None = None
    diagnostics: dict[str, Any] = Field(default_factory=dict)


class ExerciseSessionSummary(BaseContract):
    """Final structured session report produced when an exercise session completes."""

    session_id: str
    patient_id: str | None = None
    exercise_id: str
    exercise_name: str
    config_version: str
    side: Literal["left", "right", "bilateral"] = "right"
    camera_view: CameraView = CameraView.UNKNOWN
    camera_view_supported: bool = False
    evaluation_reliable: bool = False
    thresholds_are_provisional: bool = True

    total_frames_received: int = 0
    frames_processed: int = 0
    frames_skipped_by_fps: int = 0
    valid_frames: int = 0
    duration_sec: float = 0.0
    target_fps: float | None = None

    rom_summary: ROMSummary
    repetition_summary: RepetitionSummary
    movement_quality: MovementQualityReport
    warnings: list[WarningItem] = Field(default_factory=list)
    form_score: float | None = None
    form_breakdown: dict[str, float] = Field(default_factory=dict)
    left_repetitions: int | None = None
    right_repetitions: int | None = None
    improvement_suggestions: list[str] = Field(default_factory=list)
    provenance: DataProvenance = Field(default=DataProvenance.ESTIMATED_2D_CV)
    review_status: ReviewStatus = ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW
    disclaimer: str = CLINICAL_DISCLAIMER


class ExerciseSessionEngine:
    """Stateful real-time and offline video exercise session pipeline."""

    def __init__(
        self,
        exercise_config: ExerciseConfig,
        *,
        session_id: str | None = None,
        patient_id: str | None = None,
        side: JointSide = "right",
        camera_view: CameraView = CameraView.UNKNOWN,
        target_fps: float | None = None,
        clinician_target_rom: float | None = None,
        pose_detector: PoseDetectorProtocol | None = None,
        ema_alpha: float = 0.4,
        max_dropout_sec: float = 1.5,
    ) -> None:
        if target_fps is not None and target_fps <= 0.0:
            raise ValueError(f"target_fps must be positive, got {target_fps}.")

        self._config = exercise_config.model_copy(deep=True)
        self._session_id = session_id or uuid4().hex
        self._patient_id = patient_id
        self._side: JointSide = side
        self._camera_view = camera_view
        self._target_fps = target_fps
        self._min_frame_interval_sec = (
            1.0 / target_fps if target_fps is not None else 0.0
        )
        self._clinician_target_rom = clinician_target_rom

        # Reuse existing CV modules without duplicating logic
        self._owns_detector = pose_detector is None
        self._detector: PoseDetectorProtocol = (
            pose_detector
            if pose_detector is not None
            else MediaPipePoseDetector(
                static_image_mode=False,
                model_complexity=1,
                min_landmark_visibility=self._config.confidence_requirements,
                smoother=CausalEMASmoother(
                    alpha=ema_alpha,
                    min_visibility=self._config.confidence_requirements,
                ),
            )
        )
        self._angle_calculator = JointAngleCalculator(
            min_visibility=self._config.confidence_requirements
        )
        self._rep_counter = RepetitionCounter(
            self._config,
            side=self._side,
            max_dropout_sec=max_dropout_sec,
            angle_calculator=self._angle_calculator,
        )
        self._quality_analyzer = MovementQualityAnalyzer(
            self._config,
            side=self._side,
            angle_calculator=self._angle_calculator,
        )
        self._specialized_analyzer: BaseSpecializedAnalyzer | None = create_specialized_analyzer(
            self._config.exercise_id,
            clinician_target_rom=clinician_target_rom,
        )
        self._last_specialized_out = None

        # Primary joint lookup
        primary_rule = next(
            (r for r in self._config.joint_angle_rules if r.role == "primary"),
            self._config.joint_angle_rules[0],
        )
        self._primary_joint: SupportedJointName = primary_rule.joint_name  # type: ignore[assignment]

        # Session state
        self._total_frames_received: int = 0
        self._frames_processed: int = 0
        self._frames_skipped_by_fps: int = 0
        self._valid_frames: int = 0
        self._first_timestamp_sec: float | None = None
        self._last_timestamp_sec: float | None = None
        self._last_processed_timestamp_sec: float | None = None
        self._last_image_width: int | None = None
        self._last_image_height: int | None = None
        self._frame_results: list[PoseFrameResult] = []
        self._session_warnings: list[WarningItem] = []
        self._closed: bool = False

    @property
    def session_id(self) -> str:
        return self._session_id

    @property
    def exercise_config(self) -> ExerciseConfig:
        return self._config

    @property
    def last_pose_result(self) -> PoseFrameResult | None:
        """Return the most recently processed `PoseFrameResult`, if any."""
        return self._frame_results[-1] if self._frame_results else None

    def reset(self) -> None:
        """Reset session counters and history for a fresh run."""
        self._rep_counter.reset()
        self._total_frames_received = 0
        self._frames_processed = 0
        self._frames_skipped_by_fps = 0
        self._valid_frames = 0
        self._first_timestamp_sec = None
        self._last_timestamp_sec = None
        self._last_processed_timestamp_sec = None
        self._last_image_width = None
        self._last_image_height = None
        self._frame_results.clear()
        self._session_warnings.clear()

    def _resolve_camera_view(self, pose_result: PoseFrameResult) -> CameraView:
        if self._camera_view != CameraView.UNKNOWN:
            return self._camera_view
        return pose_result.estimated_camera_view

    def process_frame(
        self,
        frame: np.ndarray | None,
        *,
        timestamp_sec: float | None = None,
        color_space: str = "BGR",
    ) -> SessionFrameUpdate:
        """Process a single live webcam or video frame and return a structured update."""
        if self._closed:
            raise RuntimeError("ExerciseSessionEngine has already been closed.")

        frame_idx = self._total_frames_received
        self._total_frames_received += 1

        if timestamp_sec is None:
            fallback_dt = self._min_frame_interval_sec if self._min_frame_interval_sec > 0 else (1.0 / 30.0)
            ts = 0.0 if self._last_timestamp_sec is None else round(self._last_timestamp_sec + fallback_dt, 4)
        else:
            ts = max(0.0, float(timestamp_sec))

        if self._first_timestamp_sec is None:
            self._first_timestamp_sec = ts
        self._last_timestamp_sec = max(self._last_timestamp_sec or ts, ts)

        # Configurable FPS throttling
        if (
            self._min_frame_interval_sec > 0.0
            and self._last_processed_timestamp_sec is not None
            and (ts - self._last_processed_timestamp_sec) < (self._min_frame_interval_sec - 1e-6)
        ):
            self._frames_skipped_by_fps += 1
            summary = self._rep_counter.get_summary()
            return SessionFrameUpdate(
                session_id=self._session_id,
                exercise_id=self._config.exercise_id,
                frame_index=frame_idx,
                timestamp_sec=ts,
                skipped_by_fps_limit=True,
                pose_detected=False,
                is_frame_valid=False,
                camera_view=self._camera_view,
                camera_view_supported=_is_camera_view_supported(
                    self._camera_view, self._config.required_camera_views
                ),
                phase=self._rep_counter.current_phase,
                valid_repetitions=summary.valid_repetitions,
                invalid_repetitions=summary.invalid_repetitions,
                interrupted_attempts=summary.interrupted_attempts,
                hold_duration_sec=summary.hold_duration_sec,
            )

        self._frames_processed += 1
        self._last_processed_timestamp_sec = ts

        # 1. Pose detection (handles None / empty / malformed frames safely)
        if frame is None or not isinstance(frame, np.ndarray) or frame.size == 0:
            pose_res = PoseFrameResult(
                frame_index=frame_idx,
                timestamp_sec=ts,
                detected=False,
                landmarks={},
                overall_confidence=0.0,
                estimated_camera_view=self._camera_view,
                is_valid_for_measurement=False,
                warnings=[
                    WarningItem(
                        code="INVALID_FRAME",
                        message="Received empty or None video frame.",
                        severity=SeverityLevel.HIGH,
                        source=DataProvenance.ESTIMATED_2D_CV,
                    )
                ],
            )
            image_width, image_height = None, None
        else:
            image_height, image_width = (
                (int(frame.shape[0]), int(frame.shape[1])) if frame.ndim >= 2 else (None, None)
            )
            if image_width and image_height:
                self._last_image_width = image_width
                self._last_image_height = image_height
            pose_res = self._detector.process_frame(
                frame,
                frame_index=frame_idx,
                timestamp_sec=ts,
                color_space=color_space,
            )

        resolved_view = self._resolve_camera_view(pose_res)
        # If neither session nor pose detector classified the view (UNKNOWN),
        # fall back to the exercise's primary configured view so real MediaPipe
        # live frames are not silently blocked, while explicit incompatible views
        # (e.g. FRONT on a side-only exercise) are still strictly rejected.
        if (
            resolved_view == CameraView.UNKNOWN
            and self._config.required_camera_views
        ):
            resolved_view = self._config.required_camera_views[0]
        if pose_res.estimated_camera_view == CameraView.UNKNOWN and resolved_view != CameraView.UNKNOWN:
            pose_res = pose_res.model_copy(update={"estimated_camera_view": resolved_view})

        self._frame_results.append(pose_res)
        camera_supported = _is_camera_view_supported(
            resolved_view, self._config.required_camera_views
        )

        frame_warnings = list(pose_res.warnings)

        # Suspend measurement & rep counting if camera view is unsupported
        if not camera_supported:
            frame_warnings.append(
                WarningItem(
                    code="UNSUPPORTED_CAMERA_VIEW",
                    message=UNSUPPORTED_CAMERA_MESSAGE,
                    severity=SeverityLevel.HIGH,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )
            summary = self._rep_counter.get_summary()
            return SessionFrameUpdate(
                session_id=self._session_id,
                exercise_id=self._config.exercise_id,
                frame_index=frame_idx,
                timestamp_sec=ts,
                pose_detected=pose_res.detected,
                is_frame_valid=False,
                camera_view=resolved_view,
                camera_view_supported=False,
                phase=self._rep_counter.current_phase,
                primary_joint_angle=None,
                valid_repetitions=summary.valid_repetitions,
                invalid_repetitions=summary.invalid_repetitions,
                interrupted_attempts=summary.interrupted_attempts,
                hold_duration_sec=summary.hold_duration_sec,
                warnings=frame_warnings,
                tracking_confidence=round(float(pose_res.overall_confidence), 3),
                overlay_landmarks=extract_overlay_landmarks(pose_res.landmarks),
                camera_positioning_instructions=self._config.camera_positioning_instructions,
                diagnostics={
                    "exercise_id": self._config.exercise_id,
                    "analyzer_status": "blocked_unsupported_camera_view",
                    "selected_side": self._side,
                    "camera_view": resolved_view.value,
                    "camera_view_supported": False,
                    "rejection_reason": f"Camera view '{resolved_view.value}' not in {[v.value for v in self._config.required_camera_views]}",
                },
            )

        # 2. Primary joint angle calculation (2D estimate)
        primary_angle: JointAngleMeasurement | None = None
        if pose_res.detected and pose_res.landmarks:
            primary_angle = self._angle_calculator.calculate_joint_angle(
                pose_res.landmarks,
                joint=self._primary_joint,
                side=self._side,
                timestamp_sec=ts,
                image_width=image_width,
                image_height=image_height,
            )

        # 3. Phase detection & repetition counting
        phase_update = self._rep_counter.process_pose_frame(
            pose_res,
            image_width=image_width,
            image_height=image_height,
        )
        if phase_update.is_frame_valid:
            self._valid_frames += 1

        overlay_landmarks = extract_overlay_landmarks(pose_res.landmarks)

        # Dedicated biomechanical analyzer for the 3 core exercises
        if self._specialized_analyzer is not None:
            spec = self._specialized_analyzer.process_pose_frame(
                pose_res,
                image_width=image_width,
                image_height=image_height,
            )
            self._last_specialized_out = spec
            combined_warnings = [*frame_warnings, *spec.warnings]
            return SessionFrameUpdate(
                session_id=self._session_id,
                exercise_id=self._config.exercise_id,
                frame_index=frame_idx,
                timestamp_sec=ts,
                pose_detected=pose_res.detected,
                is_frame_valid=spec.is_frame_valid,
                camera_view=resolved_view,
                camera_view_supported=True,
                phase=phase_update.phase,
                primary_joint_angle=primary_angle,
                valid_repetitions=spec.valid_repetitions,
                invalid_repetitions=spec.invalid_repetitions,
                interrupted_attempts=phase_update.interrupted_attempts,
                hold_duration_sec=phase_update.hold_duration_sec,
                rep_completed_this_frame=spec.rep_completed_this_frame,
                warnings=combined_warnings,
                specialized_phase=spec.phase,
                joint_angles=spec.joint_angles,
                target_ranges=spec.target_ranges,
                form_score=spec.form_score,
                form_breakdown=spec.form_breakdown,
                feedback_messages=spec.feedback_messages,
                left_repetitions=spec.left_repetitions,
                right_repetitions=spec.right_repetitions,
                tracking_confidence=spec.tracking_confidence,
                has_technique_warning=spec.has_technique_warning,
                overlay_landmarks=spec.overlay_landmarks,
                camera_positioning_instructions=self._config.camera_positioning_instructions,
                diagnostics={
                    "exercise_id": self._config.exercise_id,
                    "analyzer_status": "active" if spec.is_frame_valid else "waiting_for_visible_landmarks",
                    "selected_side": spec.selected_side,
                    "camera_view": resolved_view.value,
                    "camera_view_supported": True,
                    "phase": spec.phase,
                    "landmark_confidence": spec.tracking_confidence,
                    "last_transition_reason": spec.last_transition_reason,
                    "rejection_reason": spec.rejection_reason,
                    **(spec.diagnostics_extra or {}),
                },
            )

        # Generic exercise path (17 built-in exercises driven by RepetitionCounter)
        phase_map = {
            MovementPhase.IDLE: "START",
            MovementPhase.START: "START",
            MovementPhase.MOVING_TO_PEAK: "MOVING",
            MovementPhase.PEAK: "PEAK",
            MovementPhase.HOLDING_STRETCH: "PEAK",
            MovementPhase.RETURNING: "RETURN",
            MovementPhase.COMPLETED: "COMPLETED",
            MovementPhase.INTERRUPTED: "START",
        }
        mapped_phase = phase_map.get(phase_update.phase, "START")

        generic_angles: dict[str, float] = {}
        if primary_angle is not None and primary_angle.is_valid and primary_angle.angle_degrees is not None:
            generic_angles[self._primary_joint] = round(float(primary_angle.angle_degrees), 2)

        primary_rule = next(
            (r for r in self._config.joint_angle_rules if r.role == "primary"),
            self._config.joint_angle_rules[0],
        )
        generic_targets: dict[str, dict[str, float]] = {
            self._primary_joint: {
                "start_min": float(primary_rule.start_angle_min),
                "start_max": float(primary_rule.start_angle_max),
                "peak_min": float(primary_rule.peak_angle_min),
                "peak_max": float(primary_rule.peak_angle_max),
            }
        }

        generic_feedback: list[str] = []
        if not pose_res.detected or not phase_update.is_frame_valid:
            generic_feedback.append("Step clearly into frame so the target joint is visible.")
        elif mapped_phase == "START":
            generic_feedback.append(f"Begin {self._config.exercise_name} smoothly within target range.")
        elif mapped_phase == "MOVING":
            generic_feedback.append("Continue moving with steady, controlled tempo.")
        elif mapped_phase == "PEAK":
            generic_feedback.append("Target peak reached — return slowly with control.")
        elif mapped_phase == "RETURN":
            generic_feedback.append("Return smoothly to the starting position.")
        elif mapped_phase == "COMPLETED":
            generic_feedback.append("Repetition completed! Maintain controlled rhythm.")

        total_generic_reps = phase_update.valid_repetitions + phase_update.invalid_repetitions
        generic_consistency = (
            round(100.0 * phase_update.valid_repetitions / total_generic_reps, 1)
            if total_generic_reps > 0
            else 100.0
        )

        return SessionFrameUpdate(
            session_id=self._session_id,
            exercise_id=self._config.exercise_id,
            frame_index=frame_idx,
            timestamp_sec=ts,
            pose_detected=pose_res.detected,
            is_frame_valid=phase_update.is_frame_valid,
            camera_view=resolved_view,
            camera_view_supported=True,
            phase=phase_update.phase,
            primary_joint_angle=primary_angle,
            valid_repetitions=phase_update.valid_repetitions,
            invalid_repetitions=phase_update.invalid_repetitions,
            interrupted_attempts=phase_update.interrupted_attempts,
            hold_duration_sec=phase_update.hold_duration_sec,
            rep_completed_this_frame=phase_update.rep_completed_this_frame,
            warnings=frame_warnings,
            specialized_phase=mapped_phase,
            joint_angles=generic_angles,
            target_ranges=generic_targets,
            form_score=generic_consistency if phase_update.is_frame_valid else None,
            feedback_messages=generic_feedback,
            tracking_confidence=round(float(pose_res.overall_confidence), 3),
            has_technique_warning=False,
            overlay_landmarks=overlay_landmarks,
            camera_positioning_instructions=self._config.camera_positioning_instructions,
            diagnostics={
                "exercise_id": self._config.exercise_id,
                "analyzer_status": "active" if phase_update.is_frame_valid else "waiting_for_visible_landmarks",
                "selected_side": self._side,
                "camera_view": resolved_view.value,
                "camera_view_supported": True,
                "phase": mapped_phase,
                "landmark_confidence": round(float(pose_res.overall_confidence), 3),
                "last_transition_reason": f"phase={mapped_phase} ({self._primary_joint}={generic_angles.get(self._primary_joint, '--')}°)",
                "rejection_reason": frame_warnings[0].message if frame_warnings else None,
            },
        )

    def process_frame_stream(
        self,
        frames: Iterable[np.ndarray | tuple[np.ndarray, float]],
        *,
        color_space: str = "BGR",
    ) -> ExerciseSessionSummary:
        """Process an iterable of frames or `(frame, timestamp_sec)` tuples and finalize."""
        for item in frames:
            if isinstance(item, tuple) and len(item) == 2:
                frame, ts = item
                self.process_frame(frame, timestamp_sec=ts, color_space=color_space)
            else:
                self.process_frame(item, color_space=color_space)  # type: ignore[arg-type]
        return self.finalize()

    def process_video_file(
        self,
        video_path: str | Path,
        *,
        max_frames: int | None = None,
    ) -> ExerciseSessionSummary:
        """Read a prerecorded video file with OpenCV, process all frames, and finalize."""
        path = Path(video_path)
        if not path.exists() or not path.is_file():
            self._session_warnings.append(
                WarningItem(
                    code="VIDEO_FILE_NOT_FOUND",
                    message=f"Video file does not exist: {path}",
                    severity=SeverityLevel.HIGH,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )
            return self.finalize()

        cap = cv2.VideoCapture(str(path))
        if not cap.isOpened():
            cap.release()
            self._session_warnings.append(
                WarningItem(
                    code="VIDEO_OPEN_FAILED",
                    message=f"OpenCV could not open video file: {path}",
                    severity=SeverityLevel.HIGH,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )
            return self.finalize()

        try:
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
            if fps <= 0.0 or not np.isfinite(fps):
                fps = 30.0
            read_count = 0
            while True:
                if max_frames is not None and read_count >= max_frames:
                    break
                ok, frame = cap.read()
                if not ok:
                    break
                ts = round(read_count / fps, 4)
                self.process_frame(frame, timestamp_sec=ts, color_space="BGR")
                read_count += 1
        finally:
            cap.release()

        return self.finalize()

    def finalize(self) -> ExerciseSessionSummary:
        """Compute final ROM, repetition, and movement quality report for the session."""
        rep_summary = self._rep_counter.get_summary()
        quality_report = self._quality_analyzer.evaluate_sequence(
            self._frame_results,
            camera_view=self._camera_view if self._camera_view != CameraView.UNKNOWN else None,
            repetition_summary=rep_summary,
            clinician_target_rom=self._clinician_target_rom,
            image_width=self._last_image_width,
            image_height=self._last_image_height,
        )

        duration_sec = (
            round(max(0.0, self._last_timestamp_sec - self._first_timestamp_sec), 3)
            if self._first_timestamp_sec is not None and self._last_timestamp_sec is not None
            else 0.0
        )

        side_label: Literal["left", "right", "bilateral"] = (
            "bilateral"
            if self._config.movement_mode == MovementMode.ALTERNATING_BILATERAL
            else self._side
        )
        all_warnings = [*self._session_warnings, *quality_report.warnings]
        reliable = quality_report.evaluation_reliable and not self._session_warnings

        form_score: float | None = None
        form_breakdown: dict[str, float] = {}
        left_reps: int | None = None
        right_reps: int | None = None
        suggestions: list[str] = []

        if self._specialized_analyzer is not None:
            form_breakdown = self._specialized_analyzer._compute_form_breakdown()
            form_score = self._specialized_analyzer._last_form_score
            suggestions = self._specialized_analyzer.get_improvement_suggestions()
            if self._last_specialized_out is not None:
                left_reps = self._last_specialized_out.left_repetitions
                right_reps = self._last_specialized_out.right_repetitions
                rep_summary = rep_summary.model_copy(
                    update={
                        "total_repetitions": self._last_specialized_out.total_repetitions,
                        "valid_repetitions": self._last_specialized_out.valid_repetitions,
                        "invalid_repetitions": self._last_specialized_out.invalid_repetitions,
                    }
                )

        return ExerciseSessionSummary(
            session_id=self._session_id,
            patient_id=self._patient_id,
            exercise_id=self._config.exercise_id,
            exercise_name=self._config.exercise_name,
            config_version=self._config.config_version,
            side=side_label,
            camera_view=quality_report.camera_view_used,
            camera_view_supported=quality_report.camera_view_supported,
            evaluation_reliable=reliable,
            thresholds_are_provisional=self._config.thresholds_are_provisional,
            total_frames_received=self._total_frames_received,
            frames_processed=self._frames_processed,
            frames_skipped_by_fps=self._frames_skipped_by_fps,
            valid_frames=self._valid_frames,
            duration_sec=duration_sec,
            target_fps=self._target_fps,
            rom_summary=quality_report.rom_summary,
            repetition_summary=rep_summary,
            movement_quality=quality_report,
            warnings=all_warnings,
            form_score=form_score,
            form_breakdown=form_breakdown,
            left_repetitions=left_reps,
            right_repetitions=right_reps,
            improvement_suggestions=suggestions,
        )

    def close(self) -> None:
        """Release owned pose detector resources."""
        if not self._closed:
            if self._owns_detector:
                self._detector.close()
            self._closed = True

    def __enter__(self) -> ExerciseSessionEngine:
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.close()
