"""Configuration for Exercise 15: Prone Hip Extension."""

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
    """Return provisional configuration for Prone Hip Extension."""
    return ExerciseConfig(
        exercise_id="prone_hip_extension",
        exercise_name="Prone Hip Extension",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="glutes_and_hamstrings",
        relevant_joints=["hip", "knee"],
        required_landmarks=["right_shoulder", "right_hip", "right_knee", "right_ankle"],
        optional_landmarks=["left_hip", "left_knee", "left_ankle"],
        required_camera_views=[CameraView.SIDE_LEFT, CameraView.SIDE_RIGHT, CameraView.SIDE_EITHER],
        camera_positioning_instructions=(
            "Place the camera at mat height to the side so the torso, hip, knee, and "
            "ankle of the lifting leg are clearly visible."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_DECREASE,
        movement_direction="prone_backward_hip_extension",
        start_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=165.0,
            max_value=180.0,
            description="Lying face down with both legs resting straight on the mat (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=140.0,
            max_value=162.0,
            description="Straight leg lifted ~18-40 degrees into hip extension (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=165.0,
            max_value=180.0,
            description="Controlled lowering of leg back to the mat (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="hip",
                role="primary",
                start_angle_min=165.0,
                start_angle_max=180.0,
                peak_angle_min=140.0,
                peak_angle_max=162.0,
                min_valid_rom=12.0,
            ),
            JointAngleRule(
                joint_name="knee",
                role="secondary",
                start_angle_min=160.0,
                start_angle_max=180.0,
                peak_angle_min=155.0,
                peak_angle_max=180.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=4.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.5,
            max_rep_duration_sec=10.0,
            max_knee_bend_deviation_degrees=20.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "excessive_knee_bending",
            "insufficient_hip_extension",
            "observable_lumbar_trunk_lifting",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires side view at mat height; front or rear views cannot evaluate hip extension angle.",
            "Do not arch the lower back excessively; stop if lumbar discomfort occurs.",
            "2D estimate only; cannot directly detect lumbar facet compression or pain.",
        ],
        instructional_images=build_instructional_image_refs(
            "prone_hip_extension",
            [
                ("setup", "Lie face down on a mat with camera positioned to the side."),
                ("start", "Keep both legs straight and pelvis resting flat on the mat."),
                ("mid", "Lift one straight leg gently upward from the hip."),
                ("peak", "Pause briefly at comfortable extension without arching the lower back."),
                ("return", "Lower the leg smoothly back to the mat."),
            ],
        ),
        config_version="1.0.0",
    )
