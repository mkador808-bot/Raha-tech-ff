"""Configuration for Exercise 17: Standing Calf Stretch."""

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
    """Return provisional configuration for Standing Calf Stretch (static hold)."""
    return ExerciseConfig(
        exercise_id="standing_calf_stretch",
        exercise_name="Standing Calf Stretch",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="calves_gastrocnemius_and_achilles",
        relevant_joints=["ankle", "knee"],
        required_landmarks=[
            "right_hip",
            "right_knee",
            "right_ankle",
            "right_heel",
            "right_foot_index",
        ],
        optional_landmarks=["left_knee", "left_ankle", "right_shoulder"],
        required_camera_views=[CameraView.SIDE_LEFT, CameraView.SIDE_RIGHT, CameraView.SIDE_EITHER],
        camera_positioning_instructions=(
            "Position the camera to the side showing the wall-supported stance, straight "
            "back knee, back heel on the floor, and front bent knee."
        ),
        movement_mode=MovementMode.STATIC_STRETCH_HOLD,
        movement_direction="wall_supported_ankle_dorsiflexion_static_stretch",
        start_phase=PhaseThresholdRule(
            metric_name="ankle_angle",
            min_value=85.0,
            max_value=110.0,
            description="Upright staggered stance facing a wall before leaning forward (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="ankle_angle",
            min_value=55.0,
            max_value=82.0,
            description="Forward wall lean held with back knee straight and heel grounded (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="ankle_angle",
            min_value=85.0,
            max_value=110.0,
            description="Gentle release back to upright stance after completing the hold (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="ankle",
                role="primary",
                start_angle_min=85.0,
                start_angle_max=110.0,
                peak_angle_min=55.0,
                peak_angle_max=82.0,
                min_valid_rom=10.0,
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
        repetition_hysteresis_degrees=4.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=5.0,
            max_rep_duration_sec=90.0,
            min_hold_duration_sec=15.0,
            max_knee_bend_deviation_degrees=18.0,
            min_confidence=0.6,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "back_knee_bending_during_stretch",
            "back_heel_lifting_off_floor",
            "insufficient_stretch_hold_duration",
        ],
        confidence_requirements=0.6,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Static stretch measured by hold duration, NOT conventional repetition count.",
            "Requires side view with full visibility of the back heel and ankle.",
            "Does not assess Achilles tendon loading or sharp calf pain.",
        ],
        instructional_images=build_instructional_image_refs(
            "standing_calf_stretch",
            [
                ("setup", "Face a wall with hands resting at shoulder height and camera to the side."),
                ("start", "Step one leg back with the back knee straight and heel flat."),
                ("mid", "Bend the front knee gently to lean forward toward the wall."),
                ("peak", "Hold the steady calf stretch while keeping the back heel down."),
                ("return", "Step back smoothly to an upright standing posture."),
            ],
        ),
        config_version="1.0.0",
    )
