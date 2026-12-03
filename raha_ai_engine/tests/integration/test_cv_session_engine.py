"""Integration tests for Phase 2F: Real-Time Exercise Session Engine.

Uses synthetic frame buffers, programmatically created OpenCV video files, and
injectable synthetic pose detectors (plus an offline MediaPipe smoke test) to
verify the complete integrated pipeline without requiring a live physical webcam.
"""

from __future__ import annotations

import math
from pathlib import Path

import cv2
import numpy as np
import pytest

from raha_ai_engine.computer_vision import (
    ExerciseSessionEngine,
    ExerciseSessionSummary,
    MediaPipePoseDetector,
    PoseDetectorProtocol,
    SessionFrameUpdate,
    build_pose_frame_result,
)
from raha_ai_engine.exercises import ExerciseRegistry
from raha_ai_engine.schemas.common import CLINICAL_DISCLAIMER, DataProvenance, ReviewStatus
from raha_ai_engine.schemas.movement import CameraView, LandmarkPoint, MovementPhase, PoseFrameResult


def _lm(name: str, x: float, y: float, visibility: float = 0.95) -> LandmarkPoint:
    return LandmarkPoint(name=name, x=x, y=y, z=0.0, visibility=visibility, presence=visibility)


def _knee_pose_for_angle(
    knee_deg: float, *, frame_index: int, timestamp_sec: float, view: CameraView = CameraView.SIDE_RIGHT
) -> PoseFrameResult:
    """Create a synthetic side-view pose with an exact right knee angle."""
    hx, hy = 0.50, 0.50
    kx, ky = 0.50, 0.70
    # Vector knee -> hip is (0, -1). Rotate by knee_deg to place ankle.
    rad = math.radians(knee_deg)
    ax = kx + 0.20 * math.sin(rad)
    ay = ky - 0.20 * math.cos(rad)
    landmarks = {
        "nose": _lm("nose", 0.50, 0.14),
        "right_shoulder": _lm("right_shoulder", 0.50, 0.28),
        "right_hip": _lm("right_hip", hx, hy),
        "right_knee": _lm("right_knee", kx, ky),
        "right_ankle": _lm("right_ankle", ax, ay),
    }
    res = build_pose_frame_result(landmarks, frame_index=frame_index, timestamp_sec=timestamp_sec)
    return res.model_copy(update={"estimated_camera_view": view})


class _ScriptedPoseDetector(PoseDetectorProtocol):
    """Deterministic test double returning scripted knee angles per processed frame."""

    def __init__(self, angle_sequence: list[float | None], view: CameraView = CameraView.SIDE_RIGHT) -> None:
        self._angles = angle_sequence
        self._view = view
        self._idx = 0
        self.closed = False

    def process_frame(
        self,
        frame: np.ndarray,
        *,
        frame_index: int = 0,
        timestamp_sec: float = 0.0,
        color_space: str = "BGR",
    ) -> PoseFrameResult:
        angle = self._angles[self._idx] if self._idx < len(self._angles) else None
        self._idx += 1
        if angle is None:
            return build_pose_frame_result({}, frame_index=frame_index, timestamp_sec=timestamp_sec)
        return _knee_pose_for_angle(
            angle, frame_index=frame_index, timestamp_sec=timestamp_sec, view=self._view
        )

    def close(self) -> None:
        self.closed = True


def _write_synthetic_video(path: Path, *, num_frames: int = 30, fps: float = 10.0) -> Path:
    fourcc = cv2.VideoWriter_fourcc(*"MJPG")
    writer = cv2.VideoWriter(str(path), fourcc, fps, (160, 120))
    assert writer.isOpened(), f"Could not create synthetic test video at {path}"
    try:
        for i in range(num_frames):
            frame = np.full((120, 160, 3), fill_value=(i * 5) % 255, dtype=np.uint8)
            writer.write(frame)
    finally:
        writer.release()
    return path


