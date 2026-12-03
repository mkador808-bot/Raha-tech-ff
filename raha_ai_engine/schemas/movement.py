"""Computer vision, pose landmark, joint angle, ROM, and repetition schemas."""

from __future__ import annotations

from enum import Enum
from typing import Literal

from pydantic import BaseModel, Field

from raha_ai_engine.schemas.common import BaseContract, DataProvenance, QualityGrade, WarningItem


class CameraView(str, Enum):
    FRONT = "front"
    SIDE_LEFT = "side_left"
    SIDE_RIGHT = "side_right"
    SIDE_EITHER = "side_either"
    OBLIQUE_45 = "oblique_45"
    BACK = "back"
    UNKNOWN = "unknown"


class VisibilityIssue(str, Enum):
    OUT_OF_FRAME = "out_of_frame"
    PARTIALLY_VISIBLE = "partially_visible"
    TOO_FAR = "too_far"
    TOO_CLOSE = "too_close"
    UNSUITABLE_ORIENTATION = "unsuitable_orientation"
    OCCLUDED = "occluded"
    LOW_CONFIDENCE = "low_confidence"
    INVALID_FRAME = "invalid_frame"


class LandmarkPoint(BaseModel):
    """Normalized 2D/pseudo-3D body or hand landmark."""

    name: str
    x: float = Field(..., description="Normalized horizontal image coordinate [0, 1].")
    y: float = Field(..., description="Normalized vertical image coordinate [0, 1].")
    z: float = Field(default=0.0, description="Relative depth estimate from MediaPipe.")
    visibility: float = Field(..., ge=0.0, le=1.0)
    presence: float = Field(default=1.0, ge=0.0, le=1.0)


class PoseFrameResult(BaseModel):
    """Pose detection result for a single video frame."""

    frame_index: int = Field(..., ge=0)
    timestamp_sec: float = Field(..., ge=0.0)
    detected: bool
    landmarks: dict[str, LandmarkPoint] = Field(default_factory=dict)
    hand_landmarks: dict[str, list[LandmarkPoint]] = Field(default_factory=dict)
    overall_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    estimated_camera_view: CameraView = Field(default=CameraView.UNKNOWN)
    visibility_issues: list[VisibilityIssue] = Field(default_factory=list)
    missing_landmarks: list[str] = Field(default_factory=list)
    is_valid_for_measurement: bool = Field(default=False)
    warnings: list[WarningItem] = Field(default_factory=list)


class JointAngleMeasurement(BaseModel):
    """Single joint angle measurement computed from 2D projected landmarks.

    NOTE: 2D projected angles are approximations and NOT equivalent to
    clinically validated 3D goniometry.
    """

    joint_name: str
    side: Literal["left", "right", "bilateral", "central"] = "right"
    angle_degrees: float | None = Field(default=None, ge=0.0, le=180.0)
    timestamp_sec: float = Field(..., ge=0.0)
    confidence: float = Field(..., ge=0.0, le=1.0)
    is_valid: bool
    relevant_landmarks: list[str]
    calculation_method: str = Field(
        default="2d_three_point_vector_angle",
        description="Explicitly documents 2D projected vs vertical-axis calculation.",
    )
    provenance: DataProvenance = Field(default=DataProvenance.ESTIMATED_2D_CV)
    invalid_reason: str | None = None


class ROMSummary(BaseModel):
    """Range of Motion summary across a set or session."""

    joint: str
    side: Literal["left", "right", "bilateral", "central"] = "right"
    minimum_angle: float | None = None
    maximum_angle: float | None = None
    estimated_rom: float | None = None
    target_rom: float | None = Field(
        default=None,
        description="Optional physiotherapist-supplied target ROM (never invented by AI).",
    )
    target_achieved: bool | None = None
    incomplete_movement_detected: bool = False
    measurement_quality: QualityGrade = QualityGrade.UNRELIABLE
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    valid_sample_count: int = Field(default=0, ge=0)
    total_sample_count: int = Field(default=0, ge=0)
    calculation_method: str = "2d_three_point_vector_angle"
    provenance: DataProvenance = Field(default=DataProvenance.ESTIMATED_2D_CV)


class MovementPhase(str, Enum):
    IDLE = "idle"
    START = "start"
    MOVING_TO_PEAK = "moving_to_peak"
    PEAK = "peak"
    RETURNING = "returning"
    COMPLETED = "completed"
    HOLDING_STRETCH = "holding_stretch"
    INTERRUPTED = "interrupted"


class RepetitionEvent(BaseModel):
    """Record of a single attempted repetition."""

    rep_index: int = Field(..., ge=1)
    side: Literal["left", "right", "bilateral"] = "bilateral"
    start_time_sec: float
    peak_time_sec: float | None = None
    end_time_sec: float
    duration_sec: float
    start_angle: float | None = None
    peak_angle: float | None = None
    estimated_rom: float | None = None
    is_valid: bool
    rejection_reason: str | None = None
    average_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    quality_errors: list[str] = Field(default_factory=list)


class RepetitionSummary(BaseModel):
    """Aggregated repetition statistics for an exercise run."""

    total_attempts: int = 0
    valid_repetitions: int = 0
    invalid_repetitions: int = 0
    interrupted_attempts: int = 0
    left_valid_repetitions: int | None = None
    right_valid_repetitions: int | None = None
    hold_duration_sec: float | None = Field(
        default=None,
        description="Populated for static stretches instead of rep counts.",
    )
    events: list[RepetitionEvent] = Field(default_factory=list)


class MovementQualityAssessment(BaseContract):
    """Observable movement quality assessment grounded in CV measurements."""

    movement_range_grade: QualityGrade = QualityGrade.UNRELIABLE
    movement_speed_grade: QualityGrade = QualityGrade.UNRELIABLE
    movement_consistency_grade: QualityGrade = QualityGrade.UNRELIABLE
    body_alignment_grade: QualityGrade = QualityGrade.UNRELIABLE
    tracking_quality_grade: QualityGrade = QualityGrade.UNRELIABLE
    average_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    observable_errors: list[str] = Field(default_factory=list)
    compensations_observed: list[str] = Field(default_factory=list)
    feedback_messages: list[str] = Field(default_factory=list)
    evaluation_reliable: bool = False
    warnings: list[WarningItem] = Field(default_factory=list)
