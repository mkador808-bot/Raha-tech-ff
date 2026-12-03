"""Unit tests for `PostSessionEngine`."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from raha_ai_engine.follow_up import PostSessionEngine
from raha_ai_engine.rehabilitation import LocalSessionRepository
from raha_ai_engine.schemas.common import DataProvenance, QualityGrade, ReviewStatus
from raha_ai_engine.schemas.movement import CameraView
from raha_ai_engine.schemas.session import PostSessionFollowUpInput, SessionRecord


def _session(
    *,
    session_id: str,
    patient_id: str = "SYN-PAT-01",
    exercise_id: str = "seated_knee_extension",
    day_offset: int = 0,
    pain_score: int | None = None,
    difficulty: int | None = None,
    avg_rom: float = 75.0,
) -> SessionRecord:
    base = datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc)
    pr: dict = {}
    if pain_score is not None or difficulty is not None:
        pr["provenance"] = DataProvenance.PATIENT_REPORTED.value
        pr["follow_up"] = {
            k: v
            for k, v in (("pain_score", pain_score), ("exercise_difficulty", difficulty))
            if v is not None
        }
    return SessionRecord(
        session_id=session_id,
        patient_id=patient_id,
        exercise_id=exercise_id,
        exercise_name="Seated Knee Extension",
        camera_view=CameraView.SIDE_RIGHT,
        session_timestamp=base + timedelta(days=day_offset),
        measured_and_estimated_cv={
            "provenance": DataProvenance.ESTIMATED_2D_CV.value,
            "evaluation_reliable": True,
        },
        patient_reported=pr,
        total_repetitions=10,
        valid_repetitions=9,
        invalid_repetitions=1,
        average_rom=avg_rom,
        tracking_quality=QualityGrade.GOOD,
        is_synthetic_data=True,
    )


def test_follow_up_compares_with_previous_session_and_flags_warnings(tmp_path: Path) -> None:
    repo = LocalSessionRepository(base_dir=tmp_path)
    repo.save(_session(session_id="s1", day_offset=0, pain_score=3, difficulty=4))
    repo.save(_session(session_id="s2", day_offset=2, avg_rom=72.0))

    follow_up = PostSessionFollowUpInput(
        session_id="s2",
        patient_id="SYN-PAT-01",
        exercise_id="seated_knee_extension",
        pain_score=7,
        pain_location="anterior_knee",
        exercise_difficulty=8,
        fatigue=8,
        completion_status="stopped_early",
    )

    report = PostSessionEngine().process_from_repository(follow_up, repo)

    assert report.review_status == ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW
    assert report.pain_delta_vs_previous == pytest.approx(4.0)
    assert report.difficulty_delta_vs_previous == pytest.approx(4.0)
    assert report.patient_reported_section["provenance"] == DataProvenance.PATIENT_REPORTED.value
    assert report.cv_measured_section is not None
    assert report.cv_measured_section["provenance"] == DataProvenance.ESTIMATED_2D_CV.value
    assert "pain_score" not in report.cv_measured_section

    codes = {w.code for w in report.warnings}
    assert {
        "HIGH_REPORTED_PAIN",
        "PAIN_INCREASE_VS_PREVIOUS",
        "DIFFICULTY_SPIKE_VS_PREVIOUS",
        "HIGH_REPORTED_FATIGUE",
        "SESSION_STOPPED_EARLY",
    }.issubset(codes)


def test_follow_up_handles_missing_history_and_missing_fields_without_inventing() -> None:
    follow_up = PostSessionFollowUpInput(
        session_id="s1",
        patient_id="SYN-PAT-02",
        exercise_id="biceps_curl",
        completion_status="completed",
    )
    report = PostSessionEngine().generate_report(follow_up)

    assert report.pain_delta_vs_previous is None
    assert report.difficulty_delta_vs_previous is None
    assert report.cv_measured_section is None
    assert "pain_score" in report.missing_fields
    assert "exercise_difficulty" in report.missing_fields
    assert report.warnings == []


def test_follow_up_rejects_invalid_or_mismatched_identifiers() -> None:
    engine = PostSessionEngine()
    bad = PostSessionFollowUpInput(
        session_id="../bad",
        patient_id="SYN-PAT-01",
        exercise_id="seated_knee_extension",
    )
    with pytest.raises(ValueError, match="Invalid session_id"):
        engine.generate_report(bad)

    valid = PostSessionFollowUpInput(
        session_id="s2",
        patient_id="SYN-PAT-01",
        exercise_id="seated_knee_extension",
    )
    mismatched_session = _session(session_id="s999", patient_id="SYN-PAT-01")
    with pytest.raises(ValueError, match="current_session.session_id"):
        engine.generate_report(valid, current_session=mismatched_session)
