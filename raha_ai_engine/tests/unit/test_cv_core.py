"""Unit tests for Phase 2B Computer Vision Core using synthetic landmark data."""

from __future__ import annotations

import math

import numpy as np
import pytest

from raha_ai_engine.computer_vision import (
    CORE_REHAB_LANDMARKS,
    JOINT_LANDMARK_TRIPLETS,
    POSE_LANDMARK_NAMES,
    CausalEMASmoother,
    JointAngleCalculator,
    MediaPipePoseDetector,
    build_pose_frame_result,
    compute_three_point_angle_2d,
    is_landmark_usable,
    normalized_distance_2d,
    normalized_to_pixel,
    pixel_distance_2d,
    pixel_to_normalized,
)
from raha_ai_engine.schemas.common import DataProvenance
from raha_ai_engine.schemas.movement import LandmarkPoint, VisibilityIssue


def _lm(
    name: str,
    x: float,
    y: float,
    *,
    z: float = 0.0,
    visibility: float = 0.95,
    presence: float = 0.95,
) -> LandmarkPoint:
    return LandmarkPoint(
        name=name, x=x, y=y, z=z, visibility=visibility, presence=presence
    )


def _synthetic_standing_pose() -> dict[str, LandmarkPoint]:
    """Build a synthetic upright 2D standing pose covering all core rehab joints."""
    return {
        "nose": _lm("nose", 0.50, 0.12),
        "left_shoulder": _lm("left_shoulder", 0.42, 0.25),
        "right_shoulder": _lm("right_shoulder", 0.58, 0.25),
        # Left arm bent at 90 degrees at elbow; right arm straight (180 deg)
        "left_elbow": _lm("left_elbow", 0.42, 0.40),
        "left_wrist": _lm("left_wrist", 0.57, 0.40),
        "right_elbow": _lm("right_elbow", 0.58, 0.40),
        "right_wrist": _lm("right_wrist", 0.58, 0.55),
        # Hips, knees, ankles, feet
        "left_hip": _lm("left_hip", 0.44, 0.52),
        "right_hip": _lm("right_hip", 0.56, 0.52),
        # Left knee straight (180 deg); right knee bent 90 deg
        "left_knee": _lm("left_knee", 0.44, 0.72),
        "left_ankle": _lm("left_ankle", 0.44, 0.90),
        "left_heel": _lm("left_heel", 0.42, 0.92),
        "left_foot_index": _lm("left_foot_index", 0.52, 0.90),
        "right_knee": _lm("right_knee", 0.56, 0.72),
        "right_ankle": _lm("right_ankle", 0.74, 0.72),
        "right_heel": _lm("right_heel", 0.74, 0.74),
        "right_foot_index": _lm("right_foot_index", 0.74, 0.64),
    }


# ---------------------------------------------------------------------------
# 1. Joint Angle Calculator Tests
# ---------------------------------------------------------------------------


def test_three_point_angle_straight_bent_and_acute() -> None:
    # Straight line: 180 degrees
    assert compute_three_point_angle_2d((0.0, 0.0), (0.0, 1.0), (0.0, 2.0)) == pytest.approx(180.0)
    # Right angle: 90 degrees
    assert compute_three_point_angle_2d((0.0, 0.0), (0.0, 1.0), (1.0, 1.0)) == pytest.approx(90.0)
    # Acute 45 degrees
    assert compute_three_point_angle_2d((0.0, 0.0), (0.0, 1.0), (1.0, 0.0)) == pytest.approx(45.0)
    # Completely folded: 0 degrees
    assert compute_three_point_angle_2d((0.0, 0.0), (0.0, 1.0), (0.0, 0.0)) == pytest.approx(0.0)


