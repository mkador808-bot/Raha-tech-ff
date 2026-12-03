"""Focused unit tests for the 3 dedicated biomechanical exercise analyzers."""

from __future__ import annotations

import math

from raha_ai_engine.computer_vision.landmark_detector import build_pose_frame_result
from raha_ai_engine.computer_vision.specialized_analyzers import (
    ElbowExtensionAnalyzer,
    ShoulderAbductionAnalyzer,
    StandingMarchAnalyzer,
    WallPushupsAnalyzer,
    calculateAngle,
    calculate_angle,
)
from raha_ai_engine.exercises.exercise_registry import ExerciseRegistry
from raha_ai_engine.schemas.movement import LandmarkPoint


def _pt(name: str, x: float, y: float, vis: float = 0.95) -> LandmarkPoint:
    return LandmarkPoint(name=name, x=x, y=y, z=0.0, visibility=vis)


def _pose(lms: dict[str, LandmarkPoint], ts: float, idx: int = 0):
    return build_pose_frame_result(lms, frame_index=idx, timestamp_sec=ts, min_visibility=0.5)


def test_calculate_angle_valid_and_invalid_inputs() -> None:
    assert calculateAngle((0.0, 1.0), (0.0, 0.0), (1.0, 0.0)) == 90.0
    assert calculate_angle((0.0, 0.0), (1.0, 0.0), (2.0, 0.0)) == 180.0
    assert calculate_angle((1.0, 0.0), (0.0, 0.0), (1.0, 0.0)) == 0.0
    assert calculate_angle((math.nan, 0.0), (0.0, 0.0), (1.0, 0.0)) is None
    assert calculate_angle((0.0, 0.0), (0.0, 0.0), (1.0, 0.0)) is None


def test_wall_pushups_counts_valid_rep_and_detects_back_sag() -> None:
    analyzer = WallPushupsAnalyzer(ema_alpha=1.0, min_rep_duration_sec=1.0)

    def frame_for(elbow_deg: float, back_sag: bool = False, ts: float = 0.0):
        # Place elbow at (0.5, 0.5), shoulder at (0.3, 0.5) -> vector BA = (-0.2, 0)
        # Wrist placed at angle `elbow_deg` from BA
        rad = math.radians(180.0 - elbow_deg)
        wx = 0.5 + 0.2 * math.cos(rad)
        wy = 0.5 - 0.2 * math.sin(rad)
        hip_y = 0.72 if back_sag else 0.5
        return _pose(
            {
                "right_shoulder": _pt("right_shoulder", 0.3, 0.5),
                "right_elbow": _pt("right_elbow", 0.5, 0.5),
                "right_wrist": _pt("right_wrist", wx, wy),
                "right_hip": _pt("right_hip", 0.2, hip_y),
                "right_ankle": _pt("right_ankle", 0.1, 0.5),
            },
            ts=ts,
        )

    # Full valid cycle: START (>155) -> MOVING -> PEAK (95 x2) -> RETURN -> COMPLETED (>155)
    angles_ts = [
        (170.0, 0.0, False),
        (130.0, 0.4, False),
        (98.0, 0.8, False),
        (96.0, 1.1, False),
        (130.0, 1.5, False),
        (168.0, 2.0, False),
    ]
    last = None
    for deg, ts, sag in angles_ts:
        last = analyzer.process_pose_frame(frame_for(deg, sag, ts))
    assert last is not None
    assert last.valid_repetitions == 1
    assert last.invalid_repetitions == 0
    assert last.phase == "COMPLETED"
    assert last.form_score >= 85.0
    assert last.form_breakdown["alignment"] == 100.0
    assert last.form_breakdown["rom"] == 100.0

    # Back sag triggers explicit technique warning
    sag_out = analyzer.process_pose_frame(frame_for(100.0, back_sag=True, ts=2.5))
    assert sag_out.has_technique_warning is True
    assert any(w.code == "BACK_ALIGNMENT_SAG" for w in sag_out.warnings)
    assert "straight line" in sag_out.feedback_messages[0].lower()


