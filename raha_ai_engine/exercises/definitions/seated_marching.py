"""Configuration for Exercise 12: Seated Marching."""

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
    """Return provisional configuration for Seated Marching."""
    return ExerciseConfig(
        exercise_id="seated_marching",
        exercise_name="Seated Marching",
        exercise_category=RehabilitationSpecialty.GERIATRIC,
        target_body_region="hip_flexors_and_core_stability",
        relevant_joints=["hip", "knee"],
        required_landmarks=[
            "left_shoulder",
            "right_shoulder",
            "left_hip",
            "right_hip",
            "left_knee",
            "right_knee",
            "left_ankle",
            "right_ankle",
        ],
        optional_landmarks=["nose"],
        required_camera_views=[CameraView.FRONT, CameraView.OBLIQUE_45],
        camera_positioning_instructions=(
            "Position the camera in front or at a 45-degree angle so both knees, hips, "
            "and shoulders remain visible for alternating left/right leg counting."
        ),
        movement_mode=MovementMode.ALTERNATING_BILATERAL,
        movement_direction="alternating_seated_hip_flexion_knee_lift",
        start_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=80.0,
            max_value=115.0,
            description="Seated upright with both feet resting flat on the floor (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=45.0,
            max_value=75.0,
            description="Active knee lifted smoothly upward in alternating march (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=80.0,
            max_value=115.0,
            description="Foot returned smoothly to the floor before switching sides (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="hip",
                role="primary",
                start_angle_min=80.0,
                start_angle_max=115.0,
                peak_angle_min=45.0,
                peak_angle_max=75.0,
                min_valid_rom=18.0,
            ),
            JointAngleRule(
                joint_name="knee",
                role="secondary",
                start_angle_min=75.0,
                start_angle_max=115.0,
                peak_angle_min=70.0,
                peak_angle_max=115.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=5.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.0,
            max_rep_duration_sec=8.0,
            max_trunk_lean_degrees=18.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "insufficient_knee_lift",
            "excessive_trunk_leaning_or_rocking",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Side view may occlude the far leg during alternating marching; use front or 45-degree oblique view.",
            "Sit on a sturdy, non-rolling chair.",
            "2D estimation only; does not assess hip impingement or fatigue.",
        ],
        instructional_images=build_instructional_image_refs(
            "seated_marching",
            [
                ("setup", "Sit tall on a sturdy chair facing the camera or at a slight angle."),
                ("start", "Rest both feet flat on the floor with upright posture."),
                ("mid", "Lift one knee smoothly upward while keeping the torso steady."),
                ("peak", "Pause briefly at a comfortable knee-lift height."),
                ("return", "Lower the foot with control and repeat with the opposite leg."),
            ],
        ),
        config_version="1.0.0",
    )
