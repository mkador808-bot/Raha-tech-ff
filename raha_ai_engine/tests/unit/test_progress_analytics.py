"""Unit tests for the Progress Analytics Engine (`ProgressAnalyzer`)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from raha_ai_engine.analytics import ProgressAnalyzer
from raha_ai_engine.rehabilitation import LocalSessionRepository
from raha_ai_engine.schemas.common import DataProvenance, QualityGrade
from raha_ai_engine.schemas.movement import CameraView
from raha_ai_engine.schemas.report import TrendDirection
from raha_ai_engine.schemas.session import SessionRecord


def _make_record(
    *,
    session_id: str,
    patient_id: str = "SYN-PAT-01",
    exercise_id: str = "seated_knee_extension",
    day_offset: int = 0,
    average_rom: float | None = 70.0,
    valid_reps: int = 8,
    total_reps: int = 10,
    camera_view: CameraView = CameraView.SIDE_RIGHT,
    config_version: str = "1.0.0",
    tracking_quality: QualityGrade = QualityGrade.GOOD,
    evaluation_reliable: bool = True,
    calc_method: str = "2d_three_point_pixel_scaled_angle",
    pain_score: int | None = None,
) -> SessionRecord:
    base_time = datetime(2026, 12, 1, 9, 0, tzinfo=timezone.utc)
    patient_reported = {}
    if pain_score is not None:
        patient_reported = {
            "provenance": DataProvenance.PATIENT_REPORTED.value,
            "pain_report": {"pain_score": pain_score},
        }
    return SessionRecord(
        session_id=session_id,
        patient_id=patient_id,
        exercise_id=exercise_id,
        exercise_name="Seated Knee Extension",
        config_version=config_version,
        camera_view=camera_view,
        session_timestamp=base_time + timedelta(days=day_offset),
        duration_sec=120.0,
        measured_and_estimated_cv={
            "provenance": DataProvenance.ESTIMATED_2D_CV.value,
            "camera_view_supported": True,
            "evaluation_reliable": evaluation_reliable,
            "rom_summary": {"calculation_method": calc_method},
        },
        patient_reported=patient_reported,
        total_repetitions=total_reps,
        valid_repetitions=valid_reps,
        invalid_repetitions=max(0, total_reps - valid_reps),
        average_rom=average_rom,
        tracking_quality=tracking_quality,
        is_synthetic_data=True,
    )


def test_improving_rom_reps_and_pain_trends_via_repository(tmp_path: Path) -> None:
    repo = LocalSessionRepository(base_dir=tmp_path)
    repo.save(_make_record(session_id="s1", day_offset=0, average_rom=65.0, valid_reps=6, total_reps=10, pain_score=6))
    repo.save(_make_record(session_id="s2", day_offset=3, average_rom=74.0, valid_reps=8, total_reps=10, pain_score=4))
    repo.save(_make_record(session_id="s3", day_offset=7, average_rom=82.0, valid_reps=9, total_reps=10, pain_score=2))

    result = ProgressAnalyzer().analyze_patient(
        repo, "SYN-PAT-01", exercise_id="seated_knee_extension"
    )

    assert result.total_sessions_analyzed == 3
    assert result.comparable_sessions_count == 3
    assert result.comparability.is_comparable is True
    assert result.rom_trend == TrendDirection.IMPROVING
    assert result.rom_change_degrees == pytest.approx(17.0)
    assert result.repetition_trend == TrendDirection.IMPROVING
    assert result.pain_trend == TrendDirection.IMPROVING
    assert result.average_pain_score == pytest.approx(4.0)
    assert result.average_valid_rep_rate == pytest.approx((0.6 + 0.8 + 0.9) / 3.0, abs=0.001)
    assert result.session_frequency_per_week == pytest.approx(3.0)
    # Time series strictly separates CV estimates from patient-reported data
    assert result.time_series[0]["cv_estimated"]["provenance"] == DataProvenance.ESTIMATED_2D_CV.value
    assert result.time_series[0]["patient_reported"]["provenance"] == DataProvenance.PATIENT_REPORTED.value


def test_incomparable_camera_views_or_config_versions_block_cv_trends() -> None:
    sessions = [
        _make_record(session_id="s1", day_offset=0, average_rom=60.0, camera_view=CameraView.SIDE_RIGHT, pain_score=3),
        _make_record(session_id="s2", day_offset=2, average_rom=85.0, camera_view=CameraView.FRONT, pain_score=5),
    ]
    result = ProgressAnalyzer().analyze_sessions("SYN-PAT-01", sessions)

    assert result.comparability.is_comparable is False
    assert result.comparable_sessions_count == 0
    assert result.rom_trend == TrendDirection.INCOMPARABLE
    assert result.repetition_trend == TrendDirection.INCOMPARABLE
    assert result.rom_change_degrees is None
    assert any("camera view" in r.lower() for r in result.comparability.reasons)
    # Patient-reported pain trend is independent of CV camera view and flags increase
    assert result.pain_trend == TrendDirection.DECLINING
    assert any(w.code == "PAIN_INCREASING_TREND" for w in result.warnings)


def test_unreliable_sessions_are_excluded_with_explanation() -> None:
    sessions = [
        _make_record(session_id="s1", day_offset=0, average_rom=70.0, valid_reps=8, total_reps=10),
        _make_record(
            session_id="s2_bad",
            day_offset=2,
            average_rom=140.0,
            tracking_quality=QualityGrade.UNRELIABLE,
            evaluation_reliable=False,
        ),
        _make_record(session_id="s3", day_offset=4, average_rom=72.0, valid_reps=8, total_reps=10),
    ]
    result = ProgressAnalyzer().analyze_sessions("SYN-PAT-01", sessions)

    assert result.comparability.is_comparable is True
    assert result.comparability.excluded_session_ids == ["s2_bad"]
    assert result.comparable_sessions_count == 2
    assert result.rom_trend == TrendDirection.STABLE
    assert result.rom_change_degrees == pytest.approx(2.0)
    assert any(w.code == "UNRELIABLE_SESSIONS_EXCLUDED" for w in result.warnings)


def test_missing_data_and_insufficient_sessions_never_invent_values() -> None:
    # Single session with missing ROM and missing pain
    single = [_make_record(session_id="s1", average_rom=None, pain_score=None)]
    res_single = ProgressAnalyzer().analyze_sessions("SYN-PAT-01", single)
    assert res_single.rom_trend == TrendDirection.INSUFFICIENT_DATA
    assert res_single.repetition_trend == TrendDirection.INSUFFICIENT_DATA
    assert res_single.pain_trend == TrendDirection.INSUFFICIENT_DATA
    assert res_single.average_pain_score is None
    assert res_single.session_frequency_per_week is None
    assert len(res_single.missing_data_notes) == 2

    # Empty history
    res_empty = ProgressAnalyzer().analyze_sessions("SYN-PAT-01", [])
    assert res_empty.total_sessions_analyzed == 0
    assert res_empty.comparability.is_comparable is False