def test_shoulder_abduction_respects_configurable_target_and_detects_bent_elbows() -> None:
    # Custom clinician target ROM of 70 deg -> target range [58, 83]
    analyzer = ShoulderAbductionAnalyzer(ema_alpha=1.0, clinician_target_rom=70.0, min_rep_duration_sec=1.0)

    def frame_for(sh_deg: float, bent_elbow: bool = False, ts: float = 0.0):
        # Left shoulder at (0.4, 0.3), hip at (0.4, 0.6) -> vector sh->hip is (0, +0.3)
        rad = math.radians(sh_deg)
        l_el = (0.4 - 0.18 * math.sin(rad), 0.3 + 0.18 * math.cos(rad))
        r_el = (0.6 + 0.18 * math.sin(rad), 0.3 + 0.18 * math.cos(rad))
        if bent_elbow:
            l_wr = (l_el[0], l_el[1] - 0.15)
            r_wr = (r_el[0], r_el[1] - 0.15)
        else:
            l_wr = (0.4 - 0.34 * math.sin(rad), 0.3 + 0.34 * math.cos(rad))
            r_wr = (0.6 + 0.34 * math.sin(rad), 0.3 + 0.34 * math.cos(rad))
        return _pose(
            {
                "left_hip": _pt("left_hip", 0.4, 0.6),
                "right_hip": _pt("right_hip", 0.6, 0.6),
                "left_shoulder": _pt("left_shoulder", 0.4, 0.3),
                "right_shoulder": _pt("right_shoulder", 0.6, 0.3),
                "left_elbow": _pt("left_elbow", *l_el),
                "right_elbow": _pt("right_elbow", *r_el),
                "left_wrist": _pt("left_wrist", *l_wr),
                "right_wrist": _pt("right_wrist", *r_wr),
            },
            ts=ts,
        )

    for deg, ts in [(15.0, 0.0), (45.0, 0.5), (72.0, 1.0), (74.0, 1.3), (40.0, 1.8), (15.0, 2.3)]:
        out = analyzer.process_pose_frame(frame_for(deg, False, ts))
    assert out.valid_repetitions == 1
    assert out.phase == "COMPLETED"

    bent = analyzer.process_pose_frame(frame_for(70.0, bent_elbow=True, ts=3.0))
    assert bent.has_technique_warning is True
    assert any(w.code == "ELBOW_BENDING" for w in bent.warnings)


def test_standing_march_tracks_left_and_right_separately_without_double_counting() -> None:
    analyzer = StandingMarchAnalyzer(ema_alpha=1.0, min_rep_duration_sec=0.8)

    def frame_for(l_hip_deg: float, r_hip_deg: float, lean: float = 0.0, ts: float = 0.0):
        # Hip at (0.4, 0.55), shoulder at (0.4 + lean, 0.25) -> vec hip->sh = (lean, -0.3)
        def knee_pt(hx: float, hy: float, deg: float) -> tuple[float, float]:
            rad = math.radians(180.0 - deg)
            return (hx + 0.25 * math.sin(rad), hy + 0.25 * math.cos(rad))

        l_kn = knee_pt(0.4, 0.55, l_hip_deg)
        r_kn = knee_pt(0.6, 0.55, r_hip_deg)
        return _pose(
            {
                "left_shoulder": _pt("left_shoulder", 0.4 + lean, 0.25),
                "right_shoulder": _pt("right_shoulder", 0.6 + lean, 0.25),
                "left_hip": _pt("left_hip", 0.4, 0.55),
                "right_hip": _pt("right_hip", 0.6, 0.55),
                "left_knee": _pt("left_knee", *l_kn),
                "right_knee": _pt("right_knee", *r_kn),
            },
            ts=ts,
        )

    # 1. Left leg rep
    for l_d, r_d, ts in [
        (175.0, 175.0, 0.0),
        (135.0, 175.0, 0.3),
        (98.0, 175.0, 0.6),
        (95.0, 175.0, 0.9),
        (140.0, 175.0, 1.2),
        (175.0, 175.0, 1.6),
    ]:
        out = analyzer.process_pose_frame(frame_for(l_d, r_d, 0.0, ts))
    assert out.left_repetitions == 1
    assert out.right_repetitions == 0
    assert out.valid_repetitions == 1

    # 2. Right leg rep
    for l_d, r_d, ts in [
        (175.0, 130.0, 2.0),
        (175.0, 96.0, 2.4),
        (175.0, 94.0, 2.7),
        (175.0, 140.0, 3.0),
        (175.0, 174.0, 3.4),
    ]:
        out = analyzer.process_pose_frame(frame_for(l_d, r_d, 0.0, ts))
    assert out.left_repetitions == 1
    assert out.right_repetitions == 1
    assert out.valid_repetitions == 2

    # 3. Torso lean warning
    lean_out = analyzer.process_pose_frame(frame_for(175.0, 175.0, lean=0.14, ts=4.0))
    assert any(w.code == "TORSO_LEAN" for w in lean_out.warnings)


