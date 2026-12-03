"""Configuration for Exercise 11: Wall Push-Ups."""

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
    """Return provisional configuration for Wall Push-Ups."""
    return ExerciseConfig(
        exercise_id="wall_push_ups",
        exercise_name="Wall Push-Ups",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="chest_shoulders_and_triceps",
        relevant_joints=["elbow", "shoulder", "hip"],
        required_landmarks=[
            "right_shoulder",
            "right_elbow",
            "right_wrist",
            "right_hip",
            "right_ankle",
        ],
        optional_landmarks=["left_shoulder", "left_elbow", "left_wrist", "right_knee"],
        required_camera_views=[CameraView.SIDE_LEFT, CameraView.SIDE_RIGHT, CameraView.SIDE_EITHER],
        camera_positioning_instructions=(
            "Position the camera to the side showing the wall contact hands, elbows, "
            "shoulders, hips, and body alignment."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_DECREASE,
        movement_direction="elbow_flexion_toward_wall_then_extension",
        start_phase=PhaseThresholdRule(
            metric_name="elbow_angle",
            min_value=150.0,
            max_value=180.0,
            description="Arms extended with hands placed comfortably on the wall (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="elbow_angle",
            min_value=70.0,
            max_value=115.0,
            description="Elbows bent as chest approaches the wall with straight body line (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="elbow_angle",
            min_value=150.0,
            max_value=180.0,
            description="Controlled press back to extended arms (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="elbow",
                role="primary",
                start_angle_min=150.0,
                start_angle_max=180.0,
                peak_angle_min=70.0,
                peak_angle_max=115.0,
                min_valid_rom=35.0,
            ),
            JointAngleRule(
                joint_name="hip",
                role="compensation_check",
                start_angle_min=155.0,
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
            max_trunk_lean_degrees=20.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "incomplete_elbow_flexion",
            "incomplete_arm_extension_return",
            "observable_hip_sag_or_hinge",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires side view; back view cannot reliably measure elbow flexion depth.",
            "Ensure footwear has non-slip traction on the floor.",
            "2D estimation only; does not assess wrist/shoulder joint pain or scapular stability.",
        ],
        instructional_images=build_instructional_image_refs(
            "wall_push_ups",
            [
                ("setup", "Stand facing a sturdy wall at arm's length with camera to the side."),
                ("start", "Place hands at shoulder height with elbows extended."),
                ("mid", "Bend elbows slowly to bring your chest toward the wall."),
                ("peak", "Pause briefly near comfortable elbow bend while keeping hips aligned."),
                ("return", "Push back smoothly to the starting arm-extended position."),
            ],
        ),
        config_version="1.0.0",
    )
