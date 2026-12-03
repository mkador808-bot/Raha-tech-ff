"""Dedicated regression & live-diagnostics tests for Elbow Extension (ELBOW_EXTENSION).

Covers real-world camera failure modes:
1. Full elbow extension repetition (with realistic EMA alpha=0.35).
2. Partial / incomplete extension rejection.
3. Correct return to starting position & repeated valid repetitions (with 400ms cooldown).
4. Left & right arm selection when BOTH arms are visible and the resting arm has higher visibility
   (ensures mid-rep visibility dips never switch sides to the stationary arm).
5. Upper-body laptop webcam framing where hip is cropped below frame (vis <= 0.65).
6. Shoulder elevation compensation (1-frame jitter vs sustained >=2-frame compensation).
7. Torso instability compensation.
8. Low landmark visibility (<= 0.65) rejection with exact blocking_condition.
9. Tracking interruption (>1.5s dropout resets phase & locked arm cleanly).
10. Real FastAPI WebSocket integration test verifying live diagnostics & rep counting.
"""

from __future__ import annotations

import math
import time

import cv2
import numpy as np
from fastapi.testclient import TestClient

from raha_ai_engine.computer_vision.landmark_detector import build_pose_frame_result
from raha_ai_engine.computer_vision.specialized_analyzers import ElbowExtensionAnalyzer
from raha_ai_engine.schemas.movement import CameraView, LandmarkPoint, PoseFrameResult
from raha_ai_engine.server.cv_api import SessionTokenClaims, create_app, sign_session_token


def _pt(name: str, x: float, y: float, vis: float = 0.95) -> LandmarkPoint:
    return LandmarkPoint(name=name, x=x, y=y, z=0.0, visibility=vis, presence=1.0)


def _arm_landmarks(
    side: str,
    elbow_deg: float,
    *,
    sh_elev_deg: float = 8.0,
    torso_lean_dx: float = 0.0,
    vis: float = 0.95,
    hip_vis: float | None = None,
    wrist_vis: float | None = None,
) -> dict[str, LandmarkPoint]:
    base_x = 0.38 if side == "left" else 0.62
    sx, sy = base_x + torso_lean_dx, 0.30
    hx, hy = base_x, 0.62
    e_rad = math.radians(sh_elev_deg)
    sign = -1.0 if side == "left" else 1.0
    ex = sx + sign * 0.16 * math.sin(e_rad)
    ey = sy + 0.16 * math.cos(e_rad)
    base_angle = math.atan2(sy - ey, sx - ex)
    w_angle = base_angle + math.radians(elbow_deg)
    wx = ex + 0.16 * math.cos(w_angle)
    wy = ey + 0.16 * math.sin(w_angle)
    return {
        f"{side}_shoulder": _pt(f"{side}_shoulder", sx, sy, vis=vis),
        f"{side}_elbow": _pt(f"{side}_elbow", ex, ey, vis=vis),
        f"{side}_wrist": _pt(f"{side}_wrist", wx, wy, vis=wrist_vis if wrist_vis is not None else vis),
        f"{side}_hip": _pt(f"{side}_hip", hx, hy, vis=hip_vis if hip_vis is not None else vis),
    }


def _bilateral_pose(
    left_deg: float,
    right_deg: float,
    *,
    ts: float,
    left_vis: float = 0.90,
    right_vis: float = 0.96,
    left_sh_elev: float = 8.0,
    right_sh_elev: float = 8.0,
    torso_lean_dx: float = 0.0,
    hip_vis: float | None = None,
    left_wrist_vis: float | None = None,
    right_wrist_vis: float | None = None,
) -> PoseFrameResult:
    lms: dict[str, LandmarkPoint] = {}
    lms.update(
        _arm_landmarks(
            "left",
            left_deg,
            sh_elev_deg=left_sh_elev,
            torso_lean_dx=torso_lean_dx,
            vis=left_vis,
            hip_vis=hip_vis,
            wrist_vis=left_wrist_vis,
        )
    )
    lms.update(
        _arm_landmarks(
            "right",
            right_deg,
            sh_elev_deg=right_sh_elev,
            torso_lean_dx=torso_lean_dx,
            vis=right_vis,
            hip_vis=hip_vis,
            wrist_vis=right_wrist_vis,
        )
    )
    return build_pose_frame_result(lms, frame_index=int(ts * 10), timestamp_sec=ts, min_visibility=0.5)


def test_bilateral_active_left_arm_tracks_and_locks_even_when_resting_right_arm_has_higher_visibility() -> None:
    """Reproduces the real-world webcam bug: user moves left arm (vis=0.84) while right arm
    rests straight down at 172 deg with higher visibility (vis=0.97)."""
    analyzer = ElbowExtensionAnalyzer()  # default EMA alpha=0.35
    seq = [172, 170, 140, 105, 70, 50, 48, 48, 85, 130, 165, 172, 174]
    out = None
    completed_side = None
    for i, deg in enumerate(seq):
        # Right arm stays stationary at 172 deg with higher visibility (0.97 vs 0.84)
        pose = _bilateral_pose(deg, 172.0, ts=round(i * 0.25, 2), left_vis=0.84, right_vis=0.97)
        out = analyzer.process_pose_frame(pose, image_width=640, image_height=640)
        if out.rep_completed_this_frame:
            completed_side = out.selected_side
    assert out is not None
    assert out.valid_repetitions == 1
    assert out.invalid_repetitions == 0
    assert completed_side == "left"
    assert out.diagnostics_extra["raw_left_elbow"] is not None
    assert out.diagnostics_extra["raw_right_elbow"] is not None
    assert out.diagnostics_extra["smoothed_left_elbow"] is not None
    assert out.diagnostics_extra["smoothed_right_elbow"] is not None


