"""Configuration for Exercise 13: Clamshell Exercise."""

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
    """Return provisional configuration for Clamshell Exercise."""
    return ExerciseConfig(
        exercise_id="clamshell",
        exercise_name="Clamshell Exercise",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="hip_external_rotators_and_gluteus_medius",
        relevant_joints=["hip", "knee"],
        required_landmarks=[
            "left_hip",
            "right_hip",
            "left_knee",
            "right_knee",
            "left_ankle",
            "right_ankle",
        ],
        optional_landmarks=["left_shoulder", "right_shoulder"],
        required_camera_views=[CameraView.FRONT, CameraView.OBLIQUE_45],
        camera_positioning_instructions=(
            "Position the camera facing the front of your side-lying body (or at a 45-degree "
            "oblique angle at mat height) so separation between the top and bottom knees is visible."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_INCREASE,
        movement_direction="side_lying_hip_external_rotation_knee_separation",
        start_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=10.0,
            max_value=30.0,
            description="Side-lying start with knees stacked and ankles together (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=45.0,
            max_value=80.0,
            description="Top knee opened upward while keeping feet together (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=10.0,
            max_value=30.0,
            description="Controlled closing of top knee back to stacked start (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="hip",
                role="primary",
                start_angle_min=10.0,
                start_angle_max=30.0,
                peak_angle_min=45.0,
                peak_angle_max=80.0,
                min_valid_rom=20.0,
            ),
            JointAngleRule(
                joint_name="knee",
                role="secondary",
                start_angle_min=65.0,
                start_angle_max=115.0,
                peak_angle_min=65.0,
                peak_angle_max=115.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=5.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.5,
            max_rep_duration_sec=10.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "insufficient_knee_separation",
            "observable_pelvic_roll_backward",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires a camera angle that clearly shows knee separation; pure overhead or rear views are unsupported.",
            "2D projection cannot precisely quantify 3D hip external rotation torque or pelvic roll.",
        ],
        instructional_images=build_instructional_image_refs(
            "clamshell",
            [
                ("setup", "Lie on your side with hips and knees bent, ankles stacked, facing the camera."),
                ("start", "Keep both knees resting together with pelvis steady."),
                ("mid", "Lift the top knee upward like a clamshell while keeping feet together."),
                ("peak", "Pause briefly without letting your hips roll backward."),
                ("return", "Lower the top knee smoothly back to the starting position."),
            ],
        ),
        config_version="1.0.0",
    )