def test_low_visibility_landmarks_do_not_trigger_confirmed_errors_and_registry_resolves_aliases() -> None:
    registry = ExerciseRegistry(load_builtin=True)
    assert len(registry) == 20  # Preserves exact 20 built-in count
    assert registry.get("WALL_PUSHUPS").exercise_id == "wall_push_ups"
    assert registry.get("SHOULDER_ABDUCTION").exercise_id == "shoulder_abduction"
    assert registry.get("STANDING_MARCH").exercise_id == "standing_march"
    assert registry.get("ELBOW_EXTENSION").exercise_id == "ELBOW_EXTENSION"

    analyzer = WallPushupsAnalyzer(visibility_threshold=0.65)
    low_vis_pose = _pose(
        {
            "right_shoulder": _pt("right_shoulder", 0.3, 0.5, vis=0.3),
            "right_elbow": _pt("right_elbow", 0.5, 0.5, vis=0.3),
            "right_wrist": _pt("right_wrist", 0.5, 0.3, vis=0.3),
        },
        ts=0.5,
    )
    out = analyzer.process_pose_frame(low_vis_pose)
    assert out.is_frame_valid is False
    assert out.has_technique_warning is False
    assert any(w.code == "UNRELIABLE_LANDMARKS" for w in out.warnings)


