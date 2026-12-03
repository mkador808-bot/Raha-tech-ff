"""Configuration for Exercise 07: Glute Bridge."""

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
    """Return provisional configuration for Glute Bridge."""
    return ExerciseConfig(
        exercise_id="glute_bridge",
        exercise_name="Glute Bridge",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="glutes_and_hip_extensors",
        relevant_joints=["hip", "knee"],
        required_landmarks=["right_shoulder", "right_hip", "right_knee", "right_ankle"],
        optional_landmarks=["left_shoulder", "left_hip", "left_knee", "left_ankle"],
        required_camera_views=[CameraView.SIDE_LEFT, CameraView.SIDE_RIGHT, CameraView.SIDE_EITHER],
        camera_positioning_instructions=(
            "Place the camera at mat height to the side so shoulders, hips, knees, "
            "and ankles are fully visible."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_INCREASE,
        movement_direction="supine_pelvic_elevation_hip_extension",
        start_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=95.0,
            max_value=135.0,
            description="Supine hook-lying start with hips resting on the mat (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=155.0,
            max_value=180.0,
            description="Pelvis lifted into shoulder-hip-knee alignment (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=95.0,
            max_value=135.0,
            description="Controlled lowering of pelvis back to the mat (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="hip",
                role="primary",
                start_angle_min=95.0,
                start_angle_max=135.0,
                peak_angle_min=155.0,
                peak_angle_max=180.0,
                min_valid_rom=25.0,
            ),
            JointAngleRule(
                joint_name="knee",
                role="secondary",
                start_angle_min=65.0,
                start_angle_max=115.0,
                peak_angle_min=70.0,
                peak_angle_max=115.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=5.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.5,
            max_rep_duration_sec=12.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "incomplete_hip_extension",
            "incomplete_lowering_to_start",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires side view at mat level; front view cannot evaluate pelvic elevation.",
            "2D estimation cannot directly measure lumbar hyperextension or sacroiliac discomfort.",
        ],
        instructional_images=build_instructional_image_refs(
            "glute_bridge",
            [
                ("setup", "Lie on your back with knees bent, feet flat, and camera to the side."),
                ("start", "Rest hips comfortably on the mat with arms relaxed at your sides."),
                ("mid", "Press through your heels to lift your hips upward."),
                ("peak", "Pause briefly when shoulders, hips, and knees align."),
                ("return", "Lower your hips smoothly back down to the mat."),
            ],
        ),
        config_version="1.0.0",
    )
