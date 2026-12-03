"""Unit tests for Phase 2E: Movement Quality Assessment (all 20 exercises + edge cases)."""

from __future__ import annotations

import math

import pytest

from raha_ai_engine.computer_vision import (
    JOINT_LANDMARK_TRIPLETS,
    UNSUPPORTED_CAMERA_MESSAGE,
    MovementQualityAnalyzer,
    build_pose_frame_result,
)
from raha_ai_engine.exercises import ExerciseRegistry
from raha_ai_engine.schemas.common import CLINICAL_DISCLAIMER, DataProvenance, QualityGrade
from raha_ai_engine.schemas.exercise import ExerciseConfig, MovementMode
from raha_ai_engine.schemas.movement import (
    CameraView,
    LandmarkPoint,
    PoseFrameResult,
    RepetitionEvent,
    RepetitionSummary,
)

ALL_20_IDS = tuple(ExerciseRegistry().list_ids())


def _lm(name: str, x: float, y: float, visibility: float = 0.95) -> LandmarkPoint:
    return LandmarkPoint(name=name, x=x, y=y, z=0.0, visibility=visibility, presence=visibility)


def _make_pose_with_joint_angle(
    joint_name: str,
    angle_deg: float,
    *,
    ts: float,
    frame_idx: int,
    camera_view: CameraView,
    trunk_lean_deg: float = 0.0,
    left_angle_deg: float | None = None,
    knee_override_deg: float | None = None,
    visibility: float = 0.95,
) -> PoseFrameResult:
    """Construct a synthetic `PoseFrameResult` producing exact 2D angles on demand."""
    # Baseline upright torso with optional trunk lean
    lean_rad = math.radians(trunk_lean_deg)
    hx, hy = 0.5, 0.55
    sx = hx + 0.25 * math.sin(lean_rad)
    sy = hy - 0.25 * math.cos(lean_rad)

    landmarks: dict[str, LandmarkPoint] = {
        "nose": _lm("nose", sx, sy - 0.12, visibility),
        "left_shoulder": _lm("left_shoulder", sx - 0.05, sy, visibility),
        "right_shoulder": _lm("right_shoulder", sx + 0.05, sy, visibility),
        "left_hip": _lm("left_hip", hx - 0.05, hy, visibility),
        "right_hip": _lm("right_hip", hx + 0.05, hy, visibility),
        "left_elbow": _lm("left_elbow", sx - 0.05, sy + 0.14, visibility),
        "right_elbow": _lm("right_elbow", sx + 0.05, sy + 0.14, visibility),
        "left_wrist": _lm("left_wrist", sx - 0.05, sy + 0.28, visibility),
        "right_wrist": _lm("right_wrist", sx + 0.05, sy + 0.28, visibility),
        "left_knee": _lm("left_knee", hx - 0.05, hy + 0.18, visibility),
        "right_knee": _lm("right_knee", hx + 0.05, hy + 0.18, visibility),
        "left_ankle": _lm("left_ankle", hx - 0.05, hy + 0.36, visibility),
        "right_ankle": _lm("right_ankle", hx + 0.05, hy + 0.36, visibility),
        "left_heel": _lm("left_heel", hx - 0.06, hy + 0.37, visibility),
        "right_heel": _lm("right_heel", hx + 0.06, hy + 0.37, visibility),
        "left_foot_index": _lm("left_foot_index", hx - 0.01, hy + 0.36, visibility),
        "right_foot_index": _lm("right_foot_index", hx + 0.09, hy + 0.36, visibility),
    }

    def _set_triplet(j_name: str, side: str, deg: float) -> None:
        a_name, b_name, c_name = JOINT_LANDMARK_TRIPLETS[(j_name, side)]  # type: ignore[index]
        # Place distal landmark c at exact angle relative to b -> a
        la = landmarks[a_name]
        lb = landmarks[b_name]
        vx, vy = la.x - lb.x, la.y - lb.y
        base_rad = math.atan2(vy, vx)
        c_rad = base_rad + math.radians(deg)
        dist = 0.18
        landmarks[c_name] = _lm(
            c_name,
            lb.x + dist * math.cos(c_rad),
            lb.y + dist * math.sin(c_rad),
            visibility,
        )

    _set_triplet(joint_name, "right", angle_deg)
    _set_triplet(joint_name, "left", left_angle_deg if left_angle_deg is not None else angle_deg)

    if knee_override_deg is not None and joint_name != "knee":
        _set_triplet("knee", "right", knee_override_deg)

    res = build_pose_frame_result(landmarks, frame_index=frame_idx, timestamp_sec=ts)
    return res.model_copy(update={"estimated_camera_view": camera_view})