def test_upper_body_webcam_framing_with_cropped_hips_still_counts_valid_rep() -> None:
    """When laptop webcam crops hips (hip vis=0.35 <= 0.65) but shoulder/elbow/wrist are clear (0.94),
    Elbow Extension must still compute elbow angle and count valid repetitions."""
    analyzer = ElbowExtensionAnalyzer(ema_alpha=1.0)
    seq = [(170.0, 0.2), (120.0, 0.5), (55.0, 0.8), (52.0, 1.1), (110.0, 1.4), (168.0, 1.8)]
    out = None
    for deg, ts in seq:
        pose = _bilateral_pose(170.0, deg, ts=ts, left_vis=0.94, right_vis=0.94, hip_vis=0.35)
        out = analyzer.process_pose_frame(pose, image_width=640, image_height=640)
    assert out is not None
    assert out.is_frame_valid is True
    assert out.valid_repetitions == 1
    assert out.diagnostics_extra["hip_visible"] is False
    assert out.diagnostics_extra["selected_side"] == "right"


def test_partial_extension_rejected_and_repeated_valid_reps_respect_cooldown() -> None:
    analyzer = ElbowExtensionAnalyzer(ema_alpha=1.0, min_cooldown_sec=0.4)

    # 1. Partial extension (stops at 90 deg, never < 65 deg) -> invalid rep
    for deg, ts in [(170.0, 0.2), (125.0, 0.5), (90.0, 0.8), (166.0, 1.2)]:
        inc = analyzer.process_pose_frame(_bilateral_pose(170.0, deg, ts=ts))
    assert inc.valid_repetitions == 0
    assert inc.invalid_repetitions == 1
    assert any(w.code == "INCOMPLETE_ELBOW_EXTENSION" for w in inc.warnings)

    # 2. First valid rep
    for deg, ts in [(170.0, 1.6), (110.0, 1.9), (55.0, 2.2), (50.0, 2.5), (115.0, 2.8), (168.0, 3.2)]:
        rep1 = analyzer.process_pose_frame(_bilateral_pose(170.0, deg, ts=ts))
    assert rep1.valid_repetitions == 1

    # 3. Duplicate rapid rep inside 400ms cooldown -> NOT double-counted
    for deg, ts in [(120.0, 3.25), (50.0, 3.30), (48.0, 3.35), (110.0, 3.40), (168.0, 3.45)]:
        dup = analyzer.process_pose_frame(_bilateral_pose(170.0, deg, ts=ts))
    assert dup.valid_repetitions == 1
    assert "blocked_by_cooldown" in dup.diagnostics_extra["blocking_condition"]

    # 4. Second valid rep after cooldown -> increments to 2
    for deg, ts in [(170.0, 4.0), (115.0, 4.3), (52.0, 4.6), (48.0, 4.9), (115.0, 5.2), (170.0, 5.6)]:
        rep2 = analyzer.process_pose_frame(_bilateral_pose(170.0, deg, ts=ts))
    assert rep2.valid_repetitions == 2


def test_shoulder_elevation_single_frame_jitter_vs_sustained_and_torso_instability() -> None:
    analyzer = ElbowExtensionAnalyzer(ema_alpha=1.0, min_cooldown_sec=0.4)

    # 1. Single-frame jitter spike (>35 deg for 1 frame only) warns immediately but does NOT kill a valid rep
    for deg, elev, ts in [
        (170.0, 8.0, 0.2),
        (115.0, 38.0, 0.5),  # 1-frame spike
        (55.0, 12.0, 0.8),
        (50.0, 12.0, 1.1),
        (115.0, 10.0, 1.4),
        (168.0, 8.0, 1.8),
    ]:
        out1 = analyzer.process_pose_frame(_bilateral_pose(170.0, deg, ts=ts, right_sh_elev=elev))
    assert out1.valid_repetitions == 1

    # 2. Sustained shoulder elevation (>=2 consecutive frames >35 deg) blocks valid rep
    for deg, elev, ts in [
        (170.0, 8.0, 2.4),
        (110.0, 48.0, 2.7),
        (52.0, 48.0, 3.0),
        (50.0, 48.0, 3.3),
        (115.0, 10.0, 3.6),
        (168.0, 8.0, 4.0),
    ]:
        out2 = analyzer.process_pose_frame(_bilateral_pose(170.0, deg, ts=ts, right_sh_elev=elev))
    assert out2.valid_repetitions == 1
    assert out2.invalid_repetitions == 1
    assert "SHOULDER_ELEVATION" in out2.diagnostics_extra["blocking_condition"]

    # 3. Sustained torso instability (>=2 consecutive frames >15 deg) blocks valid rep
    for deg, lean_dx, ts in [
        (170.0, 0.0, 4.6),
        (110.0, 0.14, 4.9),
        (52.0, 0.14, 5.2),
        (50.0, 0.14, 5.5),
        (115.0, 0.0, 5.8),
        (168.0, 0.0, 6.2),
    ]:
        out3 = analyzer.process_pose_frame(
            _bilateral_pose(170.0, deg, ts=ts, torso_lean_dx=lean_dx),
            image_width=640,
            image_height=640,
        )
    assert out3.valid_repetitions == 1
    assert out3.invalid_repetitions == 2
    assert "UPPER_BODY_INSTABILITY" in out3.diagnostics_extra["blocking_condition"]


