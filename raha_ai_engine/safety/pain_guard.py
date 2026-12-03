"""Smart Pain Guard — Real-time & Post-Session Rehabilitation Safety Engine.

Evaluates patient-reported pain scores (0-10), pain spikes relative to baseline,
red-flag neurological/vascular/structural symptoms (Arabic & English), and
movement-quality / ROM drop signals to issue safe stop/caution guidance.

Governance:
- Never diagnoses medical conditions or prescribes medication.
- Always marks assessments as `ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW`
  with explicit `CLINICAL_DISCLAIMER`.
"""

from __future__ import annotations

from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field

from raha_ai_engine.schemas.common import CLINICAL_DISCLAIMER, DataProvenance, ReviewStatus


class PainSeverity(str, Enum):
    NORMAL = "normal"
    CAUTION = "caution"
    STOP_IMMEDIATELY = "stop_immediately"
    URGENT_CLINICIAN_ALERT = "urgent_clinician_alert"


RED_FLAG_KEYWORDS: dict[str, tuple[str, ...]] = {
    "radiating_or_nerve_pain": (
        "numbness",
        "tingling",
        "pins and needles",
        "radiating",
        "electric shock",
        "تنميل",
        "خدر",
        "كهرباء",
        "ألم ممتد",
        "عرق النسا",
    ),
    "sharp_or_sudden_pain": (
        "sharp pain",
        "stabbing",
        "tearing",
        "popping",
        "snapping",
        "ألم حاد",
        "طعن",
        "طقطقة مؤلمة",
        "تمزق",
    ),
    "swelling_or_instability": (
        "swelling",
        "giving way",
        "buckling",
        "locked joint",
        "تورم",
        "عدم ثبات",
        "قفل المفصل",
    ),
    "systemic_warning": (
        "dizziness",
        "chest pain",
        "shortness of breath",
        "fainting",
        "دوخة",
        "ألم في الصدر",
        "ضيق تنفس",
        "إغماء",
    ),
}


class PainGuardInput(BaseModel):
    pain_level: int = Field(ge=0, le=10, description="Patient-reported pain (0-10 VAS/NRS).")
    baseline_pain_level: Optional[int] = Field(
        default=None, ge=0, le=10, description="Pre-session baseline pain level if available."
    )
    pain_location: Optional[str] = None
    symptoms_text: str = ""
    difficulty_level: Optional[str] = None
    rom_drop_percent: Optional[float] = Field(
        default=None, ge=0.0, le=100.0, description="Observed 2D CV ROM drop % vs target/baseline."
    )
    compensation_detected: bool = False


class PainGuardAssessment(BaseModel):
    severity: PainSeverity
    should_stop_session: bool
    requires_clinician_review: bool
    notify_doctor_immediately: bool
    pain_delta: Optional[int] = None
    red_flags_detected: list[str] = Field(default_factory=list)
    reasons: list[str] = Field(default_factory=list)
    guidance_ar: str
    guidance_en: str
    provenance: list[DataProvenance] = Field(default_factory=list)
    review_status: ReviewStatus = ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW
    clinical_disclaimer: str = CLINICAL_DISCLAIMER