def test_joint_angle_calculator_all_five_common_joints() -> None:
    pose = _synthetic_standing_pose()
    calc = JointAngleCalculator(min_visibility=0.5)

    # Straight right elbow = 180 deg, bent left elbow = 90 deg
    right_elbow = calc.calculate_joint_angle(pose, joint="elbow", side="right", timestamp_sec=1.2)
    left_elbow = calc.calculate_joint_angle(pose, joint="elbow", side="left", timestamp_sec=1.2)
    assert right_elbow.is_valid is True
    assert right_elbow.angle_degrees == pytest.approx(180.0)
    assert right_elbow.provenance == DataProvenance.ESTIMATED_2D_CV
    assert left_elbow.is_valid is True
    assert left_elbow.angle_degrees == pytest.approx(90.0)

    # Straight left knee = 180 deg, bent right knee = 90 deg
    left_knee = calc.calculate_joint_angle(pose, joint="knee", side="left")
    right_knee = calc.calculate_joint_angle(pose, joint="knee", side="right")
    assert left_knee.is_valid and left_knee.angle_degrees == pytest.approx(180.0)
    assert right_knee.is_valid and right_knee.angle_degrees == pytest.approx(90.0)

    # Ankle 90 deg neutral on both sides in synthetic pose
    left_ankle = calc.calculate_joint_angle(pose, joint="ankle", side="left")
    right_ankle = calc.calculate_joint_angle(pose, joint="ankle", side="right")
    assert left_ankle.is_valid and left_ankle.angle_degrees == pytest.approx(90.0)
    assert right_ankle.is_valid and right_ankle.angle_degrees == pytest.approx(90.0)

    # All 10 left/right combinations compute cleanly
    all_angles = calc.calculate_all_supported_angles(pose, timestamp_sec=2.0)
    assert len(all_angles) == len(JOINT_LANDMARK_TRIPLETS) == 10
    assert all(m.is_valid for m in all_angles.values())
    assert all(m.provenance == DataProvenance.ESTIMATED_2D_CV for m in all_angles.values())


def test_joint_angle_pixel_aspect_scaling() -> None:
    # In normalized coords (0.5, 0.5) -> (0.5, 0.0) and (0.5, 0.5) -> (1.0, 0.0) is 45 deg,
    # but on a 1600x800 (2:1) image, dx=800px, dy=400px -> atan2(800, 400) = 63.43 deg.
    landmarks = {
        "right_hip": _lm("right_hip", 0.5, 0.0),
        "right_knee": _lm("right_knee", 0.5, 0.5),
        "right_ankle": _lm("right_ankle", 1.0, 0.0),
    }
    calc = JointAngleCalculator()
    norm_angle = calc.calculate_joint_angle(landmarks, joint="knee", side="right")
    px_angle = calc.calculate_joint_angle(
        landmarks, joint="knee", side="right", image_width=1600, image_height=800
    )
    assert norm_angle.angle_degrees == pytest.approx(45.0)
    assert px_angle.angle_degrees == pytest.approx(63.43, abs=0.05)
    assert px_angle.calculation_method == "2d_three_point_pixel_scaled_angle"


def test_joint_angle_missing_invalid_and_zero_length_vectors() -> None:
    calc = JointAngleCalculator(min_visibility=0.6)

    # 1. Missing landmark
    missing_pose = {
        "right_hip": _lm("right_hip", 0.5, 0.4),
        "right_knee": _lm("right_knee", 0.5, 0.6),
    }
    m_missing = calc.calculate_joint_angle(missing_pose, joint="knee", side="right")
    assert m_missing.is_valid is False
    assert m_missing.angle_degrees is None
    assert "Missing" in (m_missing.invalid_reason or "")

    # 2. Low visibility landmark
    low_vis_pose = {
        "right_hip": _lm("right_hip", 0.5, 0.4, visibility=0.9),
        "right_knee": _lm("right_knee", 0.5, 0.6, visibility=0.2),
        "right_ankle": _lm("right_ankle", 0.5, 0.8, visibility=0.9),
    }
    m_low = calc.calculate_joint_angle(low_vis_pose, joint="knee", side="right")
    assert m_low.is_valid is False
    assert m_low.angle_degrees is None
    assert "visibility" in (m_low.invalid_reason or "").lower()

    # 3. NaN coordinate
    nan_pose = {
        "right_hip": _lm("right_hip", float("nan"), 0.4),
        "right_knee": _lm("right_knee", 0.5, 0.6),
        "right_ankle": _lm("right_ankle", 0.5, 0.8),
    }
    m_nan = calc.calculate_joint_angle(nan_pose, joint="knee", side="right")
    assert m_nan.is_valid is False
    assert m_nan.angle_degrees is None
    assert "non-finite" in (m_nan.invalid_reason or "").lower()

    # 4. Zero-length vector (coincident hip and knee)
    zero_vec_pose = {
        "right_hip": _lm("right_hip", 0.5, 0.6),
        "right_knee": _lm("right_knee", 0.5, 0.6),
        "right_ankle": _lm("right_ankle", 0.5, 0.8),
    }
    m_zero = calc.calculate_joint_angle(zero_vec_pose, joint="knee", side="right")
    assert m_zero.is_valid is False
    assert m_zero.angle_degrees is None
    assert "zero-length" in (m_zero.invalid_reason or "").lower()
    assert compute_three_point_angle_2d((0.5, 0.5), (0.5, 0.5), (0.5, 0.8)) is None