def _make_exercise_frames(cfg: ExerciseConfig, *, num_reps: int = 2) -> list[PoseFrameResult]:
    primary = next((r for r in cfg.joint_angle_rules if r.role == "primary"), cfg.joint_angle_rules[0])
    start_val = 0.5 * (cfg.start_phase.min_value + cfg.start_phase.max_value)
    peak_val = 0.5 * (cfg.peak_phase.min_value + cfg.peak_phase.max_value)
    if abs(peak_val - start_val) < primary.min_valid_rom + 5.0:
        if peak_val >= start_val:
            start_val, peak_val = cfg.start_phase.min_value, cfg.peak_phase.max_value
        else:
            start_val, peak_val = cfg.start_phase.max_value, cfg.peak_phase.min_value

    view = cfg.required_camera_views[0]
    if view == CameraView.SIDE_EITHER:
        view = CameraView.SIDE_RIGHT

    frames: list[PoseFrameResult] = []
    if cfg.movement_mode == MovementMode.STATIC_STRETCH_HOLD:
        seq = [start_val, start_val] + [peak_val] * 17 + [start_val]
        for idx, deg in enumerate(seq):
            frames.append(
                _make_pose_with_joint_angle(
                    primary.joint_name, deg, ts=float(idx), frame_idx=idx, camera_view=view
                )
            )
        return frames

    rep_dur = max(cfg.quality_rules.min_rep_duration_sec + 1.0, 2.5)
    dt = rep_dur / 10.0
    t = 0.0
    idx = 0
    for deg in (start_val, start_val):
        frames.append(
            _make_pose_with_joint_angle(
                primary.joint_name, deg, ts=t, frame_idx=idx, camera_view=view
            )
        )
        t += 0.2
        idx += 1
    for _ in range(num_reps):
        for frac in (0.25, 0.5, 0.75, 1.0, 1.0, 0.75, 0.5, 0.25, 0.0, 0.0):
            deg = start_val + frac * (peak_val - start_val)
            frames.append(
                _make_pose_with_joint_angle(
                    primary.joint_name, deg, ts=round(t, 3), frame_idx=idx, camera_view=view
                )
            )
            t += dt
            idx += 1
    return frames


@pytest.mark.parametrize("exercise_id", ALL_20_IDS)
def test_all_20_exercises_movement_quality_report(exercise_id: str) -> None:
    cfg = ExerciseRegistry().get(exercise_id)
    frames = _make_exercise_frames(cfg, num_reps=2)
    analyzer = MovementQualityAnalyzer(cfg)
    report = analyzer.evaluate_sequence(frames)

    assert report.exercise_id == exercise_id
    assert report.camera_view_supported is True
    assert report.evaluation_reliable is True
    assert report.provenance == DataProvenance.ESTIMATED_2D_CV
    assert report.thresholds_are_provisional is True
    assert report.disclaimer == CLINICAL_DISCLAIMER
    assert report.rom_summary.provenance == DataProvenance.ESTIMATED_2D_CV
    assert report.rom_summary.target_rom is None  # Never invented
    assert report.metrics["estimated_rom_completion"].is_available is True
    assert report.metrics["movement_smoothness"].is_available is True
    assert report.metrics["tracking_quality"].is_available is True


def test_smoothness_distinguishes_smooth_vs_jerky_movement() -> None:
    cfg = ExerciseRegistry().get("seated_knee_extension")
    analyzer = MovementQualityAnalyzer(cfg)

    smooth_frames = [
        _make_pose_with_joint_angle(
            "knee",
            90.0 + 75.0 * math.sin(math.pi * i / 20.0),
            ts=i * 0.15,
            frame_idx=i,
            camera_view=CameraView.SIDE_RIGHT,
        )
        for i in range(21)
    ]
    jerky_frames = [
        _make_pose_with_joint_angle(
            "knee",
            90.0 + (75.0 if i % 2 == 0 else 15.0),
            ts=i * 0.15,
            frame_idx=i,
            camera_view=CameraView.SIDE_RIGHT,
        )
        for i in range(21)
    ]

    smooth_report = analyzer.evaluate_sequence(smooth_frames)
    jerky_report = analyzer.evaluate_sequence(jerky_frames)

    assert smooth_report.metrics["movement_smoothness"].score_0_to_100 is not None
    assert jerky_report.metrics["movement_smoothness"].score_0_to_100 is not None
    assert (
        smooth_report.metrics["movement_smoothness"].score_0_to_100
        > jerky_report.metrics["movement_smoothness"].score_0_to_100 + 30.0
    )
    assert "jerky_or_inconsistent_trajectory" in jerky_report.detected_issues


