"""Configuration for Exercise 01: Seated Knee Extension."""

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
    """Return provisional configuration for Seated Knee Extension."""
    return ExerciseConfig(
        exercise_id="seated_knee_extension",
        exercise_name="Seated Knee Extension",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="knee_and_quadriceps",
        relevant_joints=["knee", "hip"],
        required_landmarks=["right_hip", "right_knee", "right_ankle", "right_shoulder"],
        optional_landmarks=["left_hip", "left_knee", "left_ankle", "right_foot_index"],
        required_camera_views=[CameraView.SIDE_LEFT, CameraView.SIDE_RIGHT, CameraView.SIDE_EITHER],
        camera_positioning_instructions=(
            "Position the camera to the side of the chair so the hip, knee, and ankle "
            "of the active leg remain fully visible throughout extension."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_INCREASE,
        movement_direction="knee_extension_upward",
        start_phase=PhaseThresholdRule(
            metric_name="knee_angle",
            min_value=75.0,
            max_value=110.0,
            description="Seated starting position with knee bent near 90 degrees (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="knee_angle",
            min_value=155.0,
            max_value=180.0,
            description="Target extended knee position near full extension (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="knee_angle",
            min_value=75.0,
            max_value=115.0,
            description="Controlled return to seated knee flexion (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="knee",
                role="primary",
                start_angle_min=75.0,
                start_angle_max=110.0,
                peak_angle_min=155.0,
                peak_angle_max=180.0,
                min_valid_rom=40.0,
            ),
            JointAngleRule(
                joint_name="hip",
                role="compensation_check",
                start_angle_min=75.0,
                start_angle_max=115.0,
                peak_angle_min=75.0,
                peak_angle_max=120.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=6.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.5,
            max_rep_duration_sec=12.0,
            max_trunk_lean_degrees=20.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "incomplete_knee_extension",
            "excessive_backward_trunk_lean",
            "movement_too_fast",
            "incomplete_return_to_start",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "2D side-view estimation only; not clinically validated goniometry.",
            "Cannot reliably evaluate knee flexion/extension from a direct front view.",
            "Cannot detect joint pain, effusion, or internal ligament strain.",
        ],
        instructional_images=build_instructional_image_refs(
            "seated_knee_extension",
            [
                ("setup", "Sit upright on a stable chair with feet flat and camera to the side."),
                ("start", "Begin with the active knee bent near 90 degrees."),
                ("mid", "Slowly straighten the knee by lifting the foot upward."),
                ("peak", "Pause briefly near comfortable full knee extension."),
                ("return", "Lower the foot back down with control to the starting position."),
            ],
        ),
        config_version="1.0.0",
    )
