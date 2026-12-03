"""Configuration for Exercise 20: Seated Shoulder External Rotation."""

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
    """Return provisional configuration for Seated Shoulder External Rotation."""
    return ExerciseConfig(
        exercise_id="seated_shoulder_external_rotation",
        exercise_name="Seated Shoulder External Rotation",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="rotator_cuff_external_rotators",
        relevant_joints=["shoulder", "elbow"],
        required_landmarks=[
            "left_shoulder",
            "right_shoulder",
            "right_elbow",
            "right_wrist",
            "right_hip",
        ],
        optional_landmarks=["left_elbow", "left_wrist", "left_hip"],
        required_camera_views=[CameraView.FRONT, CameraView.OBLIQUE_45],
        camera_positioning_instructions=(
            "Sit facing the camera directly (front view) with the elbow tucked at your "
            "side near 90 degrees so lateral forearm swing is observable. Pure side views "
            "cannot evaluate shoulder external rotation."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_INCREASE,
        movement_direction="forearm_external_rotation_outward",
        start_phase=PhaseThresholdRule(
            metric_name="shoulder_angle",
            min_value=0.0,
            max_value=20.0,
            description="Seated with elbow tucked at side (90 deg) and forearm near abdomen (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="shoulder_angle",
            min_value=35.0,
            max_value=75.0,
            description="Forearm rotated smoothly outward while keeping elbow close to torso (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="shoulder_angle",
            min_value=0.0,
            max_value=20.0,
            description="Controlled inward return to neutral starting position (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="shoulder",
                role="primary",
                start_angle_min=0.0,
                start_angle_max=20.0,
                peak_angle_min=35.0,
                peak_angle_max=75.0,
                min_valid_rom=20.0,
                calculation_method="2d_frontal_forearm_excursion_estimate",
            ),
            JointAngleRule(
                joint_name="elbow",
                role="secondary",
                start_angle_min=70.0,
                start_angle_max=110.0,
                peak_angle_min=70.0,
                peak_angle_max=110.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=5.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.5,
            max_rep_duration_sec=10.0,
            max_trunk_lean_degrees=15.0,
            min_confidence=0.65,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "elbow_drifting_away_from_torso",
            "insufficient_external_rotation_excursion",
            "trunk_rotation_or_lean_compensation",
            "movement_too_fast",
        ],
        confidence_requirements=0.65,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Axial humeral external rotation is difficult to quantify in 2D; estimate is only attempted in front or oblique views.",
            "Must suspend evaluation with 'Movement evaluation unavailable with the current camera position.' in pure side views.",
            "Not clinically validated goniometry; follow clinician limits for rotator cuff repairs.",
        ],
        instructional_images=build_instructional_image_refs(
            "seated_shoulder_external_rotation",
            [
                ("setup", "Sit upright facing the camera with elbow bent 90 degrees at your side."),
                ("start", "Rest forearm gently across the front of your waist."),
                ("mid", "Keep the elbow tucked against your side and rotate the forearm outward."),
                ("peak", "Pause briefly at comfortable outward rotation without twisting your trunk."),
                ("return", "Return the forearm smoothly back to the starting position."),
            ],
        ),
        config_version="1.0.0",
    )
