"""Exercise configuration and exercise analysis result schemas."""

from __future__ import annotations

from enum import Enum
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from raha_ai_engine.schemas.common import BaseContract, RehabilitationSpecialty, WarningItem
from raha_ai_engine.schemas.movement import (
    CameraView,
    MovementQualityAssessment,
    ROMSummary,
    RepetitionSummary,
)


class MovementMode(str, Enum):
    REPETITION_ANGLE_INCREASE = "repetition_angle_increase"
    REPETITION_ANGLE_DECREASE = "repetition_angle_decrease"
    ALTERNATING_BILATERAL = "alternating_bilateral"
    VERTICAL_ELEVATION = "vertical_elevation"
    STATIC_STRETCH_HOLD = "static_stretch_hold"


class PhaseThresholdRule(BaseModel):
    """Angle or displacement threshold defining a movement phase."""

    metric_name: str = Field(..., description="Primary joint angle or displacement metric.")
    min_value: float
    max_value: float
    description: str

    @model_validator(mode="after")
    def _validate_bounds(self) -> PhaseThresholdRule:
        if self.min_value > self.max_value:
            raise ValueError(
                f"PhaseThresholdRule min_value ({self.min_value}) cannot exceed "
                f"max_value ({self.max_value})."
            )
        return self


class JointAngleRule(BaseModel):
    """Exercise-specific rule for a tracked joint."""

    joint_name: str
    role: Literal["primary", "secondary", "compensation_check"] = "primary"
    start_angle_min: float
    start_angle_max: float
    peak_angle_min: float
    peak_angle_max: float
    min_valid_rom: float = Field(default=15.0, ge=0.0)
    calculation_method: str = "2d_three_point_vector_angle"

    @model_validator(mode="after")
    def _validate_angle_ranges(self) -> JointAngleRule:
        if self.start_angle_min > self.start_angle_max:
            raise ValueError("start_angle_min cannot exceed start_angle_max.")
        if self.peak_angle_min > self.peak_angle_max:
            raise ValueError("peak_angle_min cannot exceed peak_angle_max.")
        return self


class QualityRuleSet(BaseModel):
    """Thresholds for observable movement quality evaluation."""

    min_rep_duration_sec: float = Field(default=1.0, gt=0.0)
    max_rep_duration_sec: float = Field(default=12.0, gt=0.0)
    min_hold_duration_sec: float = Field(default=0.0, ge=0.0)
    max_trunk_lean_degrees: float | None = None
    max_bilateral_asymmetry_degrees: float | None = None
    max_knee_bend_deviation_degrees: float | None = None
    min_confidence: float = Field(default=0.6, ge=0.0, le=1.0)
    min_valid_frame_ratio: float = Field(default=0.6, ge=0.0, le=1.0)

    @model_validator(mode="after")
    def _validate_durations(self) -> QualityRuleSet:
        if self.min_rep_duration_sec >= self.max_rep_duration_sec:
            raise ValueError("min_rep_duration_sec must be strictly less than max_rep_duration_sec.")
        return self


class InstructionalImageReference(BaseModel):
    """Reference to an ordered sequential instructional image (5-6 per exercise)."""

    order: int = Field(..., ge=1, le=10)
    stage: Literal["setup", "start", "mid", "peak", "return", "complete"]
    filename: str
    caption: str
    relative_path: str
    exists_on_disk: bool = False


class ExerciseConfig(BaseModel):
    """Complete dedicated configuration for a rehabilitation exercise."""

    exercise_id: str
    exercise_name: str
    exercise_category: RehabilitationSpecialty
    target_body_region: str
    relevant_joints: list[str]
    required_landmarks: list[str]
    optional_landmarks: list[str] = Field(default_factory=list)
    required_camera_views: list[CameraView]
    camera_positioning_instructions: str
    movement_mode: MovementMode
    movement_direction: str
    start_phase: PhaseThresholdRule
    peak_phase: PhaseThresholdRule
    return_phase: PhaseThresholdRule
    joint_angle_rules: list[JointAngleRule]
    repetition_hysteresis_degrees: float = Field(default=5.0, ge=0.0)
    quality_rules: QualityRuleSet
    observable_movement_errors: list[str]
    confidence_requirements: float = Field(default=0.6, ge=0.0, le=1.0)
    thresholds_are_provisional: bool = Field(
        default=True,
        description=(
            "True for built-in default thresholds, which are provisional 2D CV "
            "starting values and NOT clinically validated patient targets. "
            "Physiotherapists should customize per patient."
        ),
    )
    threshold_provenance_note: str = Field(
        default=(
            "Provisional configurable 2D computer-vision thresholds only; "
            "not clinically validated goniometric targets. Adjust per patient "
            "under physiotherapist supervision."
        )
    )
    safety_limitations: list[str]
    instructional_images: list[InstructionalImageReference] = Field(default_factory=list)
    config_version: str = "1.0.0"

    @model_validator(mode="after")
    def _validate_exercise_config(self) -> ExerciseConfig:
        if not self.exercise_id.strip():
            raise ValueError("exercise_id cannot be empty.")
        if not self.required_landmarks:
            raise ValueError("required_landmarks must contain at least one landmark.")
        if not self.required_camera_views:
            raise ValueError("required_camera_views must contain at least one CameraView.")
        if not self.joint_angle_rules:
            raise ValueError("joint_angle_rules must define at least one joint rule.")
        if not self.safety_limitations:
            raise ValueError("safety_limitations must document at least one limitation.")
        return self


class ExerciseAnalysisResult(BaseContract):
    """Structured output from running an exercise-specific analyzer."""

    exercise_id: str
    exercise_name: str
    config_version: str
    camera_view_detected: CameraView
    camera_view_supported: bool
    evaluation_available: bool
    unavailability_message: str | None = None
    total_frames_processed: int = 0
    valid_frames_count: int = 0
    duration_sec: float = 0.0
    rom_summaries: list[ROMSummary] = Field(default_factory=list)
    repetition_summary: RepetitionSummary = Field(default_factory=RepetitionSummary)
    movement_quality: MovementQualityAssessment = Field(
        default_factory=MovementQualityAssessment
    )
    warnings: list[WarningItem] = Field(default_factory=list)
