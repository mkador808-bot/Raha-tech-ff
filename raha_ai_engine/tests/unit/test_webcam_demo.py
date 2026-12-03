"""Mocked-camera unit test for the local webcam CV demo."""

from __future__ import annotations

import math

import numpy as np
import pytest

from raha_ai_engine.computer_vision import PoseDetectorProtocol, build_pose_frame_result
from raha_ai_engine.exercises import ExerciseRegistry
from raha_ai_engine.schemas.common import DataProvenance
from raha_ai_engine.schemas.movement import CameraView, LandmarkPoint, PoseFrameResult
from raha_ai_engine.scripts.run_webcam_demo import (
    resolve_side_and_camera_view,
    run_webcam_demo,
)


class _MockVideoCapture:
    """Minimal mocked OpenCV VideoCapture returning synthetic BGR frames."""

    def __init__(self, num_frames: int, *, opened: bool = True) -> None:
        self._num_frames = num_frames
        self._opened = opened
        self._idx = 0
        self.released = False

    def isOpened(self) -> bool:
        return self._opened

    def read(self) -> tuple[bool, np.ndarray | None]:
        if not self._opened or self._idx >= self._num_frames:
            return False, None
        self._idx += 1
        return True, np.zeros((240, 320, 3), dtype=np.uint8)

    def release(self) -> None:
        self.released = True


class _MockPoseDetector(PoseDetectorProtocol):
    """Returns a simple scripted knee angle sequence for demo testing."""

    def __init__(self, angles: list[float]) -> None:
        self._angles = angles
        self._i = 0

    def process_frame(
        self,
        frame: np.ndarray,
        *,
        frame_index: int = 0,
        timestamp_sec: float = 0.0,
        color_space: str = "BGR",
    ) -> PoseFrameResult:
        deg = self._angles[min(self._i, len(self._angles) - 1)]
        self._i += 1
        rad = math.radians(deg)
        kx, ky = 0.5, 0.7
        landmarks = {
            "nose": LandmarkPoint(name="nose", x=0.5, y=0.15, visibility=0.95),
            "right_shoulder": LandmarkPoint(name="right_shoulder", x=0.5, y=0.30, visibility=0.95),
            "right_hip": LandmarkPoint(name="right_hip", x=0.5, y=0.50, visibility=0.95),
            "right_knee": LandmarkPoint(name="right_knee", x=kx, y=ky, visibility=0.95),
            "right_ankle": LandmarkPoint(
                name="right_ankle",
                x=kx + 0.2 * math.sin(rad),
                y=ky - 0.2 * math.cos(rad),
                visibility=0.95,
            ),
        }
        res = build_pose_frame_result(landmarks, frame_index=frame_index, timestamp_sec=timestamp_sec)
        return res.model_copy(update={"estimated_camera_view": CameraView.SIDE_RIGHT})

    def close(self) -> None:
        pass


def test_webcam_demo_runs_and_releases_mocked_camera() -> None:
    mock_cap = _MockVideoCapture(num_frames=8)
    detector = _MockPoseDetector([90.0, 110.0, 140.0, 165.0, 165.0, 130.0, 100.0, 90.0])

    summary = run_webcam_demo(
        exercise_id="seated_knee_extension",
        target_fps=None,
        headless=True,
        capture_factory=lambda _idx: mock_cap,
        pose_detector=detector,
    )

    assert mock_cap.released is True
    assert summary.exercise_id == "seated_knee_extension"
    assert summary.camera_view == CameraView.SIDE_RIGHT
    assert summary.frames_processed == 8
    assert summary.provenance == DataProvenance.ESTIMATED_2D_CV
    assert summary.rom_summary.calculation_method == "2d_three_point_pixel_scaled_angle"
    # On 320x240 (4:3) frames, normalized 90->165 deg maps to 90.0->160.34 deg (70.34 deg ROM)
    assert summary.rom_summary.estimated_rom == pytest.approx(70.34, abs=0.2)


def test_webcam_demo_raises_clean_error_when_camera_unavailable() -> None:
    bad_cap = _MockVideoCapture(num_frames=0, opened=False)
    with pytest.raises(RuntimeError, match="Could not open webcam"):
        run_webcam_demo(
            exercise_id="seated_knee_extension",
            headless=True,
            capture_factory=lambda _idx: bad_cap,
        )
    assert bad_cap.released is True


def test_side_and_camera_view_alignment_preserves_explicit_side() -> None:
    cfg = ExerciseRegistry().get("seated_knee_extension")

    # Default aligns right side with side_right (never mismatched side_left + right)
    assert resolve_side_and_camera_view(cfg, side=None, camera_view=None) == (
        "right",
        CameraView.SIDE_RIGHT,
    )
    # Selecting side_left without explicit side aligns active side to left
    assert resolve_side_and_camera_view(
        cfg, side=None, camera_view=CameraView.SIDE_LEFT
    ) == ("left", CameraView.SIDE_LEFT)
    # Explicit left side aligns default view to side_left
    assert resolve_side_and_camera_view(cfg, side="left", camera_view=None) == (
        "left",
        CameraView.SIDE_LEFT,
    )
    # Explicit user side selection is preserved even when a specific view is passed
    assert resolve_side_and_camera_view(
        cfg, side="right", camera_view=CameraView.SIDE_LEFT
    ) == ("right", CameraView.SIDE_LEFT)
