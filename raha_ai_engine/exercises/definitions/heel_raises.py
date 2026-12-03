"""Configuration for Exercise 06: Heel Raises."""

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
    """Return provisional configuration for Heel Raises."""
    return ExerciseConfig(
        exercise_id="heel_raises",
        exercise_name="Heel Raises",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="calves_and_ankles",
        relevant_joints=["ankle", "knee"],
        required_landmarks=[
            "right_knee",
            "right_ankle",
            "right_heel",
            "right_foot_index",
        ],
        optional_landmarks=["left_knee", "left_ankle", "left_heel", "left_foot_index"],
        required_camera_views=[CameraView.SIDE_LEFT, CameraView.SIDE_RIGHT, CameraView.SIDE_EITHER],
        camera_positioning_instructions=(
            "Place the camera low to the side so the knees, ankles, heels, and toes "
            "are clearly visible against a contrasting floor."
        ),
        movement_mode=MovementMode.VERTICAL_ELEVATION,
        movement_direction="bilateral_heel_elevation_plantarflexion",
        start_phase=PhaseThresholdRule(
            metric_name="ankle_angle",
            min_value=80.0,
            max_value=105.0,
            description="Standing flat on both feet with heels resting on the floor (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="ankle_angle",
            min_value=115.0,
            max_value=155.0,
            description="Heels lifted off the floor into plantarflexion (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="ankle_angle",
            min_value=80.0,
            max_value=105.0,
            description="Controlled lowering of heels back to the floor (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="ankle",
                role="primary",
                start_angle_min=80.0,
                start_angle_max=105.0,
                peak_angle_min=115.0,
                peak_angle_max=155.0,
                min_valid_rom=18.0,
            ),
            JointAngleRule(
                joint_name="knee",
                role="compensation_check",
                start_angle_min=160.0,
                start_angle_max=180.0,
                peak_angle_min=160.0,
                peak_angle_max=180.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=4.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.2,
            max_rep_duration_sec=10.0,
            max_knee_bend_deviation_degrees=15.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "insufficient_heel_elevation",
            "excessive_knee_bending",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires clear visibility of heels and feet from the side; socks/floor contrast affects tracking.",
            "Use wall or chair support for balance if advised.",
            "2D heel elevation is an image-space heuristic, not a physical height in cm.",
        ],
        instructional_images=build_instructional_image_refs(
            "heel_raises",
            [
                ("setup", "Stand sideways to the camera with fingertips lightly on a stable support."),
                ("start", "Rest both heels flat on the floor with knees straight."),
                ("mid", "Push steadily onto the balls of your feet to lift your heels."),
                ("peak", "Pause briefly at the top of the heel raise."),
                ("return", "Lower your heels smoothly back to the floor."),
            ],
        ),
        config_version="1.0.0",
    )