def test_low_visibility_and_tracking_interruption_reset_cleanly() -> None:
    analyzer = ElbowExtensionAnalyzer(ema_alpha=1.0)

    # Low wrist visibility on both arms -> rejected with exact blocking_condition
    low = analyzer.process_pose_frame(
        _bilateral_pose(120.0, 120.0, ts=0.2, left_wrist_vis=0.45, right_wrist_vis=0.50)
    )
    assert low.is_frame_valid is False
    assert low.has_technique_warning is False
    assert "blocked_by_low_visibility" in low.diagnostics_extra["blocking_condition"]
    assert "wrist=" in low.diagnostics_extra["blocking_condition"]

    # Start a rep (enters MOVING), then drop pose for >1.5s -> resets to START & releases lock
    analyzer.process_pose_frame(_bilateral_pose(170.0, 170.0, ts=1.0))
    moving = analyzer.process_pose_frame(_bilateral_pose(170.0, 110.0, ts=1.3))
    assert moving.phase == "MOVING"

    empty_pose = PoseFrameResult(frame_index=50, timestamp_sec=3.5, detected=False, landmarks={})
    dropped = analyzer.process_pose_frame(empty_pose)
    assert dropped.phase == "START"
    assert dropped.diagnostics_extra["blocking_condition"] == "no_pose_detected"
    assert analyzer._locked_arm is None


def test_elbow_extension_real_fastapi_websocket_live_diagnostics_and_rep_count() -> None:
    """End-to-end WebSocket test verifying live backend diagnostics & immediate rep counting."""

    class _ElbowSeqDetector:
        def __init__(self) -> None:
            # Left arm moves through a full rep while right arm rests at 172 deg with higher visibility
            self._seq = [172, 170, 140, 100, 62, 48, 46, 46, 90, 135, 168, 172, 174]
            self._i = 0

        def process_frame(self, frame, *, frame_index=0, timestamp_sec=0.0, color_space="BGR"):
            deg = self._seq[min(self._i, len(self._seq) - 1)]
            self._i += 1
            return _bilateral_pose(deg, 172.0, ts=timestamp_sec, left_vis=0.85, right_vis=0.97)

        def close(self) -> None:
            pass

    secret = "elbow-extension-live-debug-ws-secret-32chars"
    app = create_app(signing_secret=secret, pose_detector_factory=_ElbowSeqDetector)
    client = TestClient(app)
    now = int(time.time())
    token = sign_session_token(
        SessionTokenClaims(
            session_id="ws-elbow-debug-1",
            patient_id="pat-elbow",
            booking_id="bk-elbow",
            prescription_id="rx-elbow",
            exercise_id="ELBOW_EXTENSION",
            iat=now - 5,
            exp=now + 300,
            camera_view=CameraView.UNKNOWN,
            target_fps=None,
        ),
        secret,
    )
    dummy = np.zeros((64, 64, 3), dtype=np.uint8)
    ok, encoded = cv2.imencode(".jpg", dummy)
    assert ok

    updates = []
    with client.websocket_connect(f"/ws/cv/session?token={token}") as ws:
        started = ws.receive_json()
        assert started["type"] == "session_started"
        for _ in range(13):
            ws.send_bytes(encoded.tobytes())
            msg = ws.receive_json()
            assert msg["type"] == "frame_update"
            updates.append(msg["update"])
        ws.send_json({"type": "finalize"})
        final_msg = ws.receive_json()
        assert final_msg["type"] == "session_summary"

    # Verify all required live diagnostics fields are present from backend analyzer
    sample_diag = updates[-1]["diagnostics"]
    for key in (
        "raw_left_elbow",
        "raw_right_elbow",
        "smoothed_left_elbow",
        "smoothed_right_elbow",
        "selected_side",
        "shoulder_elevation",
        "torso_lean",
        "landmark_visibility",
        "phase",
        "previous_phase",
        "analyzer_status",
        "last_transition_reason",
        "valid_repetitions",
        "blocking_condition",
    ):
        assert key in sample_diag, f"Missing live diagnostic key: {key}"

    assert updates[-1]["valid_repetitions"] >= 1
    assert final_msg["summary"]["repetition_summary"]["valid_repetitions"] >= 1
