"""Unit tests for session persistence (`LocalSessionRepository`) and adapter."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from raha_ai_engine.computer_vision import (
    ExerciseSessionSummary,
    MovementQualityReport,
    QualityMetricScore,
)
from raha_ai_engine.rehabilitation import (
    LocalSessionRepository,
    exercise_summary_to_session_record,
    validate_identifier,
)
from raha_ai_engine.schemas.common import DataProvenance, QualityGrade, ReviewStatus
from raha_ai_engine.schemas.movement import (
    CameraView,
    ROMSummary,
    RepetitionEvent,
    RepetitionSummary,
)
from raha_ai_engine.schemas.session import (
    PatientPainReport,
    PostSessionFollowUpInput,
)


def _sample_cv_summary(
    *,
    session_id: str = "sess-001",
    patient_id: str | None = "SYN-PAT-01",
    exercise_id: str = "seated_knee_extension",
    rom_deg: float = 78.5,
    generated_at: datetime | None = None,
) -> ExerciseSessionSummary:
    rom = ROMSummary(
        joint="knee",
        side="right",
        minimum_angle=90.0,
        maximum_angle=90.0 + rom_deg,
        estimated_rom=rom_deg,
        measurement_quality=QualityGrade.GOOD,
        confidence=0.92,
        valid_sample_count=30,
        total_sample_count=30,
    )
    reps = RepetitionSummary(
        total_attempts=2,
        valid_repetitions=2,
        invalid_repetitions=0,
        events=[
            RepetitionEvent(
                rep_index=1,
                side="right",
                start_time_sec=0.0,
                peak_time_sec=1.2,
                end_time_sec=2.4,
                duration_sec=2.4,
                start_angle=90.0,
                peak_angle=168.0,
                estimated_rom=78.0,
                is_valid=True,
                average_confidence=0.93,
            ),
            RepetitionEvent(
                rep_index=2,
                side="right",
                start_time_sec=3.0,
                peak_time_sec=4.2,
                end_time_sec=5.4,
                duration_sec=2.4,
                start_angle=90.0,
                peak_angle=169.0,
                estimated_rom=79.0,
                is_valid=True,
                average_confidence=0.91,
            ),
        ],
    )
    quality = MovementQualityReport(
        exercise_id=exercise_id,
        exercise_name="Seated Knee Extension",
        config_version="1.0.0",
        side="right",
        camera_view_used=CameraView.SIDE_RIGHT,
        camera_view_supported=True,
        evaluation_reliable=True,
        rom_summary=rom,
        repetition_summary=reps,
        overall_grade=QualityGrade.GOOD,
        metrics={
            "tracking_quality": QualityMetricScore(
                metric_name="tracking_quality",
                score_0_to_100=95.0,
                grade=QualityGrade.GOOD,
                is_available=True,
            ),
            "repetition_consistency": QualityMetricScore(
                metric_name="repetition_consistency",
                score_0_to_100=92.0,
                grade=QualityGrade.GOOD,
                is_available=True,
            ),
        },
    )
    kwargs = {}
    if generated_at is not None:
        kwargs["generated_at"] = generated_at
    return ExerciseSessionSummary(
        session_id=session_id,
        patient_id=patient_id,
        exercise_id=exercise_id,
        exercise_name="Seated Knee Extension",
        config_version="1.0.0",
        side="right",
        camera_view=CameraView.SIDE_RIGHT,
        camera_view_supported=True,
        evaluation_reliable=True,
        total_frames_received=30,
        frames_processed=30,
        valid_frames=30,
        duration_sec=6.0,
        rom_summary=rom,
        repetition_summary=reps,
        movement_quality=quality,
        is_synthetic_data=True,
        **kwargs,
    )


def test_adapter_maps_cv_summary_without_inventing_optional_patient_data() -> None:
    summary = _sample_cv_summary()
    record = exercise_summary_to_session_record(summary)

    assert record.session_id == "sess-001"
    assert record.patient_id == "SYN-PAT-01"
    assert record.total_repetitions == 2
    assert record.valid_repetitions == 2
    assert record.invalid_repetitions == 0
    assert record.average_rom == pytest.approx(78.5)
    assert record.movement_consistency == QualityGrade.GOOD
    assert record.tracking_quality == QualityGrade.GOOD
    assert record.review_status == ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW

    # Strict separation: CV data present, optional patient data & AI summary empty (not invented)
    assert record.measured_and_estimated_cv["provenance"] == DataProvenance.ESTIMATED_2D_CV.value
    assert record.patient_reported == {}
    assert record.ai_generated_summary == ""


def test_adapter_preserves_separation_with_pain_report_and_follow_up() -> None:
    summary = _sample_cv_summary()
    pain = PatientPainReport(pain_score=4, pain_location="anterior_knee")
    follow_up = PostSessionFollowUpInput(
        session_id="sess-001",
        patient_id="SYN-PAT-01",
        exercise_id="seated_knee_extension",
        pain_score=4,
        exercise_difficulty=5,
        completion_status="completed",
    )

    record = exercise_summary_to_session_record(
        summary,
        clinician_id="PT-101",
        pain_report=pain,
        follow_up=follow_up,
    )

    assert record.clinician_id == "PT-101"
    assert record.patient_reported["provenance"] == DataProvenance.PATIENT_REPORTED.value
    assert record.patient_reported["pain_report"]["pain_score"] == 4
    assert "fatigue_score" not in record.patient_reported["pain_report"]
    assert record.patient_reported["follow_up"]["exercise_difficulty"] == 5
    assert "pain_report" not in record.measured_and_estimated_cv
    assert "follow_up" not in record.measured_and_estimated_cv


def test_adapter_rejects_missing_or_mismatched_identifiers() -> None:
    no_patient_summary = _sample_cv_summary(patient_id=None)
    with pytest.raises(ValueError, match="patient_id"):
        exercise_summary_to_session_record(no_patient_summary)

    summary = _sample_cv_summary(session_id="sess-001", patient_id="SYN-PAT-01")
    wrong_follow_up = PostSessionFollowUpInput(
        session_id="sess-999",
        patient_id="SYN-PAT-01",
        exercise_id="seated_knee_extension",
    )
    with pytest.raises(ValueError, match="follow_up.session_id"):
        exercise_summary_to_session_record(summary, follow_up=wrong_follow_up)


def test_repository_crud_and_patient_isolation(tmp_path: Path) -> None:
    repo = LocalSessionRepository(base_dir=tmp_path)
    t1 = datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc)
    t2 = t1 + timedelta(days=1)

    rec1 = exercise_summary_to_session_record(
        _sample_cv_summary(session_id="s1", patient_id="PAT-A", exercise_id="seated_knee_extension", generated_at=t2)
    )
    rec2 = exercise_summary_to_session_record(
        _sample_cv_summary(session_id="s2", patient_id="PAT-A", exercise_id="biceps_curl", generated_at=t1)
    )
    rec_b = exercise_summary_to_session_record(
        _sample_cv_summary(session_id="s1", patient_id="PAT-B", exercise_id="seated_knee_extension", generated_at=t1)
    )

    path_a1 = repo.save(rec1)
    repo.save(rec2)
    repo.save(rec_b)

    assert path_a1.parent.name == "PAT-A"
    assert repo.list_patient_ids() == ["PAT-A", "PAT-B"]

    loaded = repo.load("PAT-A", "s1")
    assert loaded.session_id == "s1"
    assert loaded.patient_id == "PAT-A"
    assert loaded.average_rom == pytest.approx(78.5)

    # Chronological ordering + exercise filtering + patient isolation
    all_a = repo.list_sessions("PAT-A")
    assert [r.session_id for r in all_a] == ["s2", "s1"]
    only_knee_a = repo.list_sessions("PAT-A", exercise_id="seated_knee_extension")
    assert [r.session_id for r in only_knee_a] == ["s1"]
    assert len(repo.list_sessions("PAT-B")) == 1

    # Overwrite protection when overwrite=False
    with pytest.raises(FileExistsError):
        repo.save(rec1, overwrite=False)

    # Delete
    assert repo.delete("PAT-A", "s1") is True
    assert repo.delete("PAT-A", "s1") is False
    with pytest.raises(FileNotFoundError):
        repo.load("PAT-A", "s1")


@pytest.mark.parametrize(
    "bad_id",
    ["", "../escape", "pat/1", r"pat\1", "bad id", ".hidden", "a" * 65],
)
def test_repository_rejects_invalid_and_traversal_ids(tmp_path: Path, bad_id: str) -> None:
    repo = LocalSessionRepository(base_dir=tmp_path)
    with pytest.raises(ValueError):
        validate_identifier(bad_id)
    with pytest.raises(ValueError):
        repo.load(bad_id, "s1")
    with pytest.raises(ValueError):
        repo.load("PAT-A", bad_id)
