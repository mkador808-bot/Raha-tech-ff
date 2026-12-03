"""Unit tests for `ReportService` (all 7 report types + JSON/CSV/PDF export)."""

from __future__ import annotations

import csv
import json
from datetime import datetime, timezone
from pathlib import Path

from pypdf import PdfReader

from raha_ai_engine.reports import ReportService
from raha_ai_engine.schemas.common import DataProvenance, QualityGrade, ReviewStatus
from raha_ai_engine.schemas.medical_document import (
    ExtractedField,
    MedicalDocumentExtractionResult,
    MedicalDocumentType,
)
from raha_ai_engine.schemas.movement import CameraView
from raha_ai_engine.schemas.report import (
    ComparabilityCheck,
    ProgressAnalyticsResult,
    ReportType,
    TrendDirection,
)
from raha_ai_engine.schemas.session import PostSessionFollowUpReport, SessionRecord


def _sample_session() -> SessionRecord:
    return SessionRecord(
        session_id="sess-1",
        patient_id="SYN-PAT-01",
        exercise_id="seated_knee_extension",
        exercise_name="Seated Knee Extension",
        camera_view=CameraView.SIDE_RIGHT,
        session_timestamp=datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc),
        duration_sec=90.0,
        measured_and_estimated_cv={
            "provenance": DataProvenance.ESTIMATED_2D_CV.value,
            "quality_metrics": {"tracking_quality": {"score_0_to_100": 95.0}},
            "detected_issues": [],
        },
        patient_reported={
            "provenance": DataProvenance.PATIENT_REPORTED.value,
            "pain_report": {"pain_score": 3},
        },
        ai_generated_summary="Draft narrative: 8 of 10 reps completed.",
        total_repetitions=10,
        valid_repetitions=8,
        invalid_repetitions=2,
        average_rom=78.0,
        movement_consistency=QualityGrade.GOOD,
        tracking_quality=QualityGrade.GOOD,
        is_synthetic_data=True,
    )


def _sample_analytics() -> ProgressAnalyticsResult:
    return ProgressAnalyticsResult(
        patient_id="SYN-PAT-01",
        exercise_id="seated_knee_extension",
        total_sessions_analyzed=2,
        comparable_sessions_count=2,
        comparability=ComparabilityCheck(
            is_comparable=True,
            camera_views_seen=["side_right"],
            config_versions_seen=["1.0.0"],
        ),
        rom_trend=TrendDirection.IMPROVING,
        rom_change_degrees=12.0,
        repetition_trend=TrendDirection.IMPROVING,
        pain_trend=TrendDirection.IMPROVING,
        average_pain_score=3.0,
        average_valid_rep_rate=0.85,
        session_frequency_per_week=2.0,
        time_series=[
            {
                "session_id": "sess-1",
                "timestamp": "2026-12-01T10:00:00+00:00",
                "included_in_cv_comparison": True,
                "cv_estimated": {"average_rom_deg": 70.0, "valid_repetitions": 8},
                "patient_reported": {"pain_score": 4},
            }
        ],
        summary="Draft progress summary.",
        is_synthetic_data=True,
    )


def test_all_7_report_types_enforce_draft_status_and_provenance_separation() -> None:
    svc = ReportService()
    session = _sample_session()
    analytics = _sample_analytics()
    ocr_doc = MedicalDocumentExtractionResult(
        source_filename="mri_report.pdf",
        document_type=MedicalDocumentType.MRI_REPORT,
        ocr_engine_used="native_pdf",
        average_ocr_confidence=0.95,
        extracted_fields={
            "findings": ExtractedField(
                field_name="findings",
                value="Mild meniscal signal",
                confidence=0.95,
                status="extracted",
            )
        },
        missing_fields=["document_date"],
        ai_draft_summary="Draft OCR summary.",
    )
    follow_up = PostSessionFollowUpReport(
        session_id="sess-1",
        patient_id="SYN-PAT-01",
        exercise_id="seated_knee_extension",
        patient_reported_section={
            "provenance": DataProvenance.PATIENT_REPORTED.value,
            "pain_score": 3,
        },
        cv_measured_section={
            "provenance": DataProvenance.ESTIMATED_2D_CV.value,
            "average_rom_deg": 78.0,
        },
        pain_delta_vs_previous=-1.0,
        clinician_summary_draft="Draft follow-up.",
    )

    reports = [
        svc.build_session_report(session),
        svc.build_exercise_performance_report(session),
        svc.build_rom_progress_report(analytics),
        svc.build_pain_trend_report(analytics),
        svc.build_medical_document_report(ocr_doc, patient_id="SYN-PAT-01"),
        svc.build_post_session_follow_up_report(follow_up),
        svc.build_physiotherapist_patient_summary(
            "SYN-PAT-01",
            sessions=[session],
            analytics=analytics,
            follow_ups=[follow_up],
            medical_documents=[ocr_doc],
        ),
    ]

    assert {r.report_type for r in reports} == set(ReportType)
    for rep in reports:
        assert rep.review_status == ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW
        assert rep.report_id.startswith("rep-")
        assert rep.disclaimer


def test_export_json_csv_and_pdf_formats(tmp_path: Path) -> None:
    svc = ReportService()
    report = svc.build_session_report(_sample_session())

    json_path = svc.export_json(report, tmp_path / "session_report.json")
    csv_path = svc.export_csv(report, tmp_path / "session_report.csv")
    pdf_path = svc.export_pdf(report, tmp_path / "session_report.pdf")

    # 1. JSON export valid & preserves draft status
    parsed = json.loads(json_path.read_text(encoding="utf-8"))
    assert parsed["review_status"] == ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW.value
    assert parsed["measurements"]["provenance"] == DataProvenance.ESTIMATED_2D_CV.value
    assert parsed["patient_reported_information"]["provenance"] == DataProvenance.PATIENT_REPORTED.value

    # 2. CSV export valid & contains separated sections
    with csv_path.open("r", encoding="utf-8", newline="") as fh:
        rows = list(csv.reader(fh))
    assert rows[0] == ["section", "key", "value"]
    sections = {row[0] for row in rows[1:]}
    assert {"metadata", "governance", "measurements_estimated_cv_or_ocr", "patient_reported"}.issubset(sections)

    # 3. PDF export valid & contains draft status + separated headings
    reader = PdfReader(str(pdf_path))
    assert len(reader.pages) >= 1
    pdf_text = "\n".join(page.extract_text() or "" for page in reader.pages)
    assert "DRAFT_PENDING_CLINICIAN_REVIEW" in pdf_text
    assert "Estimated 2D CV" in pdf_text
    assert "Patient-Reported Information" in pdf_text


def test_missing_data_recorded_explicitly_without_inventing_values() -> None:
    svc = ReportService()
    empty_summary = svc.build_physiotherapist_patient_summary("SYN-PAT-EMPTY")

    assert empty_summary.review_status == ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW
    assert "no_rehabilitation_sessions_provided" in empty_summary.missing_information
    assert "progress_analytics_not_provided" in empty_summary.missing_information
    assert empty_summary.measurements == {}
    assert empty_summary.patient_reported_information == {}
