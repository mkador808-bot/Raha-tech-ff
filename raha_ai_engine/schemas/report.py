"""Progress analytics and structured clinical draft report schemas."""

from __future__ import annotations

from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, Field

from raha_ai_engine.schemas.common import (
    BaseContract,
    CLINICAL_DISCLAIMER,
    ReviewStatus,
    WarningItem,
)


class ReportType(str, Enum):
    REHABILITATION_SESSION = "rehabilitation_session_report"
    EXERCISE_PERFORMANCE = "exercise_performance_report"
    ROM_PROGRESS = "rom_progress_report"
    PAIN_TREND = "pain_trend_report"
    MEDICAL_DOCUMENT_EXTRACTION = "medical_document_extraction_report"
    POST_SESSION_FOLLOW_UP = "post_session_follow_up_report"
    PHYSIOTHERAPIST_PATIENT_SUMMARY = "physiotherapist_patient_summary"


class TrendDirection(str, Enum):
    IMPROVING = "improving"
    STABLE = "stable"
    DECLINING = "declining"
    INSUFFICIENT_DATA = "insufficient_data"
    INCOMPARABLE = "incomparable"


class ComparabilityCheck(BaseModel):
    """Records whether two or more sessions are valid to compare."""

    is_comparable: bool
    reasons: list[str] = Field(default_factory=list)
    camera_views_seen: list[str] = Field(default_factory=list)
    config_versions_seen: list[str] = Field(default_factory=list)
    excluded_session_ids: list[str] = Field(default_factory=list)


class ProgressAnalyticsResult(BaseContract):
    """Session-to-session rehabilitation progress analytics."""

    patient_id: str
    exercise_id: str | None = None
    total_sessions_analyzed: int = 0
    comparable_sessions_count: int = 0
    comparability: ComparabilityCheck
    rom_trend: TrendDirection = TrendDirection.INSUFFICIENT_DATA
    rom_change_degrees: float | None = None
    repetition_trend: TrendDirection = TrendDirection.INSUFFICIENT_DATA
    pain_trend: TrendDirection = TrendDirection.INSUFFICIENT_DATA
    average_pain_score: float | None = None
    average_valid_rep_rate: float | None = None
    session_frequency_per_week: float | None = None
    time_series: list[dict[str, Any]] = Field(default_factory=list)
    missing_data_notes: list[str] = Field(default_factory=list)
    warnings: list[WarningItem] = Field(default_factory=list)
    summary: str = ""
    disclaimer: str = CLINICAL_DISCLAIMER


class ClinicalReport(BaseContract):
    """Structured draft clinical report supporting JSON, CSV, and PDF export."""

    report_id: str
    report_type: ReportType
    patient_id: str | None = None
    session_ids: list[str] = Field(default_factory=list)
    data_sources: list[str] = Field(default_factory=list)
    measurements: dict[str, Any] = Field(default_factory=dict)
    patient_reported_information: dict[str, Any] = Field(default_factory=dict)
    warnings: list[WarningItem] = Field(default_factory=list)
    missing_information: list[str] = Field(default_factory=list)
    ai_generated_interpretation: str = ""
    review_status: ReviewStatus = ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW
    disclaimer: str = CLINICAL_DISCLAIMER
