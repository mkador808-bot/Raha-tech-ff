"""Focused unit tests for the 3 dedicated biomechanical exercise analyzers."""

from __future__ import annotations

import math

from raha_ai_engine.computer_vision.landmark_detector import build_pose_frame_result
from raha_ai_engine.computer_vision.specialized_analyzers import (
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
