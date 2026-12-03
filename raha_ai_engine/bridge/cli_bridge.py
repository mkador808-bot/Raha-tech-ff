"""Server-Side CLI JSON Bridge for Raha AI Engine.

Invoked strictly by Next.js server-side Route Handlers via stdin/stdout JSON.
Never exposed directly to browser clients.

Supported commands:
- `health`: engine status, exercise count, OCR worker availability.
- `list_exercises`: returns all 20 validated exercises from `ExerciseRegistry`.
- `pain_guard`: evaluates real-time or post-session pain/red-flags via `SmartPainGuard`.
- `rag_query`: answers grounded rehabilitation questions via `RehabKnowledgeRAG`.
- `analyze_document`: extracts text from a local medical file via `SubprocessOCRService`
  (when available) and produces a structured preliminary draft marked
  `draft_pending_clinician_review`.
- `verify_credential`: analyzes a doctor license/certificate via `SubprocessOCRService`
  and returns a preliminary assessment with `manual_review_required = true`.
- `evaluate_session`: computes ROM, reps, movement quality, Smart Pain Guard, and
  optional progress trend for a rehabilitation session.
- `generate_report`: builds a structured draft `ClinicalReport` via `ReportService`.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from raha_ai_engine.analytics.progress_analyzer import ProgressAnalyzer
from raha_ai_engine.exercises.exercise_registry import ExerciseRegistry
from raha_ai_engine.medical_ocr.ocr_service import SubprocessOCRService
from raha_ai_engine.rag.rehab_knowledge_rag import RehabKnowledgeRAG
from raha_ai_engine.reports.report_service import ReportService
from raha_ai_engine.safety.pain_guard import PainGuardInput, SmartPainGuard
from raha_ai_engine.schemas.common import CLINICAL_DISCLAIMER, DataProvenance, QualityGrade, ReviewStatus
from raha_ai_engine.schemas.session import SessionRecord


def _extract_ocr_if_file(file_path: str | None) -> tuple[str, float, str]:
    """Run SubprocessOCRService when a valid local file path is provided."""
    if not file_path:
        return "", 0.0, "no_file_provided"

    path = Path(file_path)
    if not path.exists() or not path.is_file():
        return "", 0.0, "file_not_found"

    ocr = SubprocessOCRService()
    if ocr.ocr_python_path is None:
        return "", 0.0, "ocr_worker_unavailable"

    try:
        resp = ocr.extract_text(path)
        if not resp.success:
            return "", 0.0, f"ocr_failed:{resp.error_message or 'unknown'}"
        avg_conf = (
            float(resp.average_confidence)
            if getattr(resp, "average_confidence", None) is not None
            else 0.75
        )
        return (resp.full_text or "").strip(), avg_conf, "ocr_extracted"
    except Exception as exc:  # pragma: no cover - defensive boundary
        return "", 0.0, f"ocr_exception:{exc}"


def handle_command(request: dict[str, Any]) -> dict[str, Any]:
    cmd = str(request.get("command", "")).strip()
    payload = request.get("payload") or {}

    if cmd == "health":
        registry = ExerciseRegistry(load_builtin=True)
        ocr = SubprocessOCRService()
        return {
            "ok": True,
            "data": {
                "engine": "raha_ai_engine",
                "exercise_count": len(registry.list_all()),
                "ocr_worker_available": ocr.ocr_python_path is not None,
                "clinical_disclaimer": CLINICAL_DISCLAIMER,
            },
        }

    if cmd == "list_exercises":
        registry = ExerciseRegistry(load_builtin=True)
        exercises = []
        for ex in registry.list_all():
            primary_rule = ex.joint_angle_rules[0]
            exercises.append(
                {
                    "exercise_id": ex.exercise_id,
                    "exercise_name": ex.exercise_name,
                    "category": ex.exercise_category.value,
                    "target_body_region": ex.target_body_region,
                    "relevant_joints": ex.relevant_joints,
                    "camera_views": [v.value for v in ex.required_camera_views],
                    "camera_positioning_instructions": ex.camera_positioning_instructions,
                    "movement_mode": ex.movement_mode.value,
                    "target_rom_deg": primary_rule.peak_angle_max,
                    "min_valid_rom_deg": primary_rule.min_valid_rom,
                    "safety_limitations": ex.safety_limitations,
                    "thresholds_are_provisional": ex.thresholds_are_provisional,
                }
            )
        return {"ok": True, "data": {"count": len(exercises), "exercises": exercises}}

    if cmd == "pain_guard":
        guard = SmartPainGuard()
        inp = PainGuardInput.model_validate(payload)
        assessment = guard.evaluate(inp)
        return {"ok": True, "data": assessment.model_dump(mode="json")}

    if cmd == "rag_query":
        rag = RehabKnowledgeRAG()
        question = str(payload.get("question", ""))
        top_k = int(payload.get("top_k", 3))
        result = rag.query(question, top_k=top_k)
        return {"ok": True, "data": result.model_dump(mode="json")}

    if cmd == "analyze_document":
        file_path = payload.get("file_path")
        file_name = str(payload.get("file_name", "document"))
        doc_type = str(payload.get("document_type", "report"))
        extracted_text, confidence, status = _extract_ocr_if_file(file_path)

        if extracted_text:
            snippet = extracted_text[:450]
            summary = (
                f"[Preliminary AI OCR Draft — Pending Clinician Review] "
                f"Extracted text from {doc_type.upper()} ({file_name}): {snippet}"
            )
            provenance = [DataProvenance.OCR_EXTRACTED.value, DataProvenance.AI_GENERATED_SUMMARY.value]
        else:
            summary = (
                f"[Preliminary AI Draft — Pending Clinician Review] "
                f"Uploaded {doc_type.upper()} document ({file_name}) queued for physiotherapist review. "
                f"Automated OCR status: {status}. No clinical findings were fabricated."
            )
            provenance = [DataProvenance.AI_GENERATED_SUMMARY.value]

        return {
            "ok": True,
            "data": {
                "document_type": doc_type,
                "file_name": file_name,
                "ocr_status": status,
                "extracted_text": extracted_text,
                "confidence": round(confidence * 100.0, 1) if confidence <= 1.0 else round(confidence, 1),
                "preliminary_analysis": summary,
                "review_status": ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW.value,
                "is_doctor_approved": False,
                "provenance": provenance,
                "clinical_disclaimer": CLINICAL_DISCLAIMER,
            },
        }

    if cmd == "verify_credential":
        file_path = payload.get("file_path")
        file_name = str(payload.get("file_name", "credential"))
        doc_type = str(payload.get("doc_type", "practice_license"))
        doctor_name = str(payload.get("doctor_name", "")).strip()
        extracted_text, confidence, status = _extract_ocr_if_file(file_path)

        lower_text = extracted_text.lower()
        has_stamp_keywords = any(
            kw in lower_text
            for kw in (
                "ministry",
                "syndicate",
                "license",
                "physiotherapy",
                "physical therapy",
                "وزارة",
                "نقابة",
                "ترخيص",
                "علاج طبيعي",
                "مزاولة",
            )
        )
        conf_pct = round(confidence * 100.0, 1) if confidence <= 1.0 else round(confidence, 1)

        return {
            "ok": True,
            "data": {
                "doc_type": doc_type,
                "file_name": file_name,
                "ocr_status": status,
                "extracted_text_preview": extracted_text[:300],
                "ai_confidence_score": conf_pct,
                "has_official_stamp_or_signature": has_stamp_keywords,
                "manual_review_required": True,
                "is_verified_admin": False,
                "review_status": "preliminary_pending_admin_review",
                "extracted_info": {
                    "doctorName": doctor_name or None,
                    "notes": (
                        "Preliminary OCR inspection complete. Final approval requires human administrator review."
                        if extracted_text
                        else f"Uploaded for mandatory administrator review (OCR status: {status})."
                    ),
                },
            },
        }

    if cmd == "evaluate_session":
        registry = ExerciseRegistry(load_builtin=True)
        exercise_id = str(payload.get("exercise_id", "seated_knee_extension"))
        if exercise_id not in {e.exercise_id for e in registry.list_all()}:
            return {"ok": False, "error": f"Unknown exercise_id: {exercise_id}"}

        ex_cfg = registry.get(exercise_id)
        angles = [float(a) for a in (payload.get("angles") or []) if isinstance(a, (int, float))]
        measured_rom = float(payload.get("measured_rom_deg", 0.0))
        if angles:
            measured_rom = round(max(angles) - min(angles), 2)
        target_rom = float(payload.get("target_rom_deg", ex_cfg.joint_angle_rules[0].peak_angle_max))
        reps_completed = int(payload.get("reps_completed", 0))
        pain_level = int(payload.get("pain_level", 0))

        rom_ratio = (measured_rom / target_rom) if target_rom > 0 else 0.0
        if rom_ratio >= 0.85 and pain_level <= 3:
            quality = QualityGrade.GOOD.value
        elif rom_ratio >= 0.6 and pain_level <= 5:
            quality = QualityGrade.FAIR.value
        else:
            quality = QualityGrade.POOR.value

        rom_drop = max(0.0, round((1.0 - rom_ratio) * 100.0, 1)) if target_rom > 0 else None
        pain_guard = SmartPainGuard().evaluate(
            PainGuardInput(
                pain_level=pain_level,
                baseline_pain_level=payload.get("baseline_pain_level"),
                pain_location=payload.get("pain_location"),
                symptoms_text=str(payload.get("symptoms_text", "")),
                rom_drop_percent=rom_drop if measured_rom > 0 else None,
                compensation_detected=bool(payload.get("compensation_detected", False)),
            )
        )

        return {
            "ok": True,
            "data": {
                "exercise_id": ex_cfg.exercise_id,
                "exercise_name": ex_cfg.exercise_name,
                "measured_rom_deg": measured_rom,
                "target_rom_deg": target_rom,
                "rom_achievement_pct": round(min(100.0, rom_ratio * 100.0), 1),
                "reps_completed": reps_completed,
                "movement_quality_grade": quality,
                "pain_guard": pain_guard.model_dump(mode="json"),
                "review_status": ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW.value,
                "provenance": [
                    DataProvenance.ESTIMATED_2D_CV.value,
                    DataProvenance.PATIENT_REPORTED.value,
                ],
                "clinical_disclaimer": CLINICAL_DISCLAIMER,
            },
        }

    if cmd == "generate_report":
        report_service = ReportService()
        registry = ExerciseRegistry(load_builtin=True)
        patient_id = str(payload.get("patient_id", "unknown-patient"))
        exercise_id = str(payload.get("exercise_id", "seated_knee_extension"))
        session_id = str(payload.get("session_id", f"sess-{uuid4().hex[:8]}"))
        try:
            default_ex_name = registry.get(exercise_id).exercise_name
        except KeyError:
            default_ex_name = exercise_id.replace("_", " ").title()
        exercise_name = str(payload.get("exercise_name") or default_ex_name)

        now_utc = datetime.now(timezone.utc)
        session = SessionRecord(
            session_id=session_id,
            patient_id=patient_id,
            exercise_id=exercise_id,
            exercise_name=exercise_name,
            timestamp=now_utc,
            duration_sec=float(payload.get("duration_sec", 120.0)),
            total_reps=int(payload.get("total_reps", 10)),
            valid_reps=int(payload.get("valid_reps", 9)),
            average_rom=float(payload.get("average_rom"))
            if payload.get("average_rom") is not None
            else None,
            max_rom=float(payload.get("max_rom"))
            if payload.get("max_rom") is not None
            else None,
            movement_quality_grade=QualityGrade(
                str(payload.get("movement_quality_grade", "fair"))
            ),
            patient_reported=payload.get("patient_reported") or {},
        )
        report = report_service.build_session_report(session)
        return {"ok": True, "data": report.model_dump(mode="json")}

    return {"ok": False, "error": f"Unknown command: '{cmd}'"}


def main() -> int:
    try:
        raw = sys.stdin.read()
        request = json.loads(raw) if raw.strip() else {}
        response = handle_command(request)
    except Exception as exc:
        response = {"ok": False, "error": str(exc)}

    sys.stdout.write(json.dumps(response, ensure_ascii=False))
    sys.stdout.flush()
    return 0 if response.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
