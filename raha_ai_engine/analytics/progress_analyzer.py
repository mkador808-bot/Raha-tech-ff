"""Rehabilitation Progress Analytics Engine.

Analyzes a patient's stored `SessionRecord` history over time:
- Estimated 2D ROM trends (gated by strict comparability & reliability checks).
- Repetition performance trends (gated by comparability & reliability checks).
- Patient-reported pain trends (strictly separated from CV estimates).
- Exercise session frequency per week.

Governance & Safety:
- Never claims improvement from unreliable, incomparable, or insufficient data.
- Never invents missing ROM, repetition, or pain values.
- Clearly separates `ESTIMATED_2D_CV` data from `PATIENT_REPORTED` data.
"""

from __future__ import annotations

from typing import Any

from raha_ai_engine.rehabilitation.session_repository import LocalSessionRepository
from raha_ai_engine.schemas.common import (
    DataProvenance,
    QualityGrade,
    SeverityLevel,
    WarningItem,
)
from raha_ai_engine.schemas.report import (
    ComparabilityCheck,
    ProgressAnalyticsResult,
    TrendDirection,
)
from raha_ai_engine.schemas.session import SessionRecord


def _extract_patient_pain(record: SessionRecord) -> int | None:
    """Read patient-reported pain score (0-10) without inventing missing values."""
    pr = record.patient_reported or {}
    pain_report = pr.get("pain_report")
    if isinstance(pain_report, dict) and pain_report.get("pain_score") is not None:
        return int(pain_report["pain_score"])
    follow_up = pr.get("follow_up")
    if isinstance(follow_up, dict) and follow_up.get("pain_score") is not None:
        return int(follow_up["pain_score"])
    return None


def _extract_patient_difficulty(record: SessionRecord) -> int | None:
    """Read patient-reported difficulty score without inventing missing values."""
    pr = record.patient_reported or {}
    follow_up = pr.get("follow_up")
    if isinstance(follow_up, dict) and follow_up.get("exercise_difficulty") is not None:
        return int(follow_up["exercise_difficulty"])
    pain_report = pr.get("pain_report")
    if isinstance(pain_report, dict) and pain_report.get("difficulty_score") is not None:
        return int(pain_report["difficulty_score"])
    return None


def _extract_calculation_method(record: SessionRecord) -> str | None:
    cv = record.measured_and_estimated_cv or {}
    rom_summary = cv.get("rom_summary")
    if isinstance(rom_summary, dict) and rom_summary.get("calculation_method"):
        return str(rom_summary["calculation_method"])
    return None


def _is_cv_reliable(record: SessionRecord) -> tuple[bool, str | None]:
    """Return `(True, None)` if a session's CV measurements are reliable to compare."""
    if record.tracking_quality == QualityGrade.UNRELIABLE:
        return False, f"Session '{record.session_id}' excluded: tracking_quality is unreliable."
    cv = record.measured_and_estimated_cv or {}
    if cv.get("camera_view_supported") is False:
        return False, f"Session '{record.session_id}' excluded: unsupported camera view."
    if cv.get("evaluation_reliable") is False:
        return False, f"Session '{record.session_id}' excluded: CV evaluation marked unreliable."
    return True, None


