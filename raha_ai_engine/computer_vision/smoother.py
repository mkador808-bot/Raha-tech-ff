"""Causal Exponential Moving Average (EMA) smoothing for real-time landmarks.

Designed for low-latency real-time webcam processing (strictly causal: zero
future-frame lookahead). Missing or low-visibility landmarks are handled safely
and smoothed state resets automatically after prolonged tracking dropouts.
"""

from __future__ import annotations

import math

from raha_ai_engine.computer_vision.coordinates import is_finite_point
from raha_ai_engine.schemas.movement import LandmarkPoint, PoseFrameResult


class CausalEMASmoother:
    """Per-landmark causal Exponential Moving Average smoother.

    Formula:
        s_t = alpha * x_t + (1 - alpha) * s_{t-1}

    Higher `alpha` reacts faster with less smoothing; lower `alpha` smooths more
    strongly. `alpha = 1.0` acts as a pass-through for valid landmarks.
    """

    def __init__(
        self,
        *,
        alpha: float = 0.4,
        min_visibility: float = 0.5,
        max_missing_frames: int = 5,
    ) -> None:
        if not (0.0 < alpha <= 1.0):
            raise ValueError(f"alpha must be in (0.0, 1.0], got {alpha}.")
        if not (0.0 <= min_visibility <= 1.0):
            raise ValueError(
                f"min_visibility must be in [0.0, 1.0], got {min_visibility}."
            )
        if max_missing_frames < 0:
            raise ValueError(
                f"max_missing_frames must be >= 0, got {max_missing_frames}."
            )

        self._alpha = alpha
        self._min_visibility = min_visibility
        self._max_missing_frames = max_missing_frames
        self._state: dict[str, LandmarkPoint] = {}
        self._missing_counts: dict[str, int] = {}

    @property
    def alpha(self) -> float:
        return self._alpha

    @property
    def min_visibility(self) -> float:
        return self._min_visibility

    def reset(self) -> None:
        """Clear all accumulated filter state (e.g., when starting a new session)."""
        self._state.clear()
        self._missing_counts.clear()

    def _increment_missing(self, name: str) -> None:
        count = self._missing_counts.get(name, 0) + 1
        self._missing_counts[name] = count
        if count > self._max_missing_frames:
            self._state.pop(name, None)

    def smooth_landmarks(
        self, landmarks: dict[str, LandmarkPoint]
    ) -> dict[str, LandmarkPoint]:
        """Smooth a dictionary of landmarks causally without mutating inputs."""
        smoothed: dict[str, LandmarkPoint] = {}

        # Track landmarks that were previously seen but are absent in this frame
        for prev_name in list(self._state.keys()):
            if prev_name not in landmarks:
                self._increment_missing(prev_name)

        for name, lm in landmarks.items():
            valid_coords = (
                is_finite_point(lm.x, lm.y)
                and math.isfinite(lm.z)
                and math.isfinite(lm.visibility)
            )
            if not valid_coords or lm.visibility < self._min_visibility:
                self._increment_missing(name)
                # Preserve original low-visibility/unsmoothed point (if finite) so
                # downstream visibility checks still see the true low visibility.
                if valid_coords:
                    smoothed[name] = lm.model_copy()
                continue

            self._missing_counts[name] = 0
            prev = self._state.get(name)
            if prev is None or self._alpha == 1.0:
                new_point = lm.model_copy()
            else:
                a = self._alpha
                one_minus_a = 1.0 - a
                new_point = LandmarkPoint(
                    name=lm.name,
                    x=a * lm.x + one_minus_a * prev.x,
                    y=a * lm.y + one_minus_a * prev.y,
                    z=a * lm.z + one_minus_a * prev.z,
                    visibility=lm.visibility,
                    presence=lm.presence,
                )

            self._state[name] = new_point
            smoothed[name] = new_point

        return smoothed

    def smooth_frame(self, frame_result: PoseFrameResult) -> PoseFrameResult:
        """Return a copy of `PoseFrameResult` with causally smoothed landmarks."""
        if not frame_result.detected or not frame_result.landmarks:
            for prev_name in list(self._state.keys()):
                self._increment_missing(prev_name)
            return frame_result.model_copy(deep=True)

        smoothed_landmarks = self.smooth_landmarks(frame_result.landmarks)
        return frame_result.model_copy(
            update={"landmarks": smoothed_landmarks},
            deep=True,
        )
