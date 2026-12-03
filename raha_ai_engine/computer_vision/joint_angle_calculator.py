"""Reusable 2D joint angle calculator for monocular pose landmarks.

Coordinate System & Angle Conventions:
- Uses 2D normalized image coordinates `(x, y)` (or aspect-corrected coordinates
  when `image_width` and `image_height` are supplied).
- Every three-point joint angle `(A, B, C)` computes the interior angle at vertex
  `B` between vectors `BA = A - B` and `BC = C - B`, in degrees `[0.0, 180.0]`:
      theta = degrees(arccos(clip(dot(BA, BC) / (||BA|| * ||BC||), -1.0, 1.0)))
- Examples:
  - Straight limb (`A`, `B`, `C` collinear with `B` between `A` and `C`) -> `180.0 deg`.
  - Right-angle bend (`BA` perpendicular to `BC`) -> `90.0 deg`.
  - Fully folded limb (`A` and `C` in the same direction from `B`) -> `0.0 deg`.

Clinical Safety & Provenance Notice:
- All angles produced by this module are 2D projected approximations tagged as
  `DataProvenance.ESTIMATED_2D_CV`.
- They are NOT equivalent to clinically validated 3D goniometry and depend on
  camera orientation relative to the anatomical movement plane.
"""

from __future__ import annotations

import math
from typing import Literal

import numpy as np

from raha_ai_engine.computer_vision.coordinates import is_finite_point
from raha_ai_engine.schemas.common import DataProvenance
from raha_ai_engine.schemas.movement import JointAngleMeasurement, LandmarkPoint

JointSide = Literal["left", "right"]
SupportedJointName = Literal["shoulder", "elbow", "hip", "knee", "ankle"]

# Three-point landmark triplets (proximal, vertex, distal) per joint and side
JOINT_LANDMARK_TRIPLETS: dict[tuple[SupportedJointName, JointSide], tuple[str, str, str]] = {
    ("shoulder", "left"): ("left_hip", "left_shoulder", "left_elbow"),
    ("shoulder", "right"): ("right_hip", "right_shoulder", "right_elbow"),
    ("elbow", "left"): ("left_shoulder", "left_elbow", "left_wrist"),
    ("elbow", "right"): ("right_shoulder", "right_elbow", "right_wrist"),
    ("hip", "left"): ("left_shoulder", "left_hip", "left_knee"),
    ("hip", "right"): ("right_shoulder", "right_hip", "right_knee"),
    ("knee", "left"): ("left_hip", "left_knee", "left_ankle"),
    ("knee", "right"): ("right_hip", "right_knee", "right_ankle"),
    ("ankle", "left"): ("left_knee", "left_ankle", "left_foot_index"),
    ("ankle", "right"): ("right_knee", "right_ankle", "right_foot_index"),
}

_ZERO_VECTOR_EPS = 1e-8


def compute_three_point_angle_2d(
    point_a: tuple[float, float],
    vertex_b: tuple[float, float],
    point_c: tuple[float, float],
) -> float | None:
    """Compute interior angle at `vertex_b` in degrees [0.0, 180.0].

    Returns `None` if any coordinate is non-finite or either vector has zero length.
    """
    if (
        not is_finite_point(point_a[0], point_a[1])
        or not is_finite_point(vertex_b[0], vertex_b[1])
        or not is_finite_point(point_c[0], point_c[1])
    ):
        return None

    vec_ba = np.array([point_a[0] - vertex_b[0], point_a[1] - vertex_b[1]], dtype=np.float64)
    vec_bc = np.array([point_c[0] - vertex_b[0], point_c[1] - vertex_b[1]], dtype=np.float64)

    norm_ba = float(np.linalg.norm(vec_ba))
    norm_bc = float(np.linalg.norm(vec_bc))
    if norm_ba < _ZERO_VECTOR_EPS or norm_bc < _ZERO_VECTOR_EPS:
        return None

    cosine = float(np.dot(vec_ba, vec_bc) / (norm_ba * norm_bc))
    cosine_clamped = float(np.clip(cosine, -1.0, 1.0))
    angle_deg = math.degrees(math.acos(cosine_clamped))
    return round(angle_deg, 2)