def test_trunk_lean_and_knee_bend_compensations_detected() -> None:
    # 1. Trunk lean compensation in Standing Hip Abduction (max_trunk_lean_degrees=15)
    hip_cfg = ExerciseRegistry().get("standing_hip_abduction")
    lean_frames = [
        _make_pose_with_joint_angle(
            "hip",
            170.0 - 25.0 * math.sin(math.pi * i / 12.0),
            ts=i * 0.25,
            frame_idx=i,
            camera_view=CameraView.FRONT,
            trunk_lean_deg=28.0,
        )
        for i in range(13)
    ]
    lean_report = MovementQualityAnalyzer(hip_cfg).evaluate_sequence(lean_frames)
    assert "trunk_lean_compensation" in lean_report.detected_issues
    assert lean_report.metrics["compensation_control"].grade == QualityGrade.POOR

    # 2. Unintended knee bending in Straight Leg Raise (max_knee_bend_deviation_degrees=20)
    slr_cfg = ExerciseRegistry().get("straight_leg_raise")
    bent_knee_frames = [
        _make_pose_with_joint_angle(
            "hip",
            170.0 - 40.0 * math.sin(math.pi * i / 12.0),
            ts=i * 0.25,
            frame_idx=i,
            camera_view=CameraView.SIDE_RIGHT,
            knee_override_deg=135.0,  # 45 deg deviation from straight 180
        )
        for i in range(13)
    ]
    slr_report = MovementQualityAnalyzer(slr_cfg).evaluate_sequence(bent_knee_frames)
    assert "excessive_knee_bend_deviation" in slr_report.detected_issues


def test_bilateral_symmetry_and_repetition_consistency() -> None:
    squat_cfg = ExerciseRegistry().get("supported_squat")
    analyzer = MovementQualityAnalyzer(squat_cfg)

    # Asymmetric squat: right knee bends 60 deg, left knee bends only 20 deg (diff=40 > 15)
    asym_frames = [
        _make_pose_with_joint_angle(
            "knee",
            170.0 - 60.0 * math.sin(math.pi * i / 12.0),
            left_angle_deg=170.0 - 20.0 * math.sin(math.pi * i / 12.0),
            ts=i * 0.25,
            frame_idx=i,
            camera_view=CameraView.OBLIQUE_45,
        )
        for i in range(13)
    ]
    inconsistent_reps = RepetitionSummary(
        total_attempts=2,
        valid_repetitions=2,
        invalid_repetitions=0,
        events=[
            RepetitionEvent(
                rep_index=1,
                start_time_sec=0.0,
                peak_time_sec=1.0,
                end_time_sec=2.0,
                duration_sec=2.0,
                start_angle=170.0,
                peak_angle=100.0,
                estimated_rom=70.0,
                is_valid=True,
                average_confidence=0.95,
            ),
            RepetitionEvent(
                rep_index=2,
                start_time_sec=2.5,
                peak_time_sec=6.0,
                end_time_sec=9.5,
                duration_sec=7.0,
                start_angle=170.0,
                peak_angle=140.0,
                estimated_rom=30.0,
                is_valid=True,
                average_confidence=0.95,
            ),
        ],
    )
    report = analyzer.evaluate_sequence(
        asym_frames,
        repetition_summary=inconsistent_reps,
        clinician_target_rom=50.0,
    )
    assert "bilateral_asymmetry_observed" in report.detected_issues
    assert "inconsistent_repetitions" in report.detected_issues
    assert report.rom_summary.target_rom == pytest.approx(50.0)
    assert report.rom_summary.target_achieved is True


def test_unsupported_camera_view_and_low_visibility_suspend_evaluation() -> None:
    # 1. Pure side view is unsupported for Seated Shoulder External Rotation
    rot_cfg = ExerciseRegistry().get("seated_shoulder_external_rotation")
    frames = _make_exercise_frames(rot_cfg, num_reps=1)
    bad_view_report = MovementQualityAnalyzer(rot_cfg).evaluate_sequence(
        frames, camera_view=CameraView.SIDE_LEFT
    )
    assert bad_view_report.camera_view_supported is False
    assert bad_view_report.evaluation_reliable is False
    assert bad_view_report.unavailability_reason == UNSUPPORTED_CAMERA_MESSAGE
    assert "unsupported_camera_view" in bad_view_report.detected_issues

    # 2. Low-visibility / missing landmarks produce UNRELIABLE report safely
    knee_cfg = ExerciseRegistry().get("seated_knee_extension")
    poor_frames = [
        _make_pose_with_joint_angle(
            "knee",
            90.0 + i * 5.0,
            ts=i * 0.2,
            frame_idx=i,
            camera_view=CameraView.SIDE_RIGHT,
            visibility=0.2,
        )
        for i in range(10)
    ]
    poor_report = MovementQualityAnalyzer(knee_cfg).evaluate_sequence(poor_frames)
    assert poor_report.evaluation_reliable is False
    assert poor_report.overall_grade == QualityGrade.UNRELIABLE
    assert "low_tracking_confidence" in poor_report.detected_issues
