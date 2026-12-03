"""Configuration for Exercise 10: Ankle Pumps."""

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
    """Return provisional configuration for Ankle Pumps."""
    return ExerciseConfig(
        exercise_id="ankle_pumps",
        exercise_name="Ankle Pumps",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="ankle_dorsiflexors_and_plantarflexors",
        relevant_joints=["ankle"],
        required_landmarks=["right_knee", "right_ankle", "right_heel", "right_foot_index"],
        optional_landmarks=["left_knee", "left_ankle", "left_heel", "left_foot_index"],
        required_camera_views=[CameraView.SIDE_LEFT, CameraView.SIDE_RIGHT, CameraView.SIDE_EITHER],
        camera_positioning_instructions=(
            "Place the camera closely to the side of the lower leg so the knee, ankle, "
            "heel, and toes are clearly visible and unobstructed."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_INCREASE,
        movement_direction="ankle_dorsiflexion_to_plantarflexion",
        start_phase=PhaseThresholdRule(
            metric_name="ankle_angle",
            min_value=65.0,
            max_value=95.0,
            description="Foot pulled upward toward the shin in dorsiflexion (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="ankle_angle",
            min_value=115.0,
            max_value=155.0,
            description="Foot pointed away from the shin in plantarflexion (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="ankle_angle",
            min_value=65.0,
            max_value=95.0,
            description="Return pull of toes back toward dorsiflexion (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="ankle",
                role="primary",
                start_angle_min=65.0,
                start_angle_max=95.0,
                peak_angle_min=115.0,
                peak_angle_max=155.0,
                min_valid_rom=20.0,
            ),
        ],
        repetition_hysteresis_degrees=4.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.0,
            max_rep_duration_sec=8.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "limited_dorsiflexion_or_plantarflexion_range",
            "movement_too_fast",
            "foot_landmark_obscured",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires clear side-view visibility of the ankle and foot; distant or front views are unsuitable.",
            "2D estimation only; small foot landmarks can have lower tracking confidence in poor lighting.",
        ],
        instructional_images=build_instructional_image_refs(
            "ankle_pumps",
            [
                ("setup", "Sit or lie comfortably with the lower leg and foot visible from the side."),
                ("start", "Pull your toes gently up toward your shin (dorsiflexion)."),
                ("mid", "Smoothly point your foot downward away from your shin."),
                ("peak", "Pause briefly at comfortable plantarflexion."),
                ("return", "Pull your toes back up smoothly to complete one pump."),
            ],
        ),
        config_version="1.0.0",
    )
