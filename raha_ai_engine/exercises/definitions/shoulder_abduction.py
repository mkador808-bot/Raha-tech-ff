"""Configuration for Exercise 09: Shoulder Abduction."""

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
    """Return provisional configuration for Shoulder Abduction."""
    return ExerciseConfig(
        exercise_id="shoulder_abduction",
        exercise_name="Shoulder Abduction",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="shoulder_deltoid_and_rotator_cuff",
        relevant_joints=["shoulder", "elbow"],
        required_landmarks=[
            "left_hip",
            "right_hip",
            "left_shoulder",
            "right_shoulder",
            "right_elbow",
            "right_wrist",
        ],
        optional_landmarks=["left_elbow", "left_wrist", "nose"],
        required_camera_views=[CameraView.FRONT, CameraView.BACK],
        camera_positioning_instructions=(
            "Face the camera directly with enough horizontal and overhead room so the "
            "arm stays fully inside the frame during lateral elevation."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_INCREASE,
        movement_direction="frontal_plane_lateral_arm_elevation",
        start_phase=PhaseThresholdRule(
            metric_name="shoulder_angle",
            min_value=0.0,
            max_value=30.0,
            description="Arm resting down alongside the body (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="shoulder_angle",
            min_value=120.0,
            max_value=175.0,
            description="Arm elevated laterally to target abduction range (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="shoulder_angle",
            min_value=0.0,
            max_value=30.0,
            description="Controlled lowering of arm back to the side (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="shoulder",
                role="primary",
                start_angle_min=0.0,
                start_angle_max=30.0,
                peak_angle_min=120.0,
                peak_angle_max=175.0,
                min_valid_rom=55.0,
            ),
            JointAngleRule(
                joint_name="elbow",
                role="secondary",
                start_angle_min=150.0,
                start_angle_max=180.0,
                peak_angle_min=145.0,
                peak_angle_max=180.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=6.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.5,
            max_rep_duration_sec=12.0,
            max_trunk_lean_degrees=15.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "incomplete_lateral_elevation",
            "lateral_trunk_lean_compensation",
            "shoulder_shrugging_observable",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires front or back view; side view cannot reliably track lateral shoulder abduction.",
            "2D estimation only; does not assess rotator cuff impingement or shoulder pain.",
        ],
        instructional_images=build_instructional_image_refs(
            "shoulder_abduction",
            [
                ("setup", "Stand or sit facing the camera with full arm span visible."),
                ("start", "Keep the arm relaxed at your side and torso upright."),
                ("mid", "Lift the arm smoothly out to the side without leaning."),
                ("peak", "Pause briefly at your comfortable abduction height."),
                ("return", "Lower the arm slowly back to the starting position."),
            ],
        ),
        config_version="1.0.0",
    )
