"""Configuration for Exercise 18: Biceps Curl."""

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
    """Return provisional configuration for Biceps Curl."""
    return ExerciseConfig(
        exercise_id="biceps_curl",
        exercise_name="Biceps Curl",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="biceps_and_elbow_flexors",
        relevant_joints=["elbow", "shoulder"],
        required_landmarks=["right_hip", "right_shoulder", "right_elbow", "right_wrist"],
        optional_landmarks=["left_shoulder", "left_elbow", "left_wrist"],
        required_camera_views=[
            CameraView.SIDE_LEFT,
            CameraView.SIDE_RIGHT,
            CameraView.SIDE_EITHER,
            CameraView.OBLIQUE_45,
        ],
        camera_positioning_instructions=(
            "Position the camera to the side or at a 45-degree angle so the shoulder, "
            "elbow, wrist, and upper torso stay clearly visible."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_DECREASE,
        movement_direction="elbow_flexion_curl_upward",
        start_phase=PhaseThresholdRule(
            metric_name="elbow_angle",
            min_value=145.0,
            max_value=180.0,
            description="Arm lowered alongside the body with elbow extended (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="elbow_angle",
            min_value=30.0,
            max_value=75.0,
            description="Forearm curled upward toward shoulder while keeping upper arm steady (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="elbow_angle",
            min_value=145.0,
            max_value=180.0,
            description="Controlled lowering back to extended elbow start (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="elbow",
                role="primary",
                start_angle_min=145.0,
                start_angle_max=180.0,
                peak_angle_min=30.0,
                peak_angle_max=75.0,
                min_valid_rom=65.0,
            ),
            JointAngleRule(
                joint_name="shoulder",
                role="compensation_check",
                start_angle_min=0.0,
                start_angle_max=30.0,
                peak_angle_min=0.0,
                peak_angle_max=35.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=6.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.2,
            max_rep_duration_sec=10.0,
            max_trunk_lean_degrees=15.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "incomplete_elbow_flexion",
            "incomplete_elbow_extension_return",
            "excessive_shoulder_swing_or_trunk_lean",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires side or oblique view; direct front view foreshortens elbow flexion.",
            "2D estimation only; does not assess forearm pronation/supination or tendon load.",
        ],
        instructional_images=build_instructional_image_refs(
            "biceps_curl",
            [
                ("setup", "Stand or sit sideways to the camera with upper arm resting at your side."),
                ("start", "Begin with the elbow comfortably extended."),
                ("mid", "Bend the elbow smoothly to curl the forearm upward."),
                ("peak", "Pause briefly near the top without swinging the shoulder."),
                ("return", "Lower the forearm slowly back to the starting position."),
            ],
        ),
        config_version="1.0.0",
    )
