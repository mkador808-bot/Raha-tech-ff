"""Configuration for Exercise 05: Standing Knee Flexion."""

from __future__ import annotations

from raha_ai_engine.exercises.helpers import (
    PROVISIONAL_THRESHOLD_NOTE,
    build_instructional_image_refs,
)
from raha_ai_engine.schemas.common import RehabilitationSpecialty
from raha_ai_engine.schemas.exercise import (
    ExerciseConfig,
    JointAngleRule,
    MovementMode,
    PhaseThresholdRule,
    QualityRuleSet,
)
from raha_ai_engine.schemas.movement import CameraView


def get_config() -> ExerciseConfig:
    """Return provisional configuration for Standing Knee Flexion."""
    return ExerciseConfig(
        exercise_id="standing_knee_flexion",
        exercise_name="Standing Knee Flexion",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="hamstrings_and_knee",
        relevant_joints=["knee", "hip"],
        required_landmarks=["right_shoulder", "right_hip", "right_knee", "right_ankle"],
        optional_landmarks=["left_hip", "left_knee", "left_ankle", "right_heel"],
        required_camera_views=[CameraView.SIDE_LEFT, CameraView.SIDE_RIGHT, CameraView.SIDE_EITHER],
        camera_positioning_instructions=(
            "Stand sideways to the camera while holding a stable support so hip, knee, "
            "and ankle of the flexing leg are unobstructed."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_DECREASE,
        movement_direction="standing_knee_flexion_backward",
        start_phase=PhaseThresholdRule(
            metric_name="knee_angle",
            min_value=160.0,
            max_value=180.0,
            description="Upright standing position with knee straight (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="knee_angle",
            min_value=75.0,
            max_value=115.0,
            description="Heel curled toward glutes near ~90 degrees knee flexion (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="knee_angle",
            min_value=160.0,
            max_value=180.0,
            description="Controlled lowering of foot back toward standing (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="knee",
                role="primary",
                start_angle_min=160.0,
                start_angle_max=180.0,
                peak_angle_min=75.0,
                peak_angle_max=115.0,
                min_valid_rom=40.0,
            ),
            JointAngleRule(
                joint_name="hip",
                role="compensation_check",
                start_angle_min=160.0,
                start_angle_max=180.0,
                peak_angle_min=155.0,
                peak_angle_max=180.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=6.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.5,
            max_rep_duration_sec=10.0,
            max_trunk_lean_degrees=15.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "incomplete_knee_flexion",
            "forward_hip_flexion_compensation",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires side view; front view obscures sagittal knee flexion angle.",
            "Use stable hand support to maintain balance.",
            "2D estimate only; not a clinically validated goniometric measurement.",
        ],
        instructional_images=build_instructional_image_refs(
            "standing_knee_flexion",
            [
                ("setup", "Stand sideways to the camera holding the back of a sturdy chair."),
                ("start", "Keep thighs aligned and knee extended."),
                ("mid", "Bend the knee smoothly, bringing the heel backward."),
                ("peak", "Pause briefly near 90 degrees of knee bend."),
                ("return", "Lower the foot slowly back down to the floor."),
            ],
        ),
        config_version="1.0.0",
    )
