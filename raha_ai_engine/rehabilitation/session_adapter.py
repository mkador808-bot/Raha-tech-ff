"""Adapter converting `ExerciseSessionSummary` (CV engine) into `SessionRecord`.

Strictly separates:
1. `measured_and_estimated_cv`: 2D CV measurements/estimates (`ESTIMATED_2D_CV`).
2. `patient_reported`: Directly patient-reported pain/follow-up data (never invented).
3. `ai_generated_summary`: Explicitly supplied AI narrative drafts (empty if omitted).
"""

from __future__ import annotations

from raha_ai_engine.computer_vision.session_engine import ExerciseSessionSummary
from raha_ai_engine.rehabilitation.session_repository import validate_identifier
from raha_ai_engine.schemas.common import DataProvenance, QualityGrade, ReviewStatus
from raha_ai_engine.schemas.session import (
    PatientPainReport,
    PostSessionFollowUpInput,
    SessionRecord,
)


def exercise_summary_to_session_record(
    summary: ExerciseSessionSummary,
    *,
    patient_id: str | None = None,
    clinician_id: str | None = None,
    pain_report: PatientPainReport | None = None,
    follow_up: PostSessionFollowUpInput | None = None,
    ai_generated_summary: str = "",
) -> SessionRecord:
    """Convert an `ExerciseSessionSummary` plus optional patient reports into `SessionRecord`.

    Missing optional fields are left absent rather than invented.
    """
    resolved_patient_id = patient_id or summary.patient_id
    if not resolved_patient_id:
        raise ValueError(
            "patient_id must be provided either on ExerciseSessionSummary or as an argument."
        )
    validate_identifier(resolved_patient_id, field_name="patient_id")
    validate_identifier(summary.session_id, field_name="session_id")
    if clinician_id is not None:
        validate_identifier(clinician_id, field_name="clinician_id")

    if follow_up is not None:
        if follow_up.patient_id != resolved_patient_id:
            raise ValueError(
                f"follow_up.patient_id ('{follow_up.patient_id}') does not match "
                f"patient_id ('{resolved_patient_id}')."
            )
        if follow_up.session_id != summary.session_id:
            raise ValueError(
                f"follow_up.session_id ('{follow_up.session_id}') does not match "
                f"summary.session_id ('{summary.session_id}')."
            )

    # 1. Strictly CV-measured / 2D-estimated section
    measured_and_estimated_cv = {
        "provenance": DataProvenance.ESTIMATED_2D_CV.value,
        "side": summary.side,
        "camera_view": summary.camera_view.value,
        "camera_view_supported": summary.camera_view_supported,
        "evaluation_reliable": summary.evaluation_reliable,
        "thresholds_are_provisional": summary.thresholds_are_provisional,
        "total_frames_received": summary.total_frames_received,
        "frames_processed": summary.frames_processed,
        "frames_skipped_by_fps": summary.frames_skipped_by_fps,
        "valid_frames": summary.valid_frames,
        "rom_summary": summary.rom_summary.model_dump(mode="json"),
        "repetition_summary": summary.repetition_summary.model_dump(mode="json"),
        "movement_quality_grade": summary.movement_quality.overall_grade.value,
        "quality_metrics": {
            k: v.model_dump(mode="json")
            for k, v in summary.movement_quality.metrics.items()
        },
        "detected_issues": list(summary.movement_quality.detected_issues),
    }

    # 2. Strictly patient-reported section (never invent missing fields)
    patient_reported: dict = {}
    if pain_report is not None:
        patient_reported["provenance"] = DataProvenance.PATIENT_REPORTED.value
        patient_reported["pain_report"] = pain_report.model_dump(mode="json", exclude_none=True)
    if follow_up is not None:
        patient_reported["provenance"] = DataProvenance.PATIENT_REPORTED.value
        patient_reported["follow_up"] = follow_up.model_dump(mode="json", exclude_none=True)

    # 3. Convenience summary metrics derived from CV results
    valid_rep_roms = [
        e.estimated_rom
        for e in summary.repetition_summary.events
        if e.is_valid and e.estimated_rom is not None
    ]
    average_rom = (
        round(sum(valid_rep_roms) / len(valid_rep_roms), 2)
        if valid_rep_roms
        else summary.rom_summary.estimated_rom
    )

    consistency_metric = summary.movement_quality.metrics.get("repetition_consistency")
    tracking_metric = summary.movement_quality.metrics.get("tracking_quality")

    return SessionRecord(
        session_id=summary.session_id,
        patient_id=resolved_patient_id,
        clinician_id=clinician_id,
        exercise_id=summary.exercise_id,
        exercise_name=summary.exercise_name,
        config_version=summary.config_version,
        camera_view=summary.camera_view,
        session_timestamp=summary.generated_at,
        duration_sec=summary.duration_sec,
        measured_and_estimated_cv=measured_and_estimated_cv,
        patient_reported=patient_reported,
        ai_generated_summary=ai_generated_summary,
        total_repetitions=summary.repetition_summary.total_attempts,
        valid_repetitions=summary.repetition_summary.valid_repetitions,
        invalid_repetitions=summary.repetition_summary.invalid_repetitions,
        average_rom=average_rom,
        movement_consistency=(
            consistency_metric.grade if consistency_metric else QualityGrade.UNRELIABLE
        ),
        tracking_quality=(
            tracking_metric.grade if tracking_metric else QualityGrade.UNRELIABLE
        ),
        warnings=list(summary.warnings),
        is_synthetic_data=summary.is_synthetic_data,
        review_status=ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW,
    )
