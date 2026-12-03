"""Configuration for Exercise 02: Straight Leg Raise."""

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
    """Return provisional configuration for Straight Leg Raise."""
    return ExerciseConfig(
        exercise_id="straight_leg_raise",
        exercise_name="Straight Leg Raise",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="hip_flexors_and_quadriceps",
        relevant_joints=["hip", "knee"],
        required_landmarks=["right_shoulder", "right_hip", "right_knee", "right_ankle"],
        optional_landmarks=["left_hip", "left_knee", "left_ankle"],
        required_camera_views=[CameraView.SIDE_LEFT, CameraView.SIDE_RIGHT, CameraView.SIDE_EITHER],
        camera_positioning_instructions=(
            "Position the camera to the side at mat level so the shoulder, hip, knee, "
            "and ankle of the raised leg are visible."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_DECREASE,
        movement_direction="supine_hip_flexion_with_extended_knee",
        start_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=155.0,
            max_value=180.0,
            description="Supine starting position with active leg resting straight (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=110.0,
            max_value=145.0,
            description="Active leg elevated ~35-70 degrees off the surface (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=155.0,
            max_value=180.0,
            description="Controlled lowering back to the starting surface (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="hip",
                role="primary",
                start_angle_min=155.0,
                start_angle_max=180.0,
                peak_angle_min=110.0,
                peak_angle_max=145.0,
                min_valid_rom=25.0,
            ),
            JointAngleRule(
                joint_name="knee",
                role="secondary",
                start_angle_min=160.0,
                start_angle_max=180.0,
                peak_angle_min=160.0,
                peak_angle_max=180.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=5.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.5,
            max_rep_duration_sec=12.0,
            max_knee_bend_deviation_degrees=20.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "excessive_knee_bending_during_raise",
            "insufficient_leg_elevation",
            "movement_too_fast",
            "incomplete_return_to_start",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "2D side-view estimation only; cannot assess lumbar spine arching accurately.",
            "Front-view camera cannot reliably measure supine leg raise angle.",
            "Does not evaluate pain or hip flexor irritation.",
        ],
        instructional_images=build_instructional_image_refs(
            "straight_leg_raise",
            [
                ("setup", "Lie flat on your back with the opposite knee bent and camera to the side."),
                ("start", "Keep the active leg straight on the mat."),
                ("mid", "Lift the straight leg slowly upward without bending the knee."),
                ("peak", "Pause briefly at the comfortable target height."),
                ("return", "Lower the leg smoothly back to the starting position."),
            ],
        ),
        config_version="1.0.0",
    )
