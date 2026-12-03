"""Structured Clinical Draft Report Generation and Export Engine.

Supports all 7 `ReportType` values and exports to JSON, CSV, and PDF (ReportLab).

Governance & Safety:
- Every generated report is strictly marked `ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW`.
- Clearly distinguishes `ESTIMATED_2D_CV` / `OCR_EXTRACTED` measurements,
  `PATIENT_REPORTED` information, and `AI_GENERATED_SUMMARY` drafts.
- Missing values are explicitly recorded in `missing_information` and never invented.
"""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any
from uuid import uuid4

from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import simpleSplit
from reportlab.pdfgen import canvas

from raha_ai_engine.schemas.common import (
    CLINICAL_DISCLAIMER,
    DataProvenance,
    ReviewStatus,
    WarningItem,
)
from raha_ai_engine.schemas.medical_document import MedicalDocumentExtractionResult
from raha_ai_engine.schemas.report import (
    ClinicalReport,
    ProgressAnalyticsResult,
    ReportType,
)
from raha_ai_engine.schemas.session import PostSessionFollowUpReport, SessionRecord


def _new_report_id(prefix: str) -> str:
    return f"{prefix}-{uuid4().hex[:10]}"


def _flatten_dict(data: dict[str, Any], parent_key: str = "") -> list[tuple[str, str]]:
    """Flatten nested dicts/lists into `(key, value)` pairs for CSV and PDF rendering."""
    rows: list[tuple[str, str]] = []
    for key, val in data.items():
        full_key = f"{parent_key}.{key}" if parent_key else str(key)
        if isinstance(val, dict):
            if val:
                rows.extend(_flatten_dict(val, full_key))
            else:
                rows.append((full_key, "{}"))
        elif isinstance(val, list):
            rows.append((full_key, json.dumps(val, ensure_ascii=False, default=str)))
        else:
            rows.append((full_key, "" if val is None else str(val)))
    return rows