def test_realtime_frame_stream_full_session_pipeline() -> None:
    cfg = ExerciseRegistry().get("seated_knee_extension")
    # Two clean repetitions: 90 -> 165 -> 90 (each ~2.5s)
    rep_cycle = [90.0, 110.0, 135.0, 165.0, 165.0, 135.0, 110.0, 90.0, 90.0]
    angles: list[float | None] = [90.0, 90.0] + rep_cycle + rep_cycle
    detector = _ScriptedPoseDetector(angles, view=CameraView.SIDE_RIGHT)

    dummy_frame = np.zeros((120, 160, 3), dtype=np.uint8)
    updates: list[SessionFrameUpdate] = []

    with ExerciseSessionEngine(
        cfg,
        patient_id="SYNTHETIC-PAT-001",
        camera_view=CameraView.SIDE_RIGHT,
        pose_detector=detector,
    ) as engine:
        for i in range(len(angles)):
            upd = engine.process_frame(dummy_frame, timestamp_sec=round(i * 0.3, 3))
            updates.append(upd)
        summary = engine.finalize()

    assert isinstance(summary, ExerciseSessionSummary)
    assert summary.exercise_id == "seated_knee_extension"
    assert summary.patient_id == "SYNTHETIC-PAT-001"
    assert summary.camera_view_supported is True
    assert summary.evaluation_reliable is True
    assert summary.provenance == DataProvenance.ESTIMATED_2D_CV
    assert summary.review_status == ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW
    assert summary.disclaimer == CLINICAL_DISCLAIMER
    assert summary.repetition_summary.valid_repetitions == 2
    assert summary.repetition_summary.invalid_repetitions == 0
    assert summary.rom_summary.estimated_rom is not None
    assert summary.rom_summary.estimated_rom >= 70.0
    assert summary.rom_summary.provenance == DataProvenance.ESTIMATED_2D_CV
    assert any(u.rep_completed_this_frame for u in updates)
    assert any(u.phase == MovementPhase.PEAK for u in updates)
    # Injected detector is caller-owned, so engine does not forcibly close it
    assert detector.closed is False


def test_prerecorded_video_file_and_fps_throttling(tmp_path: Path) -> None:
    video_path = _write_synthetic_video(tmp_path / "synthetic_rehab.avi", num_frames=60, fps=20.0)
    cfg = ExerciseRegistry().get("seated_knee_extension")

    # At target_fps=5.0 on a 20 FPS video (60 frames = 3.0s), 15 frames are processed (dt=0.2s)
    # Rep lasts 0.2s -> 2.4s (2.2s >= min_rep_duration_sec=1.5s)
    angles: list[float | None] = [
        90.0, 90.0, 115.0, 130.0, 150.0, 165.0, 168.0, 165.0, 150.0, 135.0, 115.0, 100.0, 90.0, 90.0, 90.0
    ]
    detector = _ScriptedPoseDetector(angles, view=CameraView.SIDE_RIGHT)

    with ExerciseSessionEngine(
        cfg,
        camera_view=CameraView.SIDE_RIGHT,
        target_fps=5.0,
        pose_detector=detector,
    ) as engine:
        summary = engine.process_video_file(video_path)

    assert summary.total_frames_received == 60
    assert summary.frames_processed == 15
    assert summary.frames_skipped_by_fps == 45
    assert summary.repetition_summary.valid_repetitions == 1
    assert summary.duration_sec == pytest.approx(2.95, abs=0.1)


def test_offline_mediapipe_video_integration_and_cleanup(tmp_path: Path) -> None:
    video_path = _write_synthetic_video(tmp_path / "blank_mp_test.avi", num_frames=4, fps=10.0)
    cfg = ExerciseRegistry().get("seated_knee_extension")

    # Uses real default offline MediaPipePoseDetector(model_complexity=1)
    with ExerciseSessionEngine(cfg, camera_view=CameraView.SIDE_RIGHT) as engine:
        summary = engine.process_video_file(video_path)

    assert summary.total_frames_received == 4
    assert summary.frames_processed == 4
    assert summary.valid_frames == 0
    assert summary.evaluation_reliable is False
    # Calling process_frame after context manager exit raises RuntimeError
    with pytest.raises(RuntimeError):
        engine.process_frame(np.zeros((120, 160, 3), dtype=np.uint8))


