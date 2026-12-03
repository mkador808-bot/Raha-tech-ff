"""Configuration for Exercise 08: Shoulder Flexion."""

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
    """Return provisional configuration for Shoulder Flexion."""
    return ExerciseConfig(
        exercise_id="shoulder_flexion",
        exercise_name="Shoulder Flexion",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="shoulder_anterior_flexors",
        relevant_joints=["shoulder", "elbow"],
        required_landmarks=["right_hip", "right_shoulder", "right_elbow", "right_wrist"],
        optional_landmarks=["left_hip", "left_shoulder", "left_elbow", "left_wrist"],
        required_camera_views=[CameraView.SIDE_LEFT, CameraView.SIDE_RIGHT, CameraView.SIDE_EITHER],
        camera_positioning_instructions=(
            "Position the camera to the side of the moving arm with enough overhead "
            "clearance so the wrist remains in frame at full arm elevation."
        ),
        movement_mode=MovementMode.REPETITION_ANGLE_INCREASE,
        movement_direction="sagittal_arm_elevation_forward",
        start_phase=PhaseThresholdRule(
            metric_name="shoulder_angle",
            min_value=0.0,
            max_value=30.0,
            description="Arm resting down alongside the torso (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="shoulder_angle",
            min_value=130.0,
            max_value=180.0,
            description="Arm elevated forward toward overhead target range (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="shoulder_angle",
            min_value=0.0,
            max_value=30.0,
            description="Controlled lowering of the arm back to the side (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="shoulder",
                role="primary",
                start_angle_min=0.0,
                start_angle_max=30.0,
                peak_angle_min=130.0,
                peak_angle_max=180.0,
                min_valid_rom=60.0,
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
            max_trunk_lean_degrees=18.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "incomplete_shoulder_elevation",
            "excessive_backward_trunk_lean",
            "excessive_elbow_bending",
            "movement_too_fast",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Requires side view; front view foreshortens forward shoulder flexion.",
            "Do not force overhead elevation into sharp shoulder pain; follow clinician ROM limits.",
            "2D estimate only; cannot detect scapular winging or subacromial impingement.",
        ],
        instructional_images=build_instructional_image_refs(
            "shoulder_flexion",
            [
                ("setup", "Stand or sit sideways to the camera with full overhead space visible."),
                ("start", "Begin with the arm relaxed at your side."),
                ("mid", "Raise the arm smoothly forward with the elbow gently extended."),
                ("peak", "Pause briefly at your comfortable overhead elevation limit."),
                ("return", "Lower the arm slowly back to your side."),
            ],
        ),
        config_version="1.0.0",
    )
