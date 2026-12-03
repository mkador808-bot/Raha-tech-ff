"""Reusable MediaPipe Pose wrapper returning structured 33-landmark results.

Defaults to `mp.solutions.pose.Pose(model_complexity=1)` because `model_complexity=1`
uses the bundled `pose_landmark_full.tflite` weights verified to run offline in
`mediapipe==0.10.14` on Windows 64-bit Python 3.12.

Heuristic Framing & Visibility Notes:
- Out-of-frame and partial-visibility flags are heuristic image-space checks,
  NOT calibrated physical distance measurements from a single RGB camera.
"""

from __future__ import annotations

import math
from typing import Any, Protocol, runtime_checkable

import cv2
import numpy as np

from raha_ai_engine.config.logging_config import get_logger
from raha_ai_engine.config.settings import RahaSettings, get_settings
from raha_ai_engine.computer_vision.smoother import CausalEMASmoother
from raha_ai_engine.schemas.common import DataProvenance, SeverityLevel, WarningItem
from raha_ai_engine.schemas.movement import (
    CameraView,
    LandmarkPoint,
    PoseFrameResult,
    VisibilityIssue,
)

logger = get_logger(__name__)

# Canonical MediaPipe Pose 33-landmark names (indices 0..32)
POSE_LANDMARK_NAMES: tuple[str, ...] = (
    "nose",
    "left_eye_inner",
    "left_eye",
    "left_eye_outer",
    "right_eye_inner",
    "right_eye",
    "right_eye_outer",
    "left_ear",
    "right_ear",
    "mouth_left",
    "mouth_right",
    "left_shoulder",
    "right_shoulder",
    "left_elbow",
    "right_elbow",
    "left_wrist",
    "right_wrist",
    "left_pinky",
    "right_pinky",
    "left_index",
    "right_index",
    "left_thumb",
    "right_thumb",
    "left_hip",
    "right_hip",
    "left_knee",
    "right_knee",
    "left_ankle",
    "right_ankle",
    "left_heel",
    "right_heel",
    "left_foot_index",
    "right_foot_index",
)

# Core rehabilitation body landmarks checked for general framing/visibility
CORE_REHAB_LANDMARKS: tuple[str, ...] = (
    "nose",
    "left_shoulder",
    "right_shoulder",
    "left_elbow",
    "right_elbow",
    "left_wrist",
    "right_wrist",
    "left_hip",
    "right_hip",
    "left_knee",
    "right_knee",
    "left_ankle",
    "right_ankle",
    "left_heel",
    "right_heel",
    "left_foot_index",
    "right_foot_index",
)


@runtime_checkable
class PoseDetectorProtocol(Protocol):
    """Stable interface for pose estimation backends (MediaPipe or test doubles)."""

    def process_frame(
        self,
        frame: np.ndarray,
        *,
        frame_index: int = 0,
        timestamp_sec: float = 0.0,
        color_space: str = "BGR",
    ) -> PoseFrameResult:
        """Detect pose landmarks on a single image frame."""
        ...

    def close(self) -> None:
        """Release underlying native resources."""
        ...


