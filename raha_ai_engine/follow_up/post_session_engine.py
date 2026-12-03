"""Post-Session Follow-Up Engine.

Validates patient post-session questionnaire responses, compares reported pain
and difficulty against the most recent comparable prior session when available,
and generates a clinician-review draft (`PostSessionFollowUpReport`).

Governance & Safety:
- Strictly separates patient-reported responses from CV-estimated metrics.
- Never invents missing history or comparisons.
- Flags changes that may warrant physiotherapist review without diagnosing
  conditions or recommending medications/treatment changes.
"""

from __future__ import annotations

from raha_ai_engine.analytics.progress_analyzer import (
    _extract_patient_difficulty,
    _extract_patient_pain,
)
from raha_ai_engine.rehabilitation.session_repository import (
    LocalSessionRepository,
    validate_identifier,
)
from raha_ai_engine.schemas.common import (
    DataProvenance,
    ReviewStatus,
    SeverityLevel,
    WarningItem,
)
from raha_ai_engine.schemas.session import (
    PostSessionFollowUpInput,
    PostSessionFollowUpReport,
    SessionRecord,
)

_OPTIONAL_RESPONSE_FIELDS = (
    "pain_score",
    "pain_location",
    "exercise_difficulty",
    "fatigue",
    "discomfort",
    "patient_comments",
)


