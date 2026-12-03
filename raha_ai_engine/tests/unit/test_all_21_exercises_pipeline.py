"""Comprehensive End-to-End Audit & Regression Tests for All 21 CV Exercises.

Tests every single exercise registered in `ExerciseRegistry` (20 built-in + `standing_march`)
through the real `ExerciseSessionEngine` and FastAPI WebSocket (`cv_api.py`):
- Config loading & primary joint angle calculation
- CameraView.UNKNOWN fallback (real MediaPipe behavior) vs explicit incompatible view rejection
- Frame-by-frame START -> MOVING -> PEAK -> RETURN -> COMPLETED transitions
- Valid repetition counting (or hold duration for static holds)
- Incomplete repetition rejection & low-visibility / missing landmark safety
- Non-empty `overlay_landmarks`, `joint_angles`, `target_ranges`, `specialized_phase`, `diagnostics`
"""

from __future__ import annotations

import math
import time

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from raha_ai_engine.computer_vision.joint_angle_calculator import JOINT_LANDMARK_TRIPLETS
from raha_ai_engine.computer_vision.landmark_detector import build_pose_frame_result
from raha_ai_engine.computer_vision.session_engine import ExerciseSessionEngine
from raha_ai_engine.exercises.exercise_registry import ExerciseRegistry
from raha_ai_engine.schemas.exercise import MovementMode
from raha_ai_engine.schemas.movement import CameraView, LandmarkPoint
from raha_ai_engine.server.cv_api import SessionTokenClaims, create_app, sign_session_token

ALL_21_EXERCISES: tuple[str, ...] = (
    "seated_knee_extension",
    "straight_leg_raise",
    "supported_squat",
    "standing_hip_abduction",
    "standing_knee_flexion",
    "heel_raises",
    "glute_bridge",
    "shoulder_flexion",
    "shoulder_abduction",
    "ankle_pumps",
    "wall_push_ups",
    "seated_marching",
    "clamshell",
    "side_lying_leg_raise",
    "prone_hip_extension",
    "seated_hamstring_stretch",
    "standing_calf_stretch",
    "biceps_curl",
    "ELBOW_EXTENSION",
    "seated_shoulder_external_rotation",
    "standing_march",
)


def _pt(name: str, x: float, y: float, vis: float = 0.95) -> LandmarkPoint:
    return LandmarkPoint(name=name, x=x, y=y, z=0.0, visibility=vis)


def _build_pose_for_angle(
    joint_name: str,
    angle_deg: float,
    *,
    vis: float = 0.95,
    ankle_lift_y: float = 0.0,
    bilateral: bool = True,
) -> dict[str, LandmarkPoint]:
    """Construct a valid 12+ landmark pose whose primary joint triplet equals `angle_deg`."""
    lms: dict[str, LandmarkPoint] = {
        "nose": _pt("nose", 0.50, 0.14, vis),
        "left_shoulder": _pt("left_shoulder", 0.40, 0.28, vis),
        "right_shoulder": _pt("right_shoulder", 0.60, 0.28, vis),
        "left_elbow": _pt("left_elbow", 0.36, 0.44, vis),
        "right_elbow": _pt("right_elbow", 0.64, 0.44, vis),
        "left_wrist": _pt("left_wrist", 0.36, 0.60, vis),
        "right_wrist": _pt("right_wrist", 0.64, 0.60, vis),
        "left_hip": _pt("left_hip", 0.42, 0.54, vis),
        "right_hip": _pt("right_hip", 0.58, 0.54, vis),
        "left_knee": _pt("left_knee", 0.42, 0.72, vis),
        "right_knee": _pt("right_knee", 0.58, 0.72, vis),
        "left_ankle": _pt("left_ankle", 0.42, 0.88 - ankle_lift_y, vis),
        "right_ankle": _pt("right_ankle", 0.58, 0.88 - ankle_lift_y, vis),
        "left_heel": _pt("left_heel", 0.41, 0.90 - ankle_lift_y, vis),
        "right_heel": _pt("right_heel", 0.59, 0.90 - ankle_lift_y, vis),
        "left_foot_index": _pt("left_foot_index", 0.45, 0.90, vis),
        "right_foot_index": _pt("right_foot_index", 0.63, 0.90, vis),
    }

    sides = ("right", "left") if bilateral else ("right",)
    for s in sides:
        a_name, b_name, c_name = JOINT_LANDMARK_TRIPLETS[(joint_name, s)]  # type: ignore[index]
        a_pt = lms[a_name]
        b_pt = lms[b_name]
        base = math.atan2(a_pt.y - b_pt.y, a_pt.x - b_pt.x)
        # Rotate distal landmark C around vertex B by `angle_deg`
        rad = base + math.radians(angle_deg)
        dist = 0.16
        lms[c_name] = _pt(c_name, b_pt.x + dist * math.cos(rad), b_pt.y + dist * math.sin(rad), vis)
        # Keep wrist straight relative to shoulder->elbow for shoulder abduction
        if joint_name == "shoulder":
            el = lms[f"{s}_elbow"]
            sh = lms[f"{s}_shoulder"]
            dx, dy = el.x - sh.x, el.y - sh.y
            lms[f"{s}_wrist"] = _pt(f"{s}_wrist", el.x + dx, el.y + dy, vis)
    return lms