def test_elbow_extension_valid_rep_arm_selection_cooldown_and_form_violations() -> None:
    analyzer = ElbowExtensionAnalyzer(ema_alpha=1.0, min_cooldown_sec=0.4)

    def arm_frame(
        elbow_deg: float,
        *,
        arm: str = "left",
        sh_elev_deg: float = 10.0,
        torso_lean_dx: float = 0.0,
        vis: float = 0.95,
        ts: float = 0.0,
    ):
        # Hip at (0.5, 0.6), shoulder at (0.5 + torso_lean_dx, 0.3)
        sx, sy = 0.5 + torso_lean_dx, 0.3
        hx, hy = 0.5, 0.6
        # Place elbow relative to shoulder->hip vector (downward) rotated by sh_elev_deg
        e_rad = math.radians(sh_elev_deg)
        ex = sx + 0.16 * math.sin(e_rad)
        ey = sy + 0.16 * math.cos(e_rad)
        # Vector elbow->shoulder is (-sin, -cos); rotate by elbow_deg to place wrist
        # For angle(sh, el, wr) == elbow_deg:
        base_angle = math.atan2(sy - ey, sx - ex)
        w_angle = base_angle + math.radians(elbow_deg)
        wx = ex + 0.16 * math.cos(w_angle)
        wy = ey + 0.16 * math.sin(w_angle)
        return _pose(
            {
                f"{arm}_shoulder": _pt(f"{arm}_shoulder", sx, sy, vis=vis),
                f"{arm}_elbow": _pt(f"{arm}_elbow", ex, ey, vis=vis),
                f"{arm}_wrist": _pt(f"{arm}_wrist", wx, wy, vis=vis),
                f"{arm}_hip": _pt(f"{arm}_hip", hx, hy, vis=vis),
            },
            ts=ts,
        )

    # 1. Visibility <= 0.65 rejected cleanly without false technique warnings
    low = analyzer.process_pose_frame(arm_frame(50.0, vis=0.65, ts=0.1))
    assert low.is_frame_valid is False
    assert low.has_technique_warning is False

    # 2. Valid START (>155) -> MOVING -> PEAK (<65, 2 frames) -> RETURN -> COMPLETED (>155)
    seq = [
        (170.0, 0.5),
        (115.0, 0.8),
        (55.0, 1.1),
        (52.0, 1.3),
        (110.0, 1.6),
        (168.0, 2.0),
    ]
    out = None
    for deg, ts in seq:
        out = analyzer.process_pose_frame(arm_frame(deg, arm="left", ts=ts))
    assert out is not None
    assert out.valid_repetitions == 1
    assert out.invalid_repetitions == 0
    assert out.phase == "COMPLETED"
    assert analyzer._selected_arm == "left"

    # 3. Incomplete repetition rejected (returns to >155 without reaching <65)
    for deg, ts in [(120.0, 2.5), (90.0, 2.8), (165.0, 3.2)]:
        inc = analyzer.process_pose_frame(arm_frame(deg, arm="left", ts=ts))
    assert inc.valid_repetitions == 1
    assert inc.invalid_repetitions == 1
    assert any(w.code == "INCOMPLETE_ELBOW_EXTENSION" for w in inc.warnings)

    # 4. Shoulder elevation violation blocks valid repetition increment
    for deg, elev, ts in [
        (170.0, 10.0, 3.6),
        (110.0, 50.0, 4.0),
        (50.0, 50.0, 4.3),
        (48.0, 50.0, 4.6),
        (110.0, 15.0, 4.9),
        (168.0, 10.0, 5.3),
    ]:
        shrug_out = analyzer.process_pose_frame(arm_frame(deg, sh_elev_deg=elev, ts=ts))
    assert shrug_out.valid_repetitions == 1  # NOT incremented!
    assert shrug_out.invalid_repetitions == 2

    # 5. Upper-body instability warning
    lean_out = analyzer.process_pose_frame(arm_frame(165.0, torso_lean_dx=0.14, ts=6.0))
    assert any(w.code == "UPPER_BODY_INSTABILITY" for w in lean_out.warnings)
    assert "Keep your upper body steady." in lean_out.feedback_messages


