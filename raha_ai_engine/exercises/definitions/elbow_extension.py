"""Configuration for Exercise 19: Elbow Extension."""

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
    """Return provisional configuration for Elbow Extension."""
    return ExerciseConfig(
        exercise_id="elbow_extension",
        exercise_name="Elbow Extension",
        exercise_category=RehabilitationSpecialty.HAND,
        target_body_region="triceps_and_elbow_joint",
        relevant_joints=["elbow", "shoulder"],
        required_landmarks=["right_hip", "right_shoulder", "right_elbow", "right_wrist"],
        optional_landmarks=["left_shoulder", "left_elbow", "left_wrist"],
        required_camera_views=[
            CameraView.FRONT,
            CameraView.OBLIQUE_45,
            CameraView.SIDE_LEFT,
            CameraView.SIDE_RIGHT,
            CameraView.SIDE_EITHER,
        ],
        camera_positioning_instructions=(
            "Stand in a Front or 3-4 view (or side profile) so your shoulder, elbow, "
            "wrist, and hip remain clearly visible throughout elbow extension."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_INCREASE,
        movement_direction="elbow_extension_straightening",
        start_phase=PhaseThresholdRule(
            metric_name="elbow_angle",
            min_value=55.0,
            max_value=105.0,
            description="Starting flexed elbow position near 90 degrees (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="elbow_angle",
            min_value=150.0,
            max_value=180.0,
            description="Elbow straightened smoothly toward comfortable full extension (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="elbow_angle",
            min_value=55.0,
            max_value=105.0,
            description="Controlled bend back to the starting flexed position (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="elbow",
                role="primary",
                start_angle_min=55.0,
                start_angle_max=105.0,
                peak_angle_min=150.0,
                peak_angle_max=180.0,
                min_valid_rom=45.0,
            ),
            JointAngleRule(
                joint_name="shoulder",
                role="compensation_check",
                start_angle_min=0.0,
                start_angle_max=45.0,
                peak_angle_min=0.0,
                peak_angle_max=45.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=6.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.2,
            max_rep_duration_sec=10.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "incomplete_elbow_extension",
            "shoulder_movement_compensation",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires side view; direct front view foreshortens elbow extension angle.",
            "2D estimation only; does not assess end-feel stiffness or post-fracture pain.",
        ],
        instructional_images=build_instructional_image_refs(
            "elbow_extension",
            [
                ("setup", "Sit or stand sideways to the camera with upper arm steady."),
                ("start", "Begin with the elbow bent near 90 degrees."),
                ("mid", "Straighten the elbow smoothly while keeping the upper arm still."),
                ("peak", "Pause briefly near comfortable full elbow extension."),
                ("return", "Bend the elbow back slowly to the starting position."),
            ],
        ),
        config_version="1.0.0",
    )