class PostSessionEngine:
    """Validates post-session follow-ups and builds clinician review drafts."""

    def __init__(
        self,
        *,
        high_pain_threshold: int = 7,
        pain_increase_warning_delta: int = 2,
        difficulty_increase_warning_delta: int = 3,
        high_fatigue_threshold: int = 8,
    ) -> None:
        self._high_pain_threshold = high_pain_threshold
        self._pain_increase_delta = pain_increase_warning_delta
        self._difficulty_increase_delta = difficulty_increase_warning_delta
        self._high_fatigue_threshold = high_fatigue_threshold

    def process_from_repository(
        self,
        follow_up: PostSessionFollowUpInput,
        repository: LocalSessionRepository,
    ) -> PostSessionFollowUpReport:
        """Load current and prior sessions from `repository` and generate a follow-up draft."""
        validate_identifier(follow_up.patient_id, field_name="patient_id")
        validate_identifier(follow_up.session_id, field_name="session_id")

        all_ex_sessions = repository.list_sessions(
            follow_up.patient_id, exercise_id=follow_up.exercise_id
        )
        current_session: SessionRecord | None = None
        previous_sessions: list[SessionRecord] = []
        for rec in all_ex_sessions:
            if rec.session_id == follow_up.session_id:
                current_session = rec
            else:
                previous_sessions.append(rec)

        return self.generate_report(
            follow_up,
            current_session=current_session,
            previous_sessions=previous_sessions,
        )

    def generate_report(
        self,
        follow_up: PostSessionFollowUpInput,
        *,
        current_session: SessionRecord | None = None,
        previous_sessions: list[SessionRecord] | None = None,
    ) -> PostSessionFollowUpReport:
        """Validate `follow_up` and build a structured `PostSessionFollowUpReport` draft."""
        validate_identifier(follow_up.patient_id, field_name="patient_id")
        validate_identifier(follow_up.session_id, field_name="session_id")
        validate_identifier(follow_up.exercise_id, field_name="exercise_id")

        if current_session is not None:
            if current_session.patient_id != follow_up.patient_id:
                raise ValueError(
                    f"current_session.patient_id ('{current_session.patient_id}') does not match "
                    f"follow_up.patient_id ('{follow_up.patient_id}')."
                )
            if current_session.session_id != follow_up.session_id:
                raise ValueError(
                    f"current_session.session_id ('{current_session.session_id}') does not match "
                    f"follow_up.session_id ('{follow_up.session_id}')."
                )

        # 1. Track missing optional fields without inventing values
        missing_fields = [
            field_name
            for field_name in _OPTIONAL_RESPONSE_FIELDS
            if getattr(follow_up, field_name) is None
        ]

        # 2. Strictly patient-reported section
        patient_reported_section: dict = {
            "provenance": DataProvenance.PATIENT_REPORTED.value,
            "completion_status": follow_up.completion_status,
        }
        for field_name in _OPTIONAL_RESPONSE_FIELDS:
            val = getattr(follow_up, field_name)
            if val is not None:
                patient_reported_section[field_name] = val

        # 3. Strictly CV-estimated section (kept completely separate; None if unavailable)
        cv_measured_section: dict | None = None
        if current_session is not None:
            cv_meta = current_session.measured_and_estimated_cv or {}
            cv_measured_section = {
                "provenance": DataProvenance.ESTIMATED_2D_CV.value,
                "camera_view": current_session.camera_view.value,
                "average_rom_deg": current_session.average_rom,
                "valid_repetitions": current_session.valid_repetitions,
                "invalid_repetitions": current_session.invalid_repetitions,
                "total_repetitions": current_session.total_repetitions,
                "tracking_quality": current_session.tracking_quality.value,
                "evaluation_reliable": cv_meta.get("evaluation_reliable"),
            }

        # 4. Compare pain and difficulty against most recent valid prior session of same exercise
        comparable_prior = [
            rec
            for rec in (previous_sessions or [])
            if rec.patient_id == follow_up.patient_id
            and rec.exercise_id == follow_up.exercise_id
            and rec.session_id != follow_up.session_id
        ]
        comparable_prior.sort(key=lambda r: r.session_timestamp)

        pain_delta: float | None = None
        if follow_up.pain_score is not None:
            prev_pains = [
                p for rec in comparable_prior if (p := _extract_patient_pain(rec)) is not None
            ]
            if prev_pains:
                pain_delta = float(follow_up.pain_score - prev_pains[-1])

        difficulty_delta: float | None = None
        if follow_up.exercise_difficulty is not None:
            prev_diffs = [
                d for rec in comparable_prior if (d := _extract_patient_difficulty(rec)) is not None
            ]
            if prev_diffs:
                difficulty_delta = float(follow_up.exercise_difficulty - prev_diffs[-1])

        # 5. Clinician-review warnings (strictly non-diagnostic)
        warnings: list[WarningItem] = []

        if follow_up.pain_score is not None and follow_up.pain_score >= self._high_pain_threshold:
            warnings.append(
                WarningItem(
                    code="HIGH_REPORTED_PAIN",
                    message=(
                        f"Patient reported pain score {follow_up.pain_score}/10 "
                        f"(threshold >= {self._high_pain_threshold}/10). Physiotherapist review advised."
                    ),
                    severity=SeverityLevel.HIGH,
                    source=DataProvenance.PATIENT_REPORTED,
                )
            )

        if pain_delta is not None and pain_delta >= self._pain_increase_delta:
            warnings.append(
                WarningItem(
                    code="PAIN_INCREASE_VS_PREVIOUS",
                    message=(
                        f"Patient-reported pain increased by +{pain_delta:.0f} point(s) compared "
                        "to the previous comparable session. Physiotherapist review advised."
                    ),
                    severity=SeverityLevel.HIGH,
                    source=DataProvenance.PATIENT_REPORTED,
                )
            )

        if (
            difficulty_delta is not None
            and difficulty_delta >= self._difficulty_increase_delta
        ):
            warnings.append(
                WarningItem(
                    code="DIFFICULTY_SPIKE_VS_PREVIOUS",
                    message=(
                        f"Patient-reported exercise difficulty increased by +{difficulty_delta:.0f} "
                        "point(s) compared to the previous session. Physiotherapist review advised."
                    ),
                    severity=SeverityLevel.MODERATE,
                    source=DataProvenance.PATIENT_REPORTED,
                )
            )

        if follow_up.fatigue is not None and follow_up.fatigue >= self._high_fatigue_threshold:
            warnings.append(
                WarningItem(
                    code="HIGH_REPORTED_FATIGUE",
                    message=(
                        f"Patient reported high fatigue ({follow_up.fatigue}/10). "
                        "Consider reviewing session pacing during next clinical check-in."
                    ),
                    severity=SeverityLevel.MODERATE,
                    source=DataProvenance.PATIENT_REPORTED,
                )
            )

        if follow_up.completion_status == "stopped_early":
            warnings.append(
                WarningItem(
                    code="SESSION_STOPPED_EARLY",
                    message="Patient indicated the exercise session was stopped early; clinician review advised.",
                    severity=SeverityLevel.MODERATE,
                    source=DataProvenance.PATIENT_REPORTED,
                )
            )

        # 6. Concise factual clinician draft separating patient reports from CV data
        summary_parts = [
            f"Patient-reported status: {follow_up.completion_status}.",
        ]
        if follow_up.pain_score is not None:
            delta_txt = f" (delta {pain_delta:+.0f} vs previous)" if pain_delta is not None else " (no prior pain baseline)"
            summary_parts.append(f"Reported pain: {follow_up.pain_score}/10{delta_txt}.")
        if follow_up.exercise_difficulty is not None:
            diff_txt = f" (delta {difficulty_delta:+.0f} vs previous)" if difficulty_delta is not None else ""
            summary_parts.append(f"Reported difficulty: {follow_up.exercise_difficulty}/10{diff_txt}.")
        if cv_measured_section is not None:
            summary_parts.append(
                f"CV 2D estimate (separate): valid_reps={cv_measured_section['valid_repetitions']}, "
                f"avg_rom={cv_measured_section['average_rom_deg']} deg, "
                f"tracking={cv_measured_section['tracking_quality']}."
            )
        else:
            summary_parts.append("CV 2D estimate: not attached.")

        return PostSessionFollowUpReport(
            session_id=follow_up.session_id,
            patient_id=follow_up.patient_id,
            exercise_id=follow_up.exercise_id,
            patient_reported_section=patient_reported_section,
            cv_measured_section=cv_measured_section,
            pain_delta_vs_previous=pain_delta,
            difficulty_delta_vs_previous=difficulty_delta,
            missing_fields=missing_fields,
            warnings=warnings,
            clinician_summary_draft=" ".join(summary_parts),
            review_status=ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW,
        )