# ---------------------------------------------------------------------------
# 2. Coordinate and Distance Utilities Tests
# ---------------------------------------------------------------------------


def test_coordinate_conversion_and_distances() -> None:
    a = _lm("left_shoulder", 0.25, 0.50)
    b = _lm("right_shoulder", 0.75, 0.50)

    pa = normalized_to_pixel(a, 1280, 720)
    assert pa.x_px == pytest.approx(320.0)
    assert pa.y_px == pytest.approx(360.0)

    nx, ny = pixel_to_normalized(pa.x_px, pa.y_px, 1280, 720)
    assert nx == pytest.approx(0.25)
    assert ny == pytest.approx(0.50)

    # Clamping out-of-frame coordinate
    outside = _lm("left_wrist", 1.2, -0.1)
    clamped = normalized_to_pixel(outside, 640, 480, clamp=True)
    assert clamped.x_px == pytest.approx(639.0)
    assert clamped.y_px == pytest.approx(0.0)

    # Normalized vs pixel distances are clearly distinct
    assert normalized_distance_2d(a, b) == pytest.approx(0.50)
    assert pixel_distance_2d(a, b, 1280, 720) == pytest.approx(640.0)

    # Invalid dimensions raise ValueError
    with pytest.raises(ValueError):
        normalized_to_pixel(a, 0, 720)
    with pytest.raises(ValueError):
        pixel_to_normalized(10.0, 10.0, 640, -1)

    assert is_landmark_usable(a, min_visibility=0.5) is True
    assert is_landmark_usable(_lm("x", float("inf"), 0.5)) is False
    assert is_landmark_usable(_lm("x", 0.5, 0.5, visibility=0.1), min_visibility=0.5) is False
    assert is_landmark_usable(None) is False


# ---------------------------------------------------------------------------
# 3. Causal EMA Smoother Tests
# ---------------------------------------------------------------------------


def test_causal_ema_smoother_behavior_and_dropout_reset() -> None:
    smoother = CausalEMASmoother(alpha=0.5, min_visibility=0.5, max_missing_frames=2)

    # Frame 1 initializes state directly
    f1_in = {"right_knee": _lm("right_knee", 0.0, 0.0)}
    f1_out = smoother.smooth_landmarks(f1_in)
    assert f1_out["right_knee"].x == pytest.approx(0.0)

    # Frame 2 steps to 1.0 -> EMA with alpha=0.5 gives 0.5
    f2_in = {"right_knee": _lm("right_knee", 1.0, 0.4)}
    f2_out = smoother.smooth_landmarks(f2_in)
    assert f2_out["right_knee"].x == pytest.approx(0.5)
    assert f2_out["right_knee"].y == pytest.approx(0.2)
    # Input dictionary/object must not be mutated
    assert f2_in["right_knee"].x == pytest.approx(1.0)

    # Low-visibility frame does not corrupt EMA state
    f3_low = {"right_knee": _lm("right_knee", 9.0, 9.0, visibility=0.1)}
    f3_out = smoother.smooth_landmarks(f3_low)
    assert f3_out["right_knee"].visibility == pytest.approx(0.1)

    # Two more missing frames exceed max_missing_frames=2 -> state resets
    smoother.smooth_landmarks({})
    smoother.smooth_landmarks({})

    # Reappearance after reset should jump cleanly to new coordinate (no stale drag)
    f6_out = smoother.smooth_landmarks({"right_knee": _lm("right_knee", 0.8, 0.8)})
    assert f6_out["right_knee"].x == pytest.approx(0.8)
    assert f6_out["right_knee"].y == pytest.approx(0.8)

    # NaN landmarks are safely skipped without crashing
    nan_out = smoother.smooth_landmarks({"right_knee": _lm("right_knee", math.nan, 0.5)})
    assert "right_knee" not in nan_out