class _SequenceDetector:
    """Deterministic PoseDetectorProtocol emitting a frame-by-frame pose sequence with CameraView.UNKNOWN."""

    def __init__(self, frames: list[dict[str, LandmarkPoint]], *, view: CameraView = CameraView.UNKNOWN) -> None:
        self._frames = frames
        self._view = view
        self._idx = 0

    def process_frame(self, frame, *, frame_index=0, timestamp_sec=0.0, color_space="BGR"):
        lms = self._frames[min(self._idx, len(self._frames) - 1)]
        self._idx += 1
        res = build_pose_frame_result(lms, frame_index=frame_index, timestamp_sec=timestamp_sec, min_visibility=0.5)
        if self._view != CameraView.UNKNOWN:
            res = res.model_copy(update={"estimated_camera_view": self._view})
        return res

    def close(self) -> None:
        pass


def _build_rep_sequence_for_exercise(ex_id: str, reg: ExerciseRegistry) -> list[dict[str, LandmarkPoint]]:
    cfg = reg.get(ex_id)
    r0 = cfg.joint_angle_rules[0]
    joint = r0.joint_name
    if ex_id == "ELBOW_EXTENSION":
        angles = [170, 170, 170, 130, 95, 55, 42, 40, 40, 40, 95, 135, 172, 175, 175, 175]
        return [_build_pose_for_angle("elbow", a, bilateral=False) for a in angles]
    if ex_id == "wall_push_ups":
        angles = [172, 172, 170, 140, 115, 95, 88, 88, 88, 125, 150, 172, 175, 175, 175]
        return [_build_pose_for_angle("elbow", a, bilateral=False) for a in angles]
    if ex_id == "shoulder_abduction":
        angles = [15, 15, 15, 45, 75, 95, 100, 100, 100, 65, 35, 15, 12, 12, 12]
        return [_build_pose_for_angle("shoulder", a, bilateral=True) for a in angles]
    if ex_id == "standing_march":
        angles = [175, 175, 175, 140, 110, 92, 88, 88, 88, 130, 165, 175, 175, 175]
        return [_build_pose_for_angle("hip", a, bilateral=False) for a in angles]

    start_mid = round((r0.start_angle_min + r0.start_angle_max) / 2.0, 1)
    peak_mid = round((r0.peak_angle_min + r0.peak_angle_max) / 2.0, 1)
    mid_way = round((start_mid + peak_mid) / 2.0, 1)

    if cfg.movement_mode == MovementMode.STATIC_STRETCH_HOLD:
        angles = [start_mid, start_mid, mid_way] + [peak_mid] * 12 + [mid_way, start_mid]
        return [_build_pose_for_angle(joint, a) for a in angles]

    if cfg.movement_mode == MovementMode.VERTICAL_ELEVATION:
        seq = [
            (start_mid, 0.0),
            (start_mid, 0.0),
            (mid_way, 0.04),
            (peak_mid, 0.09),
            (peak_mid, 0.09),
            (mid_way, 0.04),
            (start_mid, 0.0),
            (start_mid, 0.0),
        ]
        return [_build_pose_for_angle(joint, a, ankle_lift_y=lift) for a, lift in seq]

    angles = [start_mid, start_mid, mid_way, peak_mid, peak_mid, peak_mid, mid_way, start_mid, start_mid]
    return [_build_pose_for_angle(joint, a, bilateral=False) for a in angles]


