"""Configuration for Exercise 04: Standing Hip Abduction."""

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
    """Return provisional configuration for Standing Hip Abduction."""
    return ExerciseConfig(
        exercise_id="standing_hip_abduction",
        exercise_name="Standing Hip Abduction",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="hip_abductors",
        relevant_joints=["hip"],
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
        required_camera_views=[CameraView.FRONT, CameraView.BACK],
        camera_positioning_instructions=(
            "Face the camera directly (front view) with full body visible so lateral "
            "leg movement and trunk alignment can be observed."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_DECREASE,
        movement_direction="lateral_hip_abduction",
        start_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=165.0,
            max_value=180.0,
            description="Standing upright with feet close together (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=130.0,
            max_value=155.0,
            description="Active leg abducted ~25-50 degrees laterally (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=165.0,
            max_value=180.0,
            description="Controlled return of active leg to neutral stance (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="hip",
                role="primary",
                start_angle_min=165.0,
                start_angle_max=180.0,
                peak_angle_min=130.0,
                peak_angle_max=155.0,
                min_valid_rom=18.0,
            ),
        ],
        repetition_hysteresis_degrees=4.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.2,
            max_rep_duration_sec=10.0,
            max_trunk_lean_degrees=15.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "insufficient_lateral_elevation",
            "excessive_lateral_trunk_lean",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires front or back view; side view cannot observe lateral hip abduction.",
            "Hold a stable chair or wall if balance support is needed.",
            "2D estimation only; does not detect pelvic rotation or hip joint pain.",
        ],
        instructional_images=build_instructional_image_refs(
            "standing_hip_abduction",
            [
                ("setup", "Stand upright facing the camera with light hand support if needed."),
                ("start", "Keep both legs straight and trunk tall."),
                ("mid", "Lift one leg smoothly out to the side without leaning the torso."),
                ("peak", "Pause briefly at comfortable lateral range."),
                ("return", "Lower the leg slowly back to the starting stance."),
            ],
        ),
        config_version="1.0.0",
    )
