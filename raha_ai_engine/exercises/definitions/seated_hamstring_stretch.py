"""Configuration for Exercise 16: Seated Hamstring Stretch."""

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
    """Return provisional configuration for Seated Hamstring Stretch (static hold)."""
    return ExerciseConfig(
        exercise_id="seated_hamstring_stretch",
        exercise_name="Seated Hamstring Stretch",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="hamstrings_posterior_thigh",
        relevant_joints=["hip", "knee"],
        required_landmarks=["right_shoulder", "right_hip", "right_knee", "right_ankle"],
        optional_landmarks=["right_foot_index", "left_hip", "left_knee"],
        required_camera_views=[CameraView.SIDE_LEFT, CameraView.SIDE_RIGHT, CameraView.SIDE_EITHER],
        camera_positioning_instructions=(
            "Position the camera to the side so the torso, hip hinge, extended knee, "
            "and ankle are fully visible."
        ),
        movement_mode=MovementMode.STATIC_STRETCH_HOLD,
        movement_direction="seated_forward_hip_hinge_static_stretch",
        start_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=80.0,
            max_value=115.0,
            description="Seated upright near edge of chair with target leg extended forward (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=45.0,
            max_value=78.0,
            description="Gentle forward hinge held steadily while keeping knee straight (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=80.0,
            max_value=115.0,
            description="Slow return to upright seated posture after completing the hold (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="hip",
                role="primary",
                start_angle_min=80.0,
                start_angle_max=115.0,
                peak_angle_min=45.0,
                peak_angle_max=78.0,
                min_valid_rom=15.0,
            ),
            JointAngleRule(
                joint_name="knee",
                role="secondary",
                start_angle_min=155.0,
                start_angle_max=180.0,
                peak_angle_min=155.0,
                peak_angle_max=180.0,
                min_valid_rom=0.0,
            ),
        ],
        repetition_hysteresis_degrees=5.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=5.0,
            max_rep_duration_sec=90.0,
            min_hold_duration_sec=15.0,
            max_knee_bend_deviation_degrees=20.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "excessive_knee_bending_during_stretch",
            "insufficient_stretch_hold_duration",
            "bouncing_during_static_stretch",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Static stretch measured by hold duration, NOT conventional repetition count.",
            "Requires side view; front view cannot evaluate hip hinge or knee extension.",
            "Stretch only to gentle tension; cannot detect nerve tension or sharp pain.",
        ],
        instructional_images=build_instructional_image_refs(
            "seated_hamstring_stretch",
            [
                ("setup", "Sit near the front edge of a stable chair sideways to the camera."),
                ("start", "Extend one leg straight forward with heel resting on the floor."),
                ("mid", "Keep your back tall and hinge gently forward from the hips."),
                ("peak", "Hold the comfortable stretch steadily without bouncing."),
                ("return", "Return slowly to an upright seated posture."),
            ],
        ),
        config_version="1.0.0",
    )