def test_camera_failures_invalid_frames_interruptions_and_unsupported_view(tmp_path: Path) -> None:
    cfg = ExerciseRegistry().get("seated_knee_extension")

    # 1. Missing video file handled safely with structured warning
    with ExerciseSessionEngine(cfg, pose_detector=_ScriptedPoseDetector([])) as engine:
        missing_summary = engine.process_video_file(tmp_path / "missing_video.mp4")
    assert missing_summary.evaluation_reliable is False
    assert any(w.code == "VIDEO_FILE_NOT_FOUND" for w in missing_summary.warnings)

    # 2. Corrupted/unopenable video file handled safely
    bad_video = tmp_path / "corrupt.avi"
    bad_video.write_bytes(b"not-a-valid-video")
    with ExerciseSessionEngine(cfg, pose_detector=_ScriptedPoseDetector([])) as engine:
        bad_summary = engine.process_video_file(bad_video)
    assert bad_summary.evaluation_reliable is False
    assert any(w.code == "VIDEO_OPEN_FAILED" for w in bad_summary.warnings)

    # 3. Invalid/None frames mid-rep cause safe interruption without crashing
    detector = _ScriptedPoseDetector([90.0, 130.0], view=CameraView.SIDE_RIGHT)
    dummy = np.zeros((120, 160, 3), dtype=np.uint8)
    with ExerciseSessionEngine(
        cfg,
        camera_view=CameraView.SIDE_RIGHT,
        pose_detector=detector,
        max_dropout_sec=1.0,
    ) as engine:
        engine.process_frame(dummy, timestamp_sec=0.0)
        engine.process_frame(dummy, timestamp_sec=0.4)
        upd_invalid = engine.process_frame(None, timestamp_sec=2.0)
        assert upd_invalid.is_frame_valid is False
        assert upd_invalid.phase == MovementPhase.INTERRUPTED
        assert upd_invalid.interrupted_attempts == 1

    # 4. Unsupported camera view suspends evaluation honestly
    front_detector = _ScriptedPoseDetector([90.0, 165.0, 90.0], view=CameraView.FRONT)
    with ExerciseSessionEngine(
        cfg,
        camera_view=CameraView.FRONT,
        pose_detector=front_detector,
    ) as engine:
        upd = engine.process_frame(dummy, timestamp_sec=0.0)
        assert upd.camera_view_supported is False
        assert upd.primary_joint_angle is None
        front_summary = engine.finalize()
    assert front_summary.camera_view_supported is False
    assert front_summary.evaluation_reliable is False


def test_rom_and_repetition_counter_use_consistent_pixel_scaled_angles_on_16_9() -> None:
    """Regression test: finalize() must pass stored frame dimensions (1280x720)
    to MovementQualityAnalyzer so ROMAnalyzer and RepetitionCounter compute
    identical pixel-scaled 2D joint angles.
    """
    cfg = ExerciseRegistry().get("seated_knee_extension")
    rep_cycle = [90.0, 115.0, 140.0, 168.0, 168.0, 140.0, 115.0, 90.0, 90.0]
    detector = _ScriptedPoseDetector([90.0, 90.0] + rep_cycle, view=CameraView.SIDE_RIGHT)
    frame_16_9 = np.zeros((720, 1280, 3), dtype=np.uint8)

    observed_update_angles: list[float] = []
    with ExerciseSessionEngine(
        cfg,
        camera_view=CameraView.SIDE_RIGHT,
        pose_detector=detector,
    ) as engine:
        for i in range(len(rep_cycle) + 2):
            upd = engine.process_frame(frame_16_9, timestamp_sec=round(i * 0.3, 3))
            if upd.primary_joint_angle and upd.primary_joint_angle.angle_degrees is not None:
                observed_update_angles.append(upd.primary_joint_angle.angle_degrees)
        summary = engine.finalize()

    expected_pixel_rom = round(max(observed_update_angles) - min(observed_update_angles), 2)
    assert summary.rom_summary.calculation_method == "2d_three_point_pixel_scaled_angle"
    assert summary.rom_summary.estimated_rom == pytest.approx(expected_pixel_rom, abs=0.05)
    assert summary.repetition_summary.valid_repetitions == 1
    rep_event = summary.repetition_summary.events[0]
    assert rep_event.estimated_rom == pytest.approx(expected_pixel_rom, abs=0.05)