def test_all_four_exercises_emit_landmarks_skeleton_and_angles_through_session_engine_and_websocket() -> None:
    """End-to-end regression test through ExerciseSessionEngine and FastAPI WebSocket."""
    import time
    import cv2
    import numpy as np
    from fastapi.testclient import TestClient
    from raha_ai_engine.computer_vision.session_engine import ExerciseSessionEngine
    from raha_ai_engine.schemas.movement import CameraView
    from raha_ai_engine.server.cv_api import SessionTokenClaims, create_app, sign_session_token

    class _FrontViewStubDetector:
        """Simulates MediaPipe Pose returning a Front-view 33-landmark-style upper/lower body pose."""

        def process_frame(self, frame, *, frame_index=0, timestamp_sec=0.0, color_space="BGR"):
            lms = {
                "nose": _pt("nose", 0.50, 0.15, 0.95),
                "left_shoulder": _pt("left_shoulder", 0.38, 0.30, 0.95),
                "right_shoulder": _pt("right_shoulder", 0.62, 0.30, 0.95),
                "left_elbow": _pt("left_elbow", 0.35, 0.48, 0.95),
                "right_elbow": _pt("right_elbow", 0.65, 0.48, 0.95),
                "left_wrist": _pt("left_wrist", 0.34, 0.65, 0.95),
                "right_wrist": _pt("right_wrist", 0.66, 0.65, 0.95),
                "left_hip": _pt("left_hip", 0.42, 0.60, 0.95),
                "right_hip": _pt("right_hip", 0.58, 0.60, 0.95),
                "left_knee": _pt("left_knee", 0.42, 0.80, 0.95),
                "right_knee": _pt("right_knee", 0.58, 0.80, 0.95),
                "left_ankle": _pt("left_ankle", 0.42, 0.95, 0.95),
                "right_ankle": _pt("right_ankle", 0.58, 0.95, 0.95),
            }
            res = build_pose_frame_result(lms, frame_index=frame_index, timestamp_sec=timestamp_sec, min_visibility=0.5)
            return res.model_copy(update={"estimated_camera_view": CameraView.FRONT})

        def close(self) -> None:
            pass

    registry = ExerciseRegistry(load_builtin=True)
    dummy_bgr = np.zeros((48, 64, 3), dtype=np.uint8)

    # 1. Verify all 4 core exercises through ExerciseSessionEngine
    checks = [
        ("wall_push_ups", CameraView.SIDE_RIGHT, {"elbow", "back_alignment"}),
        ("shoulder_abduction", CameraView.FRONT, {"left_shoulder", "right_shoulder"}),
        ("standing_march", CameraView.FRONT, {"left_hip", "right_hip"}),
        ("ELBOW_EXTENSION", CameraView.FRONT, {"elbow", "shoulder_elevation"}),
    ]
    for ex_id, view, expected_angles in checks:
        cfg = registry.get(ex_id)
        engine = ExerciseSessionEngine(
            cfg,
            session_id=f"reg-{ex_id}",
            patient_id="pat-reg",
            camera_view=view,
            pose_detector=_FrontViewStubDetector(),
        )
        upd = engine.process_frame(dummy_bgr, timestamp_sec=0.1)
        assert upd.pose_detected is True, f"{ex_id}: pose not detected"
        assert upd.camera_view_supported is True, f"{ex_id}: camera view rejected ({view})"
        assert len(upd.overlay_landmarks) >= 8, f"{ex_id}: missing overlay_landmarks"
        assert expected_angles.issubset(set(upd.joint_angles.keys())), (
            f"{ex_id}: expected {expected_angles}, got {upd.joint_angles}"
        )
        assert upd.specialized_phase is not None, f"{ex_id}: missing specialized_phase"
        engine.close()

    # 2. Verify ELBOW_EXTENSION over real FastAPI WebSocket with Front-view camera_view=UNKNOWN (auto-detected FRONT)
    secret = "regression-elbow-extension-websocket-secret-32c"
    app = create_app(signing_secret=secret, pose_detector_factory=_FrontViewStubDetector)
    client = TestClient(app)
    now = int(time.time())
    token = sign_session_token(
        SessionTokenClaims(
            session_id="ws-elbow-reg-1",
            patient_id="pat-reg",
            booking_id="bk-reg",
            prescription_id="rx-reg",
            exercise_id="ELBOW_EXTENSION",
            iat=now - 5,
            exp=now + 300,
            camera_view=CameraView.UNKNOWN,
            target_fps=10.0,
        ),
        secret,
    )
    ok, encoded = cv2.imencode(".jpg", dummy_bgr)
    assert ok

    with client.websocket_connect(f"/ws/cv/session?token={token}") as ws:
        started = ws.receive_json()
        assert started["type"] == "session_started"
        assert started["exercise_id"] == "ELBOW_EXTENSION"

        ws.send_bytes(encoded.tobytes())
        msg = ws.receive_json()
        assert msg["type"] == "frame_update"
        u = msg["update"]
        assert u["camera_view_supported"] is True
        assert u["pose_detected"] is True
        assert len(u["overlay_landmarks"]) >= 8
        assert "elbow" in u["joint_angles"]
        assert "shoulder_elevation" in u["joint_angles"]
        assert u["specialized_phase"] == "START"

        ws.send_json({"type": "finalize"})
        final_msg = ws.receive_json()
        assert final_msg["type"] == "session_summary"
        assert final_msg["summary"]["exercise_id"] == "ELBOW_EXTENSION"