def build_pose_frame_result(
    raw_landmarks: dict[str, LandmarkPoint],
    *,
    frame_index: int = 0,
    timestamp_sec: float = 0.0,
    min_visibility: float = 0.5,
) -> PoseFrameResult:
    """Validate extracted landmarks and construct a structured `PoseFrameResult`.

    Filters out non-finite coordinates, identifies missing/low-visibility core
    landmarks, and emits heuristic framing warnings when landmarks fall outside
    the normalized [0, 1] image bounds.
    """
    valid_landmarks: dict[str, LandmarkPoint] = {}
    visibility_issues: list[VisibilityIssue] = []
    warnings: list[WarningItem] = []

    for name, lm in raw_landmarks.items():
        if (
            math.isfinite(lm.x)
            and math.isfinite(lm.y)
            and math.isfinite(lm.z)
            and math.isfinite(lm.visibility)
        ):
            valid_landmarks[name] = lm

    if not valid_landmarks:
        warnings.append(
            WarningItem(
                code="NO_POSE_DETECTED",
                message="No valid human pose landmarks were detected in the frame.",
                severity=SeverityLevel.MODERATE,
                source=DataProvenance.ESTIMATED_2D_CV,
            )
        )
        return PoseFrameResult(
            frame_index=frame_index,
            timestamp_sec=timestamp_sec,
            detected=False,
            landmarks={},
            overall_confidence=0.0,
            estimated_camera_view=CameraView.UNKNOWN,
            visibility_issues=[VisibilityIssue.OUT_OF_FRAME],
            missing_landmarks=list(CORE_REHAB_LANDMARKS),
            is_valid_for_measurement=False,
            warnings=warnings,
        )

    missing_core: list[str] = []
    out_of_bounds_count = 0
    core_visibilities: list[float] = []

    for core_name in CORE_REHAB_LANDMARKS:
        lm = valid_landmarks.get(core_name)
        if lm is None or lm.visibility < min_visibility:
            missing_core.append(core_name)
        else:
            core_visibilities.append(lm.visibility)
            if lm.x < 0.0 or lm.x > 1.0 or lm.y < 0.0 or lm.y > 1.0:
                out_of_bounds_count += 1

    overall_confidence = (
        round(sum(lm.visibility for lm in valid_landmarks.values()) / len(valid_landmarks), 4)
        if valid_landmarks
        else 0.0
    )

    if out_of_bounds_count > 0:
        visibility_issues.append(VisibilityIssue.OUT_OF_FRAME)
        warnings.append(
            WarningItem(
                code="LANDMARKS_OUT_OF_FRAME",
                message=(
                    f"{out_of_bounds_count} core landmark(s) fall outside the camera frame "
                    "(heuristic framing check)."
                ),
                severity=SeverityLevel.MODERATE,
                source=DataProvenance.ESTIMATED_2D_CV,
            )
        )

    if len(missing_core) == len(CORE_REHAB_LANDMARKS):
        visibility_issues.append(VisibilityIssue.LOW_CONFIDENCE)
    elif len(missing_core) > 0:
        visibility_issues.append(VisibilityIssue.PARTIALLY_VISIBLE)

    if overall_confidence < min_visibility and VisibilityIssue.LOW_CONFIDENCE not in visibility_issues:
        visibility_issues.append(VisibilityIssue.LOW_CONFIDENCE)
        warnings.append(
            WarningItem(
                code="LOW_OVERALL_CONFIDENCE",
                message=(
                    f"Average landmark visibility ({overall_confidence:.2f}) is below "
                    f"threshold ({min_visibility:.2f})."
                ),
                severity=SeverityLevel.MODERATE,
                source=DataProvenance.ESTIMATED_2D_CV,
            )
        )

    is_valid = (
        len(core_visibilities) > 0
        and overall_confidence >= min_visibility
        and VisibilityIssue.INVALID_FRAME not in visibility_issues
    )

    return PoseFrameResult(
        frame_index=frame_index,
        timestamp_sec=timestamp_sec,
        detected=True,
        landmarks=valid_landmarks,
        overall_confidence=overall_confidence,
        estimated_camera_view=CameraView.UNKNOWN,
        visibility_issues=visibility_issues,
        missing_landmarks=missing_core,
        is_valid_for_measurement=is_valid,
        warnings=warnings,
    )


