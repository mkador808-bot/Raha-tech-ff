"""Configuration for Exercise 03: Supported Squat."""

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
    """Return provisional configuration for Supported Squat."""
    return ExerciseConfig(
        exercise_id="supported_squat",
        exercise_name="Supported Squat",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="hips_knees_and_lower_extremities",
        relevant_joints=["knee", "hip"],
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
        optional_landmarks=["left_heel", "right_heel", "left_foot_index", "right_foot_index"],
        required_camera_views=[
            CameraView.SIDE_LEFT,
            CameraView.SIDE_RIGHT,
            CameraView.SIDE_EITHER,
            CameraView.OBLIQUE_45,
        ],
        camera_positioning_instructions=(
            "Position the camera to the side or at a 45-degree oblique angle showing "
            "shoulders, hips, knees, and ankles clearly."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_DECREASE,
        movement_direction="bilateral_hip_and_knee_flexion",
        start_phase=PhaseThresholdRule(
            metric_name="knee_angle",
            min_value=155.0,
            max_value=180.0,
            description="Upright supported standing position (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="knee_angle",
            min_value=90.0,
            max_value=135.0,
            description="Controlled mini-to-moderate squat depth (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="knee_angle",
            min_value=155.0,
            max_value=180.0,
            description="Return to upright standing posture (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="knee",
                role="primary",
                start_angle_min=155.0,
                start_angle_max=180.0,
                peak_angle_min=90.0,
                peak_angle_max=135.0,
                min_valid_rom=25.0,
            ),
            JointAngleRule(
                joint_name="hip",
                role="secondary",
                start_angle_min=155.0,
                start_angle_max=180.0,
                peak_angle_min=90.0,
                peak_angle_max=140.0,
                min_valid_rom=20.0,
            ),
        ],
        repetition_hysteresis_degrees=6.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.5,
            max_rep_duration_sec=12.0,
            max_trunk_lean_degrees=35.0,
            max_bilateral_asymmetry_degrees=15.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "insufficient_squat_depth",
            "incomplete_standing_return",
            "observable_left_right_asymmetry",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "2D projection cannot simultaneously verify sagittal depth and frontal knee valgus.",
            "Always use a stable support surface if recommended by the physiotherapist.",
            "Does not assess joint load, pain, or balance risk beyond observable posture.",
        ],
        instructional_images=build_instructional_image_refs(
            "supported_squat",
            [
                ("setup", "Stand with feet shoulder-width apart holding a stable support."),
                ("start", "Begin upright with knees softly extended."),
                ("mid", "Bend hips and knees together while lowering smoothly."),
                ("peak", "Hold briefly at comfortable squat depth."),
                ("return", "Press evenly through both feet to return to standing."),
            ],
        ),
        config_version="1.0.0",
    )