def test_live_websocket_with_unknown_mediapipe_camera_view_transitions_all_phases_and_counts_rep() -> None:
    """Reproduces the exact live webcam bug (detector returns CameraView.UNKNOWN & token has UNKNOWN)
    and verifies Wall Push-Ups transitions START -> MOVING -> PEAK -> RETURN -> COMPLETED over WebSocket."""
    import time
    import cv2
    import numpy as np
    from fastapi.testclient import TestClient
    from raha_ai_engine.schemas.movement import CameraView
    from raha_ai_engine.server.cv_api import SessionTokenClaims, create_app, sign_session_token

    # Sequence of elbow angles representing a full realistic Wall Push-Up at 6 FPS (alpha=0.35 EMA)
    angle_sequence = [
        172.0, 170.0,            # START
        140.0, 115.0,            # MOVING
        92.0, 90.0, 90.0, 92.0,  # PEAK (enough frames for EMA alpha=0.35 to cross <= 110 & 2-frame confirm)
        125.0, 145.0,            # RETURN
        172.0, 175.0, 175.0,     # COMPLETED (> 155)
    ]

    class _UnknownViewSequenceDetector:
        """Mimics real MediaPipePoseDetector which ALWAYS returns estimated_camera_view=UNKNOWN."""

        def __init__(self) -> None:
            self.idx = 0

        def process_frame(self, frame, *, frame_index=0, timestamp_sec=0.0, color_space="BGR"):
            deg = angle_sequence[min(self.idx, len(angle_sequence) - 1)]
            self.idx += 1
            rad = math.radians(180.0 - deg)
            wx = 0.5 + 0.2 * math.cos(rad)
            wy = 0.5 - 0.2 * math.sin(rad)
            lms = {
                "right_shoulder": _pt("right_shoulder", 0.3, 0.5, 0.95),
                "right_elbow": _pt("right_elbow", 0.5, 0.5, 0.95),
                "right_wrist": _pt("right_wrist", wx, wy, 0.95),
                "right_hip": _pt("right_hip", 0.2, 0.5, 0.95),
                "right_ankle": _pt("right_ankle", 0.1, 0.5, 0.95),
            }
            # Note: build_pose_frame_result sets estimated_camera_view=CameraView.UNKNOWN (exact MediaPipe behavior!)
            return build_pose_frame_result(lms, frame_index=frame_index, timestamp_sec=timestamp_sec, min_visibility=0.5)

        def close(self) -> None:
            pass

    secret = "live-unknown-camera-view-transition-secret-32"
    app = create_app(signing_secret=secret, pose_detector_factory=_UnknownViewSequenceDetector)
    client = TestClient(app)
    now = int(time.time())
    token = sign_session_token(
        SessionTokenClaims(
            session_id="ws-live-trans-1",
            patient_id="pat-live",
            booking_id="bk-live",
            prescription_id="rx-live",
            exercise_id="wall_push_ups",
            iat=now - 5,
            exp=now + 300,
            camera_view=CameraView.UNKNOWN,
            target_fps=6.0,
        ),
        secret,
    )
    dummy = np.zeros((48, 64, 3), dtype=np.uint8)
    ok, encoded = cv2.imencode(".jpg", dummy)
    assert ok
    jpeg_bytes = encoded.tobytes()

    phases_seen: list[str] = []
    final_reps = 0

    with client.websocket_connect(f"/ws/cv/session?token={token}") as ws:
        assert ws.receive_json()["type"] == "session_started"
        for _ in angle_sequence:
            ws.send_bytes(jpeg_bytes)
            msg = ws.receive_json()
            assert msg["type"] == "frame_update"
            u = msg["update"]
            assert u["camera_view_supported"] is True
            assert u["diagnostics"]["analyzer_status"] == "active"
            phases_seen.append(u["specialized_phase"])
            final_reps = u["valid_repetitions"]

        ws.send_json({"type": "finalize"})
        summary_msg = ws.receive_json()
        assert summary_msg["type"] == "session_summary"
        assert summary_msg["summary"]["repetition_summary"]["valid_repetitions"] == 1

    assert "START" in phases_seen
    assert "MOVING" in phases_seen
    assert "PEAK" in phases_seen
    assert "RETURN" in phases_seen
    assert "COMPLETED" in phases_seen
    assert final_reps == 1