class MediaPipePoseDetector(PoseDetectorProtocol):
    """Reusable MediaPipe Pose wrapper (`mp.solutions.pose.Pose`, `model_complexity=1`)."""

    def __init__(
        self,
        *,
        settings: RahaSettings | None = None,
        static_image_mode: bool = False,
        model_complexity: int = 1,
        smooth_landmarks: bool = True,
        min_detection_confidence: float | None = None,
        min_tracking_confidence: float | None = None,
        min_landmark_visibility: float | None = None,
        smoother: CausalEMASmoother | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._static_image_mode = static_image_mode
        self._model_complexity = model_complexity
        self._smooth_landmarks = smooth_landmarks
        self._min_detection_confidence = (
            min_detection_confidence
            if min_detection_confidence is not None
            else self._settings.raha_cv_min_detection_confidence
        )
        self._min_tracking_confidence = (
            min_tracking_confidence
            if min_tracking_confidence is not None
            else self._settings.raha_cv_min_tracking_confidence
        )
        self._min_landmark_visibility = (
            min_landmark_visibility
            if min_landmark_visibility is not None
            else self._settings.raha_cv_min_landmark_visibility
        )
        self._smoother = smoother
        self._pose: Any = None
        self._closed = False

    def _ensure_initialized(self) -> Any:
        if self._closed:
            raise RuntimeError("MediaPipePoseDetector has already been closed.")
        if self._pose is None:
            import mediapipe as mp

            logger.info(
                "Initializing MediaPipe Pose (model_complexity=%d, det=%.2f, track=%.2f).",
                self._model_complexity,
                self._min_detection_confidence,
                self._min_tracking_confidence,
            )
            self._pose = mp.solutions.pose.Pose(
                static_image_mode=self._static_image_mode,
                model_complexity=self._model_complexity,
                smooth_landmarks=self._smooth_landmarks,
                min_detection_confidence=self._min_detection_confidence,
                min_tracking_confidence=self._min_tracking_confidence,
            )
        return self._pose

    def _invalid_frame_result(
        self, frame_index: int, timestamp_sec: float, reason: str
    ) -> PoseFrameResult:
        return PoseFrameResult(
            frame_index=frame_index,
            timestamp_sec=timestamp_sec,
            detected=False,
            landmarks={},
            overall_confidence=0.0,
            estimated_camera_view=CameraView.UNKNOWN,
            visibility_issues=[VisibilityIssue.INVALID_FRAME],
            missing_landmarks=list(CORE_REHAB_LANDMARKS),
            is_valid_for_measurement=False,
            warnings=[
                WarningItem(
                    code="INVALID_FRAME",
                    message=reason,
                    severity=SeverityLevel.HIGH,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            ],
        )

    def process_frame(
        self,
        frame: np.ndarray,
        *,
        frame_index: int = 0,
        timestamp_sec: float = 0.0,
        color_space: str = "BGR",
    ) -> PoseFrameResult:
        """Run MediaPipe Pose on a single BGR or RGB frame and return 33 landmarks."""
        if frame is None or not isinstance(frame, np.ndarray):
            return self._invalid_frame_result(
                frame_index, timestamp_sec, "Frame is None or not a numpy ndarray."
            )
        if frame.size == 0 or frame.ndim != 3 or frame.shape[2] != 3:
            return self._invalid_frame_result(
                frame_index,
                timestamp_sec,
                f"Expected non-empty 3-channel image (H, W, 3), got shape {getattr(frame, 'shape', None)}.",
            )
        if frame.dtype != np.uint8:
            if not np.all(np.isfinite(frame)):
                return self._invalid_frame_result(
                    frame_index, timestamp_sec, "Frame contains NaN or Inf values."
                )
            frame = np.clip(frame, 0, 255).astype(np.uint8)

        cs = color_space.upper()
        if cs == "BGR":
            rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        elif cs == "RGB":
            rgb_frame = np.ascontiguousarray(frame)
        else:
            return self._invalid_frame_result(
                frame_index,
                timestamp_sec,
                f"Unsupported color_space '{color_space}'; expected 'BGR' or 'RGB'.",
            )

        pose = self._ensure_initialized()
        rgb_frame.flags.writeable = False
        results = pose.process(rgb_frame)
        rgb_frame.flags.writeable = True

        raw_landmarks: dict[str, LandmarkPoint] = {}
        if results.pose_landmarks and results.pose_landmarks.landmark:
            for idx, lm in enumerate(results.pose_landmarks.landmark):
                if idx >= len(POSE_LANDMARK_NAMES):
                    break
                name = POSE_LANDMARK_NAMES[idx]
                visibility = float(getattr(lm, "visibility", 0.0))
                presence = float(getattr(lm, "presence", visibility))
                raw_landmarks[name] = LandmarkPoint(
                    name=name,
                    x=float(lm.x),
                    y=float(lm.y),
                    z=float(lm.z),
                    visibility=max(0.0, min(1.0, visibility)),
                    presence=max(0.0, min(1.0, presence)),
                )

        frame_result = build_pose_frame_result(
            raw_landmarks,
            frame_index=frame_index,
            timestamp_sec=timestamp_sec,
            min_visibility=self._min_landmark_visibility,
        )

        if self._smoother is not None:
            frame_result = self._smoother.smooth_frame(frame_result)

        return frame_result

    def close(self) -> None:
        """Close the underlying MediaPipe Pose graph and release resources."""
        if self._pose is not None:
            self._pose.close()
            self._pose = None
        self._closed = True

    def __enter__(self) -> MediaPipePoseDetector:
        self._ensure_initialized()
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.close()
