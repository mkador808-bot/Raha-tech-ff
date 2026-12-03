"""Configuration for Exercise 14: Side-Lying Leg Raise."""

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
    """Return provisional configuration for Side-Lying Leg Raise."""
    return ExerciseConfig(
        exercise_id="side_lying_leg_raise",
        exercise_name="Side-Lying Leg Raise",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="hip_abductors_and_lateral_hip",
        relevant_joints=["hip", "knee"],
        required_landmarks=[
            "right_shoulder",
            "right_hip",
            "right_knee",
            "right_ankle",
            "left_hip",
        ],
        optional_landmarks=["left_shoulder", "left_knee", "left_ankle"],
        required_camera_views=[CameraView.FRONT, CameraView.BACK],
        camera_positioning_instructions=(
            "Place the camera at mat height facing the front of your side-lying body "
            "so the torso, hip, straight top leg, and ankle stay in full view."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_DECREASE,
        movement_direction="side_lying_lateral_leg_abduction",
        start_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=165.0,
            max_value=180.0,
            description="Side-lying start with top leg straight and aligned with torso (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=125.0,
            max_value=150.0,
            description="Top leg lifted ~30-55 degrees upward in lateral abduction (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=165.0,
            max_value=180.0,
            description="Controlled lowering of top leg back to starting alignment (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="hip",
                role="primary",
                start_angle_min=165.0,
                start_angle_max=180.0,
                peak_angle_min=125.0,
                peak_angle_max=150.0,
                min_valid_rom=20.0,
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
            max_rep_duration_sec=10.0,
            max_knee_bend_deviation_degrees=18.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "insufficient_leg_elevation",
            "excessive_knee_bending",
            "observable_hip_alignment_shift",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires front-facing or rear-facing camera relative to the side-lying body.",
            "2D estimation cannot directly measure forward hip drift or trochanteric pain.",
        ],
        instructional_images=build_instructional_image_refs(
            "side_lying_leg_raise",
            [
                ("setup", "Lie on your side facing the camera with body in a straight line."),
                ("start", "Keep the top leg straight and resting over the bottom leg."),
                ("mid", "Lift the top leg smoothly upward without rolling your hips."),
                ("peak", "Pause briefly at comfortable hip abduction height."),
                ("return", "Lower the top leg slowly back to the starting position."),
            ],
        ),
        config_version="1.0.0",
    )