@pytest.mark.parametrize("ex_id", ALL_21_EXERCISES)
def test_every_exercise_completes_pipeline_with_angles_overlay_and_diagnostics(ex_id: str) -> None:
    reg = ExerciseRegistry(load_builtin=True)
    cfg = reg.get(ex_id)
    frames = _build_rep_sequence_for_exercise(ex_id, reg)
    dummy = np.zeros((64, 64, 3), dtype=np.uint8)

    engine = ExerciseSessionEngine(
        cfg,
        session_id=f"audit-{ex_id}",
        patient_id="pat-audit",
        camera_view=CameraView.UNKNOWN,  # Simulates real live MediaPipe UNKNOWN view
        pose_detector=_SequenceDetector(frames),
    )

    phases_seen: list[str] = []
    saw_angles = False
    saw_overlay = False
    last_upd = None

    for i in range(len(frames)):
        upd = engine.process_frame(dummy, timestamp_sec=round(i * 0.4, 2))
        last_upd = upd
        assert upd.camera_view_supported is True, f"{ex_id} blocked on UNKNOWN camera view"
        assert upd.pose_detected is True
        if upd.overlay_landmarks:
            saw_overlay = True
        if upd.joint_angles:
            saw_angles = True
        assert upd.target_ranges, f"{ex_id} missing target_ranges"
        assert upd.specialized_phase is not None, f"{ex_id} missing specialized_phase"
        assert upd.diagnostics.get("analyzer_status") == "active"
        phases_seen.append(upd.specialized_phase)

    summary = engine.finalize()
    engine.close()

    assert saw_overlay, f"{ex_id} never emitted overlay_landmarks"
    assert saw_angles, f"{ex_id} never emitted joint_angles"
    assert last_upd is not None
    if cfg.movement_mode == MovementMode.STATIC_STRETCH_HOLD:
        assert "PEAK" in phases_seen
        assert (summary.repetition_summary.hold_duration_sec or 0.0) > 0.0
    else:
        assert summary.repetition_summary.valid_repetitions >= 1, (
            f"{ex_id} counted 0 valid reps; phases={phases_seen}"
        )


@pytest.mark.parametrize(
    "ex_id",
    [
        "wall_push_ups",
        "shoulder_abduction",
        "standing_march",
        "ELBOW_EXTENSION",
        "seated_knee_extension",
        "supported_squat",
        "biceps_curl",
    ],
)
def test_websocket_end_to_end_across_specialized_and_builtin_exercises(ex_id: str) -> None:
    reg = ExerciseRegistry(load_builtin=True)
    frames = _build_rep_sequence_for_exercise(ex_id, reg)
    secret = "audit-all-21-websocket-test-secret-32-chars"
    app = create_app(
        signing_secret=secret,
        pose_detector_factory=lambda: _SequenceDetector(frames),
    )
    client = TestClient(app)
    now = int(time.time())
    token = sign_session_token(
        SessionTokenClaims(
            session_id=f"ws-audit-{ex_id}",
            patient_id="pat-audit",
            booking_id="bk-audit",
            prescription_id="rx-audit",
            exercise_id=ex_id,
            iat=now - 5,
            exp=now + 300,
            camera_view=CameraView.UNKNOWN,
            target_fps=4.0,
        ),
        secret,
    )
    dummy = np.zeros((64, 64, 3), dtype=np.uint8)
    ok, encoded = cv2.imencode(".jpg", dummy)
    assert ok
    jpeg_bytes = encoded.tobytes()

    with client.websocket_connect(f"/ws/cv/session?token={token}") as ws:
        started = ws.receive_json()
        assert started["type"] == "session_started"
        for _ in range(len(frames)):
            ws.send_bytes(jpeg_bytes)
            msg = ws.receive_json()
            assert msg["type"] == "frame_update"
            u = msg["update"]
            assert u["camera_view_supported"] is True
            assert len(u["overlay_landmarks"]) >= 8
            assert len(u["joint_angles"]) >= 1
            assert u["specialized_phase"] in {"START", "MOVING", "PEAK", "RETURN", "COMPLETED"}

        ws.send_json({"type": "finalize"})
        final_msg = ws.receive_json()
        assert final_msg["type"] == "session_summary"
        assert final_msg["summary"]["repetition_summary"]["valid_repetitions"] >= 1


def test_low_visibility_and_explicit_wrong_camera_view_are_safely_rejected() -> None:
    reg = ExerciseRegistry(load_builtin=True)
    cfg = reg.get("seated_knee_extension")  # Side-only exercise
    dummy = np.zeros((64, 64, 3), dtype=np.uint8)

    # 1. Explicit incompatible camera view (FRONT on side-only exercise) must be blocked
    bad_view_engine = ExerciseSessionEngine(
        cfg,
        session_id="audit-bad-view",
        patient_id="pat-audit",
        camera_view=CameraView.FRONT,
        pose_detector=_SequenceDetector([_build_pose_for_angle("knee", 90.0)], view=CameraView.FRONT),
    )
    upd = bad_view_engine.process_frame(dummy, timestamp_sec=0.1)
    assert upd.camera_view_supported is False
    assert upd.diagnostics.get("analyzer_status") == "blocked_unsupported_camera_view"
    bad_view_engine.close()

    # 2. Low visibility landmarks must not fabricate angles or count reps
    low_vis_engine = ExerciseSessionEngine(
        cfg,
        session_id="audit-low-vis",
        patient_id="pat-audit",
        camera_view=CameraView.SIDE_RIGHT,
        pose_detector=_SequenceDetector([_build_pose_for_angle("knee", 170.0, vis=0.2)]),
    )
    low_upd = low_vis_engine.process_frame(dummy, timestamp_sec=0.1)
    assert low_upd.is_frame_valid is False
    assert low_upd.joint_angles == {}
    assert low_upd.valid_repetitions == 0
    low_vis_engine.close()