class ReportService:
    """Builds and exports structured draft `ClinicalReport` documents."""

    # ------------------------------------------------------------------
    # Report Builders (all 7 ReportType values)
    # ------------------------------------------------------------------

    def build_session_report(self, session: SessionRecord) -> ClinicalReport:
        """1. Rehabilitation Session Report."""
        missing: list[str] = []
        if session.average_rom is None:
            missing.append("estimated_2d_rom_missing")
        if not session.patient_reported:
            missing.append("patient_reported_data_missing")

        return ClinicalReport(
            report_id=_new_report_id("rep-session"),
            report_type=ReportType.REHABILITATION_SESSION,
            patient_id=session.patient_id,
            session_ids=[session.session_id],
            data_sources=[
                DataProvenance.ESTIMATED_2D_CV.value,
                *(
                    [DataProvenance.PATIENT_REPORTED.value]
                    if session.patient_reported
                    else []
                ),
            ],
            measurements={
                "provenance": DataProvenance.ESTIMATED_2D_CV.value,
                "exercise_id": session.exercise_id,
                "exercise_name": session.exercise_name,
                "config_version": session.config_version,
                "camera_view": session.camera_view.value,
                "duration_sec": session.duration_sec,
                "total_repetitions": session.total_repetitions,
                "valid_repetitions": session.valid_repetitions,
                "invalid_repetitions": session.invalid_repetitions,
                "average_rom_deg": session.average_rom,
                "movement_consistency": session.movement_consistency.value,
                "tracking_quality": session.tracking_quality.value,
                "cv_details": session.measured_and_estimated_cv,
            },
            patient_reported_information=dict(session.patient_reported),
            warnings=list(session.warnings),
            missing_information=missing,
            ai_generated_interpretation=session.ai_generated_summary,
            review_status=ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW,
            is_synthetic_data=session.is_synthetic_data,
        )

    def build_exercise_performance_report(self, session: SessionRecord) -> ClinicalReport:
        """2. Exercise Performance Report (focused on 2D CV kinematics & quality)."""
        missing: list[str] = []
        cv = session.measured_and_estimated_cv or {}
        if session.average_rom is None:
            missing.append("estimated_2d_rom_missing")
        if not cv.get("quality_metrics"):
            missing.append("detailed_quality_metrics_missing")

        return ClinicalReport(
            report_id=_new_report_id("rep-perf"),
            report_type=ReportType.EXERCISE_PERFORMANCE,
            patient_id=session.patient_id,
            session_ids=[session.session_id],
            data_sources=[DataProvenance.ESTIMATED_2D_CV.value],
            measurements={
                "provenance": DataProvenance.ESTIMATED_2D_CV.value,
                "exercise_id": session.exercise_id,
                "exercise_name": session.exercise_name,
                "camera_view": session.camera_view.value,
                "total_repetitions": session.total_repetitions,
                "valid_repetitions": session.valid_repetitions,
                "invalid_repetitions": session.invalid_repetitions,
                "average_rom_deg": session.average_rom,
                "movement_consistency": session.movement_consistency.value,
                "tracking_quality": session.tracking_quality.value,
                "quality_metrics": cv.get("quality_metrics", {}),
                "detected_issues": cv.get("detected_issues", []),
            },
            patient_reported_information={},
            warnings=list(session.warnings),
            missing_information=missing,
            ai_generated_interpretation=session.ai_generated_summary,
            review_status=ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW,
            is_synthetic_data=session.is_synthetic_data,
        )

    def build_rom_progress_report(
        self, analytics: ProgressAnalyticsResult
    ) -> ClinicalReport:
        """3. ROM Progress Report."""
        session_ids = [pt["session_id"] for pt in analytics.time_series if "session_id" in pt]
        missing = list(analytics.missing_data_notes)
        if analytics.rom_change_degrees is None:
            missing.append("insufficient_or_incomparable_rom_sessions")

        return ClinicalReport(
            report_id=_new_report_id("rep-rom"),
            report_type=ReportType.ROM_PROGRESS,
            patient_id=analytics.patient_id,
            session_ids=session_ids,
            data_sources=[DataProvenance.ESTIMATED_2D_CV.value],
            measurements={
                "provenance": DataProvenance.ESTIMATED_2D_CV.value,
                "exercise_id": analytics.exercise_id,
                "total_sessions_analyzed": analytics.total_sessions_analyzed,
                "comparable_sessions_count": analytics.comparable_sessions_count,
                "comparability": analytics.comparability.model_dump(mode="json"),
                "rom_trend": analytics.rom_trend.value,
                "rom_change_degrees": analytics.rom_change_degrees,
                "repetition_trend": analytics.repetition_trend.value,
                "average_valid_rep_rate": analytics.average_valid_rep_rate,
                "session_frequency_per_week": analytics.session_frequency_per_week,
                "cv_time_series": [
                    {
                        "session_id": pt["session_id"],
                        "timestamp": pt["timestamp"],
                        "included_in_cv_comparison": pt["included_in_cv_comparison"],
                        **pt["cv_estimated"],
                    }
                    for pt in analytics.time_series
                ],
            },
            patient_reported_information={},
            warnings=list(analytics.warnings),
            missing_information=missing,
            ai_generated_interpretation=analytics.summary,
            review_status=ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW,
            is_synthetic_data=analytics.is_synthetic_data,
        )

    def build_pain_trend_report(
        self, analytics: ProgressAnalyticsResult
    ) -> ClinicalReport:
        """4. Pain Trend Report (strictly patient-reported data)."""
        session_ids = [pt["session_id"] for pt in analytics.time_series if "session_id" in pt]
        missing = [n for n in analytics.missing_data_notes if "pain" in n.lower()]
        if analytics.average_pain_score is None:
            missing.append("no_patient_reported_pain_scores_available")

        return ClinicalReport(
            report_id=_new_report_id("rep-pain"),
            report_type=ReportType.PAIN_TREND,
            patient_id=analytics.patient_id,
            session_ids=session_ids,
            data_sources=[DataProvenance.PATIENT_REPORTED.value],
            measurements={},
            patient_reported_information={
                "provenance": DataProvenance.PATIENT_REPORTED.value,
                "exercise_id": analytics.exercise_id,
                "pain_trend": analytics.pain_trend.value,
                "average_pain_score": analytics.average_pain_score,
                "pain_time_series": [
                    {
                        "session_id": pt["session_id"],
                        "timestamp": pt["timestamp"],
                        **pt["patient_reported"],
                    }
                    for pt in analytics.time_series
                ],
            },
            warnings=[
                w
                for w in analytics.warnings
                if w.source == DataProvenance.PATIENT_REPORTED
            ],
            missing_information=missing,
            ai_generated_interpretation=analytics.summary,
            review_status=ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW,
            is_synthetic_data=analytics.is_synthetic_data,
        )

    def build_medical_document_report(
        self,
        extraction: MedicalDocumentExtractionResult,
        *,
        patient_id: str | None = None,
    ) -> ClinicalReport:
        """5. Medical Document Extraction Report (unapproved OCR draft)."""
        return ClinicalReport(
            report_id=_new_report_id("rep-ocr"),
            report_type=ReportType.MEDICAL_DOCUMENT_EXTRACTION,
            patient_id=patient_id,
            session_ids=[],
            data_sources=[DataProvenance.OCR_EXTRACTED.value],
            measurements={
                "provenance": DataProvenance.OCR_EXTRACTED.value,
                "source_filename": extraction.source_filename,
                "document_type": extraction.document_type.value,
                "document_type_confidence": extraction.document_type_confidence,
                "ocr_engine_used": extraction.ocr_engine_used,
                "average_ocr_confidence": extraction.average_ocr_confidence,
                "clinician_approved": False,
                "radiology_safety_notice": extraction.radiology_safety_notice,
                "extracted_fields": {
                    k: v.model_dump(mode="json")
                    for k, v in extraction.extracted_fields.items()
                },
                "uncertain_fields": list(extraction.uncertain_fields),
            },
            patient_reported_information={},
            warnings=list(extraction.warnings),
            missing_information=list(extraction.missing_fields),
            ai_generated_interpretation=extraction.ai_draft_summary,
            review_status=ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW,
            is_synthetic_data=extraction.is_synthetic_data,
        )

    def build_post_session_follow_up_report(
        self, follow_up: PostSessionFollowUpReport
    ) -> ClinicalReport:
        """6. Post-Session Follow-Up Report."""
        sources = [DataProvenance.PATIENT_REPORTED.value]
        measurements: dict[str, Any] = {}
        if follow_up.cv_measured_section is not None:
            sources.append(DataProvenance.ESTIMATED_2D_CV.value)
            measurements = dict(follow_up.cv_measured_section)

        return ClinicalReport(
            report_id=_new_report_id("rep-followup"),
            report_type=ReportType.POST_SESSION_FOLLOW_UP,
            patient_id=follow_up.patient_id,
            session_ids=[follow_up.session_id],
            data_sources=sources,
            measurements=measurements,
            patient_reported_information={
                **follow_up.patient_reported_section,
                "pain_delta_vs_previous": follow_up.pain_delta_vs_previous,
                "difficulty_delta_vs_previous": follow_up.difficulty_delta_vs_previous,
            },
            warnings=list(follow_up.warnings),
            missing_information=list(follow_up.missing_fields),
            ai_generated_interpretation=follow_up.clinician_summary_draft,
            review_status=ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW,
            is_synthetic_data=follow_up.is_synthetic_data,
        )

    def build_physiotherapist_patient_summary(
        self,
        patient_id: str,
        *,
        sessions: list[SessionRecord] | None = None,
        analytics: ProgressAnalyticsResult | None = None,
        follow_ups: list[PostSessionFollowUpReport] | None = None,
        medical_documents: list[MedicalDocumentExtractionResult] | None = None,
    ) -> ClinicalReport:
        """7. Physiotherapist Patient Summary combining available sources cleanly."""
        sessions = sessions or []
        follow_ups = follow_ups or []
        medical_documents = medical_documents or []

        sources: list[str] = []
        measurements: dict[str, Any] = {}
        patient_reported: dict[str, Any] = {}
        warnings: list[WarningItem] = []
        missing: list[str] = []

        if sessions:
            sources.append(DataProvenance.ESTIMATED_2D_CV.value)
            measurements["sessions_count"] = len(sessions)
            measurements["exercises_recorded"] = sorted({s.exercise_id for s in sessions})
            for s in sessions:
                warnings.extend(s.warnings)
        else:
            missing.append("no_rehabilitation_sessions_provided")

        if analytics is not None:
            if DataProvenance.ESTIMATED_2D_CV.value not in sources:
                sources.append(DataProvenance.ESTIMATED_2D_CV.value)
            measurements["progress_analytics"] = {
                "provenance": DataProvenance.ESTIMATED_2D_CV.value,
                "comparable_sessions_count": analytics.comparable_sessions_count,
                "rom_trend": analytics.rom_trend.value,
                "rom_change_degrees": analytics.rom_change_degrees,
                "repetition_trend": analytics.repetition_trend.value,
                "session_frequency_per_week": analytics.session_frequency_per_week,
            }
            patient_reported["pain_summary"] = {
                "provenance": DataProvenance.PATIENT_REPORTED.value,
                "pain_trend": analytics.pain_trend.value,
                "average_pain_score": analytics.average_pain_score,
            }
            if DataProvenance.PATIENT_REPORTED.value not in sources:
                sources.append(DataProvenance.PATIENT_REPORTED.value)
            warnings.extend(analytics.warnings)
            missing.extend(analytics.missing_data_notes)
        else:
            missing.append("progress_analytics_not_provided")

        if follow_ups:
            if DataProvenance.PATIENT_REPORTED.value not in sources:
                sources.append(DataProvenance.PATIENT_REPORTED.value)
            patient_reported["recent_follow_ups"] = [
                {
                    "session_id": f.session_id,
                    "exercise_id": f.exercise_id,
                    "pain_delta_vs_previous": f.pain_delta_vs_previous,
                    "difficulty_delta_vs_previous": f.difficulty_delta_vs_previous,
                    **f.patient_reported_section,
                }
                for f in follow_ups
            ]
            for f in follow_ups:
                warnings.extend(f.warnings)

        if medical_documents:
            sources.append(DataProvenance.OCR_EXTRACTED.value)
            measurements["ocr_document_drafts"] = [
                {
                    "source_filename": d.source_filename,
                    "document_type": d.document_type.value,
                    "average_ocr_confidence": d.average_ocr_confidence,
                    "clinician_approved": False,
                }
                for d in medical_documents
            ]
            for d in medical_documents:
                warnings.extend(d.warnings)

        session_ids = sorted({s.session_id for s in sessions} | {f.session_id for f in follow_ups})
        interpretation = (
            analytics.summary
            if analytics is not None
            else f"Compiled draft summary for patient '{patient_id}' across {len(sessions)} session(s)."
        )

        return ClinicalReport(
            report_id=_new_report_id("rep-pt-summary"),
            report_type=ReportType.PHYSIOTHERAPIST_PATIENT_SUMMARY,
            patient_id=patient_id,
            session_ids=session_ids,
            data_sources=sources,
            measurements=measurements,
            patient_reported_information=patient_reported,
            warnings=warnings,
            missing_information=missing,
            ai_generated_interpretation=interpretation,
            review_status=ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW,
        )

    # ------------------------------------------------------------------
    # Exporters (JSON, CSV, PDF via ReportLab)
    # ------------------------------------------------------------------

    def export_json(self, report: ClinicalReport, output_path: str | Path) -> Path:
        """Export a `ClinicalReport` to formatted UTF-8 JSON."""
        path = Path(output_path)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(report.model_dump_json(indent=2), encoding="utf-8")
        return path

    def export_csv(self, report: ClinicalReport, output_path: str | Path) -> Path:
        """Export a `ClinicalReport` to sectioned UTF-8 CSV (`section,key,value`)."""
        path = Path(output_path)
        path.parent.mkdir(parents=True, exist_ok=True)

        rows: list[tuple[str, str, str]] = [
            ("metadata", "report_id", report.report_id),
            ("metadata", "report_type", report.report_type.value),
            ("metadata", "patient_id", report.patient_id or ""),
            ("metadata", "generated_at", report.generated_at.isoformat()),
            ("metadata", "session_ids", ", ".join(report.session_ids)),
            ("metadata", "data_sources", ", ".join(report.data_sources)),
            ("governance", "review_status", report.review_status.value),
            ("governance", "disclaimer", report.disclaimer),
        ]

        for k, v in _flatten_dict(report.measurements):
            rows.append(("measurements_estimated_cv_or_ocr", k, v))

        for k, v in _flatten_dict(report.patient_reported_information):
            rows.append(("patient_reported", k, v))

        for idx, warn in enumerate(report.warnings, start=1):
            rows.append(
                (
                    "warnings",
                    f"warning_{idx}_{warn.code}",
                    f"[{warn.severity.value}|{warn.source.value}] {warn.message}",
                )
            )

        for idx, miss in enumerate(report.missing_information, start=1):
            rows.append(("missing_information", f"missing_{idx}", miss))

        rows.append(
            (
                "ai_generated_interpretation",
                "draft_summary",
                report.ai_generated_interpretation,
            )
        )

        with path.open("w", encoding="utf-8", newline="") as fh:
            writer = csv.writer(fh)
            writer.writerow(["section", "key", "value"])
            writer.writerows(rows)
        return path

    def export_pdf(self, report: ClinicalReport, output_path: str | Path) -> Path:
        """Export a `ClinicalReport` to a formatted PDF draft using ReportLab."""
        path = Path(output_path)
        path.parent.mkdir(parents=True, exist_ok=True)

        page_w, page_h = letter
        margin = 50.0
        usable_w = page_w - 2 * margin
        c = canvas.Canvas(str(path), pagesize=letter)
        y = page_h - margin

        def _ensure_space(needed: float = 20.0) -> None:
            nonlocal y
            if y - needed < margin:
                c.showPage()
                y = page_h - margin

        def _write_heading(title: str) -> None:
            nonlocal y
            _ensure_space(28.0)
            y -= 8.0
            c.setFont("Helvetica-Bold", 11)
            c.drawString(margin, y, title)
            y -= 14.0

        def _write_wrapped(text: str, *, font: str = "Helvetica", size: int = 9) -> None:
            nonlocal y
            c.setFont(font, size)
            for line in simpleSplit(text, font, size, usable_w):
                _ensure_space(14.0)
                c.drawString(margin, y, line)
                y -= 12.0

        # Title & Mandatory Draft Banner
        c.setFont("Helvetica-Bold", 14)
        c.drawString(margin, y, "Raha Tech — Clinical Draft Report")
        y -= 18.0
        _write_wrapped(
            f"REVIEW STATUS: {report.review_status.value.upper()}",
            font="Helvetica-Bold",
            size=10,
        )
        _write_wrapped(
            f"Report ID: {report.report_id} | Type: {report.report_type.value} | "
            f"Patient ID: {report.patient_id or 'N/A'}"
        )
        _write_wrapped(
            f"Generated At: {report.generated_at.isoformat()} | "
            f"Data Sources: {', '.join(report.data_sources) or 'none'}"
        )

        # Section 1: CV / OCR Measurements
        _write_heading("1. Estimated 2D CV / Extracted Measurements")
        if report.measurements:
            for k, v in _flatten_dict(report.measurements):
                _write_wrapped(f"- {k}: {v}")
        else:
            _write_wrapped("- None recorded.")

        # Section 2: Patient-Reported Information
        _write_heading("2. Patient-Reported Information")
        if report.patient_reported_information:
            for k, v in _flatten_dict(report.patient_reported_information):
                _write_wrapped(f"- {k}: {v}")
        else:
            _write_wrapped("- None recorded.")

        # Section 3: Warnings & Missing Information
        _write_heading("3. Warnings & Missing Information")
        if report.warnings:
            for w in report.warnings:
                _write_wrapped(f"- [{w.severity.value.upper()} | {w.code}] {w.message}")
        else:
            _write_wrapped("- No warnings.")
        if report.missing_information:
            _write_wrapped(f"Missing fields/data: {', '.join(report.missing_information)}")

        # Section 4: AI-Generated Interpretation
        _write_heading("4. AI-Generated Interpretation (Draft)")
        _write_wrapped(report.ai_generated_interpretation or "None provided.")

        # Governance Disclaimer
        _write_heading("Clinical Governance Disclaimer")
        _write_wrapped(report.disclaimer or CLINICAL_DISCLAIMER, size=8)

        c.save()
        return path