# ---------------------------------------------------------------------------
# 4. Pose Result Validation & MediaPipe Pose Wrapper Tests
# ---------------------------------------------------------------------------


def test_pose_frame_result_validation_and_warnings() -> None:
    assert len(POSE_LANDMARK_NAMES) == 33

    # Valid complete core pose
    pose = _synthetic_standing_pose()
    valid_res = build_pose_frame_result(pose, frame_index=3, timestamp_sec=0.1, min_visibility=0.5)
    assert valid_res.detected is True
    assert valid_res.is_valid_for_measurement is True
    assert valid_res.missing_landmarks == []
    assert valid_res.visibility_issues == []

    # Empty landmarks -> not detected
    empty_res = build_pose_frame_result({}, frame_index=4, timestamp_sec=0.2)
    assert empty_res.detected is False
    assert empty_res.is_valid_for_measurement is False
    assert VisibilityIssue.OUT_OF_FRAME in empty_res.visibility_issues
    assert len(empty_res.missing_landmarks) == len(CORE_REHAB_LANDMARKS)

    # Landmark outside [0, 1] triggers heuristic OUT_OF_FRAME warning
    oob_pose = dict(pose)
    oob_pose["right_wrist"] = _lm("right_wrist", 1.15, 0.50, visibility=0.9)
    oob_res = build_pose_frame_result(oob_pose, min_visibility=0.5)
    assert VisibilityIssue.OUT_OF_FRAME in oob_res.visibility_issues
    assert any(w.code == "LANDMARKS_OUT_OF_FRAME" for w in oob_res.warnings)


def test_mediapipe_pose_detector_offline_and_invalid_frames() -> None:
    smoother = CausalEMASmoother(alpha=0.4, min_visibility=0.5)
    with MediaPipePoseDetector(
        static_image_mode=True,
        model_complexity=1,
        smoother=smoother,
    ) as detector:
        # Invalid frames handled safely without crashing
        res_none = detector.process_frame(None)  # type: ignore[arg-type]
        assert res_none.detected is False
        assert VisibilityIssue.INVALID_FRAME in res_none.visibility_issues

        res_empty = detector.process_frame(np.array([], dtype=np.uint8))
        assert res_empty.detected is False
        assert VisibilityIssue.INVALID_FRAME in res_empty.visibility_issues

        res_bad_cs = detector.process_frame(
            np.zeros((64, 64, 3), dtype=np.uint8), color_space="HSV"
        )
        assert res_bad_cs.detected is False
        assert VisibilityIssue.INVALID_FRAME in res_bad_cs.visibility_issues

        # Real offline MediaPipe inference on a valid blank BGR frame
        blank_bgr = np.zeros((240, 320, 3), dtype=np.uint8)
        res_blank = detector.process_frame(blank_bgr, frame_index=1, timestamp_sec=0.033)
        assert res_blank.frame_index == 1
        assert res_blank.detected is False
        assert res_blank.is_valid_for_measurement is False

    # Calling process_frame after close raises RuntimeError
    with pytest.raises(RuntimeError):
        detector.process_frame(np.zeros((64, 64, 3), dtype=np.uint8))