class JointAngleCalculator:
    """Reusable calculator for 2D projected joint angles from pose landmarks."""

    def __init__(self, *, min_visibility: float = 0.5) -> None:
        if not (0.0 <= min_visibility <= 1.0):
            raise ValueError(
                f"min_visibility must be in [0.0, 1.0], got {min_visibility}."
            )
        self._min_visibility = min_visibility

    @property
    def min_visibility(self) -> float:
        return self._min_visibility

    def calculate_triplet_angle(
        self,
        landmarks: dict[str, LandmarkPoint],
        *,
        joint_name: str,
        side: Literal["left", "right", "bilateral", "central"],
        triplet: tuple[str, str, str],
        timestamp_sec: float = 0.0,
        image_width: int | None = None,
        image_height: int | None = None,
    ) -> JointAngleMeasurement:
        """Calculate a 2D interior angle for any named 3-landmark triplet."""
        a_name, b_name, c_name = triplet
        relevant = [a_name, b_name, c_name]

        lm_a = landmarks.get(a_name)
        lm_b = landmarks.get(b_name)
        lm_c = landmarks.get(c_name)
        missing = [
            name
            for name, lm in ((a_name, lm_a), (b_name, lm_b), (c_name, lm_c))
            if lm is None
        ]
        if missing:
            return JointAngleMeasurement(
                joint_name=joint_name,
                side=side,
                angle_degrees=None,
                timestamp_sec=timestamp_sec,
                confidence=0.0,
                is_valid=False,
                relevant_landmarks=relevant,
                calculation_method="2d_three_point_vector_angle",
                provenance=DataProvenance.ESTIMATED_2D_CV,
                invalid_reason=f"Missing required landmark(s): {', '.join(missing)}.",
            )

        assert lm_a is not None and lm_b is not None and lm_c is not None

        for lm in (lm_a, lm_b, lm_c):
            if not is_finite_point(lm.x, lm.y) or not math.isfinite(lm.visibility):
                return JointAngleMeasurement(
                    joint_name=joint_name,
                    side=side,
                    angle_degrees=None,
                    timestamp_sec=timestamp_sec,
                    confidence=0.0,
                    is_valid=False,
                    relevant_landmarks=relevant,
                    calculation_method="2d_three_point_vector_angle",
                    provenance=DataProvenance.ESTIMATED_2D_CV,
                    invalid_reason=f"Non-finite coordinates or visibility on landmark '{lm.name}'.",
                )

        min_conf = min(lm_a.visibility, lm_b.visibility, lm_c.visibility)
        avg_conf = round((lm_a.visibility + lm_b.visibility + lm_c.visibility) / 3.0, 4)
        if min_conf < self._min_visibility:
            return JointAngleMeasurement(
                joint_name=joint_name,
                side=side,
                angle_degrees=None,
                timestamp_sec=timestamp_sec,
                confidence=avg_conf,
                is_valid=False,
                relevant_landmarks=relevant,
                calculation_method="2d_three_point_vector_angle",
                provenance=DataProvenance.ESTIMATED_2D_CV,
                invalid_reason=(
                    f"Minimum landmark visibility ({min_conf:.2f}) is below "
                    f"threshold ({self._min_visibility:.2f})."
                ),
            )

        scale_x = float(image_width) if (image_width and image_width > 0) else 1.0
        scale_y = float(image_height) if (image_height and image_height > 0) else 1.0
        method = (
            "2d_three_point_pixel_scaled_angle"
            if (image_width and image_height and image_width > 0 and image_height > 0)
            else "2d_three_point_vector_angle"
        )

        angle = compute_three_point_angle_2d(
            (lm_a.x * scale_x, lm_a.y * scale_y),
            (lm_b.x * scale_x, lm_b.y * scale_y),
            (lm_c.x * scale_x, lm_c.y * scale_y),
        )
        if angle is None:
            return JointAngleMeasurement(
                joint_name=joint_name,
                side=side,
                angle_degrees=None,
                timestamp_sec=timestamp_sec,
                confidence=avg_conf,
                is_valid=False,
                relevant_landmarks=relevant,
                calculation_method=method,
                provenance=DataProvenance.ESTIMATED_2D_CV,
                invalid_reason="Degenerate zero-length vector between joint landmarks.",
            )

        return JointAngleMeasurement(
            joint_name=joint_name,
            side=side,
            angle_degrees=angle,
            timestamp_sec=timestamp_sec,
            confidence=avg_conf,
            is_valid=True,
            relevant_landmarks=relevant,
            calculation_method=method,
            provenance=DataProvenance.ESTIMATED_2D_CV,
            invalid_reason=None,
        )

    def calculate_joint_angle(
        self,
        landmarks: dict[str, LandmarkPoint],
        *,
        joint: SupportedJointName,
        side: JointSide = "right",
        timestamp_sec: float = 0.0,
        image_width: int | None = None,
        image_height: int | None = None,
    ) -> JointAngleMeasurement:
        """Compute a supported 2D joint angle (`shoulder`, `elbow`, `hip`, `knee`, `ankle`)."""
        key = (joint, side)
        if key not in JOINT_LANDMARK_TRIPLETS:
            raise ValueError(f"Unsupported joint/side combination: {joint}/{side}")
        triplet = JOINT_LANDMARK_TRIPLETS[key]
        return self.calculate_triplet_angle(
            landmarks,
            joint_name=joint,
            side=side,
            triplet=triplet,
            timestamp_sec=timestamp_sec,
            image_width=image_width,
            image_height=image_height,
        )

    def calculate_all_supported_angles(
        self,
        landmarks: dict[str, LandmarkPoint],
        *,
        timestamp_sec: float = 0.0,
        image_width: int | None = None,
        image_height: int | None = None,
    ) -> dict[str, JointAngleMeasurement]:
        """Compute all 10 supported left/right 2D joint angles in one call."""
        results: dict[str, JointAngleMeasurement] = {}
        for (joint, side) in JOINT_LANDMARK_TRIPLETS:
            results[f"{side}_{joint}"] = self.calculate_joint_angle(
                landmarks,
                joint=joint,
                side=side,
                timestamp_sec=timestamp_sec,
                image_width=image_width,
                image_height=image_height,
            )
        return results