class ProgressAnalyzer:
    """Analyzes longitudinal rehabilitation sessions with strict comparability checks."""

    def __init__(
        self,
        *,
        rom_change_threshold_deg: float = 5.0,
        pain_change_threshold: float = 1.0,
        rep_rate_change_threshold: float = 0.10,
    ) -> None:
        self._rom_threshold = rom_change_threshold_deg
        self._pain_threshold = pain_change_threshold
        self._rep_rate_threshold = rep_rate_change_threshold

    def analyze_patient(
        self,
        repository: LocalSessionRepository,
        patient_id: str,
        *,
        exercise_id: str | None = None,
    ) -> ProgressAnalyticsResult:
        """Load stored sessions for `patient_id` from `repository` and analyze trends."""
        sessions = repository.list_sessions(patient_id, exercise_id=exercise_id)
        return self.analyze_sessions(patient_id, sessions, exercise_id=exercise_id)

    def analyze_sessions(
        self,
        patient_id: str,
        sessions: list[SessionRecord],
        *,
        exercise_id: str | None = None,
    ) -> ProgressAnalyticsResult:
        """Analyze a list of `SessionRecord`s for `patient_id` over time."""
        filtered = [
            s
            for s in sessions
            if s.patient_id == patient_id
            and (exercise_id is None or s.exercise_id == exercise_id)
        ]
        filtered.sort(key=lambda s: s.session_timestamp)

        total_count = len(filtered)
        missing_notes: list[str] = []
        warnings: list[WarningItem] = []

        if total_count == 0:
            return ProgressAnalyticsResult(
                patient_id=patient_id,
                exercise_id=exercise_id,
                total_sessions_analyzed=0,
                comparable_sessions_count=0,
                comparability=ComparabilityCheck(
                    is_comparable=False,
                    reasons=["No sessions available for analysis."],
                ),
                missing_data_notes=["No stored sessions found for this patient/exercise."],
                summary="No sessions available to analyze progress.",
            )

        # 1. Reliability screening per session
        reliable_sessions: list[SessionRecord] = []
        excluded_ids: list[str] = []
        comparability_reasons: list[str] = []

        for rec in filtered:
            ok, reason = _is_cv_reliable(rec)
            if ok:
                reliable_sessions.append(rec)
            else:
                excluded_ids.append(rec.session_id)
                if reason:
                    comparability_reasons.append(reason)

        if excluded_ids:
            warnings.append(
                WarningItem(
                    code="UNRELIABLE_SESSIONS_EXCLUDED",
                    message=(
                        f"Excluded {len(excluded_ids)} unreliable session(s) from CV trend "
                        f"comparison: {', '.join(excluded_ids)}."
                    ),
                    severity=SeverityLevel.MODERATE,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )

        # 2. Comparability check across reliable sessions
        exercises_seen = sorted({s.exercise_id for s in reliable_sessions})
        views_seen = sorted({s.camera_view.value for s in reliable_sessions})
        versions_seen = sorted({s.config_version for s in reliable_sessions})
        methods_seen = sorted(
            {m for s in reliable_sessions if (m := _extract_calculation_method(s)) is not None}
        )

        incomparable_reasons: list[str] = []
        if len(exercises_seen) > 1:
            incomparable_reasons.append(
                f"Mixed exercises cannot be compared directly: {', '.join(exercises_seen)}."
            )
        if len(views_seen) > 1:
            incomparable_reasons.append(
                f"Inconsistent camera views across sessions: {', '.join(views_seen)}."
            )
        if len(versions_seen) > 1:
            incomparable_reasons.append(
                f"Inconsistent exercise config versions: {', '.join(versions_seen)}."
            )
        if len(methods_seen) > 1:
            incomparable_reasons.append(
                f"Inconsistent 2D angle calculation methods: {', '.join(methods_seen)}."
            )

        all_comp_reasons = [*comparability_reasons, *incomparable_reasons]
        cv_comparable = len(incomparable_reasons) == 0 and len(reliable_sessions) >= 2
        if len(incomparable_reasons) > 0:
            warnings.append(
                WarningItem(
                    code="SESSIONS_INCOMPARABLE",
                    message=" ".join(incomparable_reasons),
                    severity=SeverityLevel.HIGH,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )
        elif len(reliable_sessions) < 2:
            all_comp_reasons.append(
                f"Only {len(reliable_sessions)} reliable session(s) available; at least 2 required for CV trends."
            )

        comparability = ComparabilityCheck(
            is_comparable=cv_comparable,
            reasons=all_comp_reasons,
            camera_views_seen=views_seen,
            config_versions_seen=versions_seen,
            excluded_session_ids=excluded_ids,
        )

        # 3. Build time series separating CV estimates from patient-reported data
        excluded_set = set(excluded_ids)
        time_series: list[dict[str, Any]] = []
        pain_values: list[int] = []

        for rec in filtered:
            pain = _extract_patient_pain(rec)
            difficulty = _extract_patient_difficulty(rec)
            if pain is not None:
                pain_values.append(pain)
            else:
                missing_notes.append(
                    f"Session '{rec.session_id}' has no patient-reported pain score."
                )

            if rec.average_rom is None:
                missing_notes.append(
                    f"Session '{rec.session_id}' has no estimated 2D ROM measurement."
                )

            time_series.append(
                {
                    "session_id": rec.session_id,
                    "timestamp": rec.session_timestamp.isoformat(),
                    "exercise_id": rec.exercise_id,
                    "included_in_cv_comparison": (
                        rec.session_id not in excluded_set and len(incomparable_reasons) == 0
                    ),
                    "cv_estimated": {
                        "provenance": DataProvenance.ESTIMATED_2D_CV.value,
                        "average_rom_deg": rec.average_rom,
                        "valid_repetitions": rec.valid_repetitions,
                        "invalid_repetitions": rec.invalid_repetitions,
                        "total_repetitions": rec.total_repetitions,
                        "tracking_quality": rec.tracking_quality.value,
                        "camera_view": rec.camera_view.value,
                        "config_version": rec.config_version,
                    },
                    "patient_reported": {
                        "provenance": DataProvenance.PATIENT_REPORTED.value,
                        "pain_score": pain,
                        "exercise_difficulty": difficulty,
                    },
                }
            )

        # 4. CV Trends (ROM & Repetitions) — computed ONLY if comparable & >= 2 reliable
        rom_trend = TrendDirection.INSUFFICIENT_DATA
        rom_change: float | None = None
        rep_trend = TrendDirection.INSUFFICIENT_DATA
        avg_valid_rep_rate: float | None = None

        if len(incomparable_reasons) > 0:
            rom_trend = TrendDirection.INCOMPARABLE
            rep_trend = TrendDirection.INCOMPARABLE
        elif len(reliable_sessions) >= 2:
            rom_points = [
                float(s.average_rom) for s in reliable_sessions if s.average_rom is not None
            ]
            if len(rom_points) >= 2:
                rom_change = round(rom_points[-1] - rom_points[0], 2)
                if rom_change >= self._rom_threshold:
                    rom_trend = TrendDirection.IMPROVING
                elif rom_change <= -self._rom_threshold:
                    rom_trend = TrendDirection.DECLINING
                else:
                    rom_trend = TrendDirection.STABLE

            rep_rates = [
                s.valid_repetitions / s.total_repetitions
                for s in reliable_sessions
                if s.total_repetitions > 0
            ]
            if rep_rates:
                avg_valid_rep_rate = round(sum(rep_rates) / len(rep_rates), 4)

            valid_counts = [s.valid_repetitions for s in reliable_sessions]
            if len(valid_counts) >= 2:
                rep_delta = valid_counts[-1] - valid_counts[0]
                rate_delta = (rep_rates[-1] - rep_rates[0]) if len(rep_rates) >= 2 else 0.0
                if rep_delta >= 1 or rate_delta >= self._rep_rate_threshold:
                    rep_trend = TrendDirection.IMPROVING
                elif rep_delta <= -1 or rate_delta <= -self._rep_rate_threshold:
                    rep_trend = TrendDirection.DECLINING
                else:
                    rep_trend = TrendDirection.STABLE

        # 5. Patient-reported pain trend (independent of CV camera comparability)
        pain_trend = TrendDirection.INSUFFICIENT_DATA
        avg_pain: float | None = None
        if pain_values:
            avg_pain = round(sum(pain_values) / len(pain_values), 2)
        if len(pain_values) >= 2:
            pain_delta = pain_values[-1] - pain_values[0]
            if pain_delta <= -self._pain_threshold:
                pain_trend = TrendDirection.IMPROVING
            elif pain_delta >= self._pain_threshold:
                pain_trend = TrendDirection.DECLINING
                warnings.append(
                    WarningItem(
                        code="PAIN_INCREASING_TREND",
                        message=(
                            f"Patient-reported pain increased from {pain_values[0]}/10 "
                            f"to {pain_values[-1]}/10 across recorded sessions."
                        ),
                        severity=SeverityLevel.HIGH,
                        source=DataProvenance.PATIENT_REPORTED,
                    )
                )
            else:
                pain_trend = TrendDirection.STABLE

        # 6. Exercise frequency (sessions per week across span)
        freq_per_week: float | None = None
        if total_count >= 2:
            span_seconds = (
                filtered[-1].session_timestamp - filtered[0].session_timestamp
            ).total_seconds()
            if span_seconds > 0:
                weeks = max(span_seconds / (7.0 * 86400.0), 1.0)
                freq_per_week = round(total_count / weeks, 2)

        # 7. Concise non-diagnostic summary
        resolved_ex = exercise_id or (exercises_seen[0] if len(exercises_seen) == 1 else None)
        summary = (
            f"Analyzed {total_count} session(s) ({len(reliable_sessions)} reliable for CV). "
            f"2D estimated ROM trend: {rom_trend.value}; "
            f"repetition trend: {rep_trend.value}; "
            f"patient-reported pain trend: {pain_trend.value}."
        )

        return ProgressAnalyticsResult(
            patient_id=patient_id,
            exercise_id=resolved_ex,
            total_sessions_analyzed=total_count,
            comparable_sessions_count=len(reliable_sessions) if cv_comparable else 0,
            comparability=comparability,
            rom_trend=rom_trend,
            rom_change_degrees=rom_change,
            repetition_trend=rep_trend,
            pain_trend=pain_trend,
            average_pain_score=avg_pain,
            average_valid_rep_rate=avg_valid_rep_rate,
            session_frequency_per_week=freq_per_week,
            time_series=time_series,
            missing_data_notes=missing_notes,
            warnings=warnings,
            summary=summary,
        )