class SmartPainGuard:
    """Deterministic safety evaluator for home rehabilitation sessions."""

    SEVERE_PAIN_THRESHOLD = 7
    MODERATE_PAIN_THRESHOLD = 4
    PAIN_SPIKE_THRESHOLD = 3
    ROM_DROP_CAUTION_PERCENT = 25.0

    def evaluate(self, payload: PainGuardInput) -> PainGuardAssessment:
        text = f"{payload.pain_location or ''} {payload.symptoms_text or ''}".lower().strip()
        red_flags: list[str] = []
        for flag_name, keywords in RED_FLAG_KEYWORDS.items():
            if any(kw in text for kw in keywords):
                red_flags.append(flag_name)

        pain_delta: Optional[int] = None
        if payload.baseline_pain_level is not None:
            pain_delta = payload.pain_level - payload.baseline_pain_level

        reasons: list[str] = []
        provenance: list[DataProvenance] = [DataProvenance.PATIENT_REPORTED]
        if payload.rom_drop_percent is not None or payload.compensation_detected:
            provenance.append(DataProvenance.ESTIMATED_2D_CV)

        if "systemic_warning" in red_flags or "radiating_or_nerve_pain" in red_flags:
            reasons.append("neurological_or_systemic_red_flag_detected")
        if "sharp_or_sudden_pain" in red_flags or "swelling_or_instability" in red_flags:
            reasons.append("acute_mechanical_symptom_detected")
        if payload.pain_level >= self.SEVERE_PAIN_THRESHOLD:
            reasons.append(f"high_pain_score_{payload.pain_level}_of_10")
        elif payload.pain_level >= self.MODERATE_PAIN_THRESHOLD:
            reasons.append(f"moderate_pain_score_{payload.pain_level}_of_10")
        if pain_delta is not None and pain_delta >= self.PAIN_SPIKE_THRESHOLD:
            reasons.append(f"acute_pain_spike_plus_{pain_delta}")
        if (
            payload.rom_drop_percent is not None
            and payload.rom_drop_percent >= self.ROM_DROP_CAUTION_PERCENT
        ):
            reasons.append("significant_rom_drop_observed")
        if payload.compensation_detected:
            reasons.append("movement_compensation_detected")

        # Decision hierarchy (most severe first)
        if (
            "systemic_warning" in red_flags
            or "radiating_or_nerve_pain" in red_flags
            or payload.pain_level >= 8
        ):
            return PainGuardAssessment(
                severity=PainSeverity.URGENT_CLINICIAN_ALERT,
                should_stop_session=True,
                requires_clinician_review=True,
                notify_doctor_immediately=True,
                pain_delta=pain_delta,
                red_flags_detected=red_flags,
                reasons=reasons,
                guidance_ar=(
                    "توقف عن التمرين فوراً. تم رصد مؤشرات تحذيرية أو ألم شديد يتطلب مراجعة "
                    "طبيب العلاج الطبيعي المختص قبل استئناف الجلسات."
                ),
                guidance_en=(
                    "Stop the exercise immediately. High pain or red-flag symptoms were reported "
                    "and require review by your treating physiotherapist before resuming."
                ),
                provenance=provenance,
            )

        if (
            payload.pain_level >= self.SEVERE_PAIN_THRESHOLD
            or (pain_delta is not None and pain_delta >= self.PAIN_SPIKE_THRESHOLD)
            or "sharp_or_sudden_pain" in red_flags
            or "swelling_or_instability" in red_flags
        ):
            return PainGuardAssessment(
                severity=PainSeverity.STOP_IMMEDIATELY,
                should_stop_session=True,
                requires_clinician_review=True,
                notify_doctor_immediately=True,
                pain_delta=pain_delta,
                red_flags_detected=red_flags,
                reasons=reasons,
                guidance_ar=(
                    "يُنصح بإيقاف الجلسة الحالية والراحة. تم تسجيل ارتفاع ملحوظ في الألم أو "
                    "أعراض حادة وسيتم إرسال ملاحظة لطبيبك المعالج لتعديل شدة التمرين."
                ),
                guidance_en=(
                    "Pause and stop the current session to rest. Significant pain elevation or "
                    "acute joint symptoms were detected; your clinician should review and adjust load."
                ),
                provenance=provenance,
            )

        if (
            payload.pain_level >= self.MODERATE_PAIN_THRESHOLD
            or payload.compensation_detected
            or (
                payload.rom_drop_percent is not None
                and payload.rom_drop_percent >= self.ROM_DROP_CAUTION_PERCENT
            )
            or payload.difficulty_level == "hard"
        ):
            return PainGuardAssessment(
                severity=PainSeverity.CAUTION,
                should_stop_session=False,
                requires_clinician_review=True,
                notify_doctor_immediately=False,
                pain_delta=pain_delta,
                red_flags_detected=red_flags,
                reasons=reasons,
                guidance_ar=(
                    "تابع بحذر وخفّف المدى الحركي أو سرعة الأداء. إذا زاد الألم عن ٤/١٠، "
                    "توقف فوراً وأبلغ طبيب العلاج الطبيعي."
                ),
                guidance_en=(
                    "Proceed with caution: reduce range of motion and tempo. If pain rises above "
                    "4/10, stop immediately and notify your physiotherapist."
                ),
                provenance=provenance,
            )

        return PainGuardAssessment(
            severity=PainSeverity.NORMAL,
            should_stop_session=False,
            requires_clinician_review=False,
            notify_doctor_immediately=False,
            pain_delta=pain_delta,
            red_flags_detected=[],
            reasons=reasons or ["within_safe_tolerance"],
            guidance_ar=(
                "الأداء ضمن نطاق التحمل الآمن. حافظ على التنفس المنتظم والحركة البطيئة المنضبطة."
            ),
            guidance_en=(
                "Session is within safe pain tolerance. Maintain steady breathing and controlled movement."
            ),
            provenance=provenance,
        )
