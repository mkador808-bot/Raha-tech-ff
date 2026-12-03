"""Rehabilitation session, Smart Pain Guard, and post-session follow-up schemas."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field

from raha_ai_engine.schemas.common import (
    BaseContract,
    CLINICAL_DISCLAIMER,
    DataProvenance,
    QualityGrade,
    ReviewStatus,
    SeverityLevel,
    WarningItem,
)
from raha_ai_engine.schemas.exercise import ExerciseAnalysisResult
from raha_ai_engine.schemas.movement import CameraView


class PatientPainReport(BaseModel):
    """Directly patient-reported pain & discomfort (never inferred by CV)."""

    pain_score: int = Field(..., ge=0, le=10, description="Numeric Rating Scale 0-10.")
    pain_location: str | None = None
    discomfort_description: str | None = None
    fatigue_score: int | None = Field(default=None, ge=0, le=10)
    difficulty_score: int | None = Field(default=None, ge=0, le=10)
    reported_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    provenance: DataProvenance = Field(default=DataProvenance.PATIENT_REPORTED)


class PainGuardThresholds(BaseModel):
    """Physiotherapist-configurable safety thresholds for Smart Pain Guard."""

    high_pain_stop_threshold: int = Field(default=7, ge=1, le=10)
    moderate_pain_warning_threshold: int = Field(default=5, ge=1, le=10)
    sudden_pain_increase_delta: int = Field(default=3, ge=1, le=10)
    min_tracking_confidence: float = Field(default=0.55, ge=0.0, le=1.0)
    pause_on_balance_instability: bool = True


class PainGuardEvaluation(BaseContract):
    """Output of Smart Pain Guard safety monitoring."""

    status: Literal["ok", "caution", "warning", "pause_required"]
    severity: SeverityLevel
    triggered_rules: list[str] = Field(default_factory=list)
    reason: str
    recommended_action: str
    suspend_cv_evaluation: bool = False
    notify_physiotherapist: bool = False
    patient_reported_pain: int | None = None
    disclaimer: str = CLINICAL_DISCLAIMER


class PostSessionFollowUpInput(BaseModel):
    """Patient post-session questionnaire supplied by the external application."""

    session_id: str
    patient_id: str
    exercise_id: str
    pain_score: int | None = Field(default=None, ge=0, le=10)
    pain_location: str | None = None
    exercise_difficulty: int | None = Field(default=None, ge=1, le=10)
    fatigue: int | None = Field(default=None, ge=0, le=10)
    discomfort: str | None = None
    patient_comments: str | None = None
    completion_status: Literal["completed", "partial", "stopped_early", "skipped"] = "completed"


class PostSessionFollowUpReport(BaseContract):
    """Structured post-session follow-up separating patient reports from CV data."""

    session_id: str
    patient_id: str
    exercise_id: str
    patient_reported_section: dict
    cv_measured_section: dict | None = None
    pain_delta_vs_previous: float | None = None
    difficulty_delta_vs_previous: float | None = None
    missing_fields: list[str] = Field(default_factory=list)
    warnings: list[WarningItem] = Field(default_factory=list)
    clinician_summary_draft: str
    review_status: ReviewStatus = ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW
    disclaimer: str = CLINICAL_DISCLAIMER


class SessionRecord(BaseContract):
    """Complete structured rehabilitation session summary."""

    session_id: str
    patient_id: str
    clinician_id: str | None = None
    exercise_id: str
    exercise_name: str
    config_version: str = "1.0.0"
    camera_view: CameraView = CameraView.UNKNOWN
    session_timestamp: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )
    duration_sec: float = 0.0

    # Strictly separated categories
    measured_and_estimated_cv: dict = Field(
        default_factory=dict,
        description="CV-derived reps, ROM, joint angles, tracking quality (2D estimates).",
    )
    patient_reported: dict = Field(
        default_factory=dict,
        description="Directly patient-reported pain, fatigue, difficulty, comments.",
    )
    ai_generated_summary: str = Field(default="")

    # Flat convenience metrics for backend indexing
    total_repetitions: int = 0
    valid_repetitions: int = 0
    invalid_repetitions: int = 0
    average_rom: float | None = None
    movement_consistency: QualityGrade = QualityGrade.UNRELIABLE
    tracking_quality: QualityGrade = QualityGrade.UNRELIABLE
    pain_guard_evaluation: PainGuardEvaluation | None = None
    exercise_analysis: ExerciseAnalysisResult | None = None
    warnings: list[WarningItem] = Field(default_factory=list)
    review_status: ReviewStatus = ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW
    disclaimer: str = CLINICAL_DISCLAIMER
