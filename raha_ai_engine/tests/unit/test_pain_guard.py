"""Unit tests for Smart Pain Guard clinical safety engine."""

from raha_ai_engine.safety.pain_guard import PainGuardInput, PainSeverity, SmartPainGuard
from raha_ai_engine.schemas.common import ReviewStatus


def test_normal_pain_within_safe_tolerance():
    guard = SmartPainGuard()
    res = guard.evaluate(PainGuardInput(pain_level=2, baseline_pain_level=2))
    assert res.severity == PainSeverity.NORMAL
    assert res.should_stop_session is False
    assert res.notify_doctor_immediately is False
    assert res.review_status == ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW


def test_moderate_pain_triggers_caution():
    guard = SmartPainGuard()
    res = guard.evaluate(PainGuardInput(pain_level=5, baseline_pain_level=4))
    assert res.severity == PainSeverity.CAUTION
    assert res.should_stop_session is False
    assert res.requires_clinician_review is True


def test_acute_pain_spike_triggers_stop_immediately():
    guard = SmartPainGuard()
    res = guard.evaluate(PainGuardInput(pain_level=6, baseline_pain_level=2))
    assert res.severity == PainSeverity.STOP_IMMEDIATELY
    assert res.should_stop_session is True
    assert res.pain_delta == 4
    assert res.notify_doctor_immediately is True


def test_arabic_red_flag_numbness_triggers_urgent_alert():
    guard = SmartPainGuard()
    res = guard.evaluate(
        PainGuardInput(
            pain_level=4,
            symptoms_text="أشعر بوجود تنميل ممتد في الساق",
        )
    )
    assert res.severity == PainSeverity.URGENT_CLINICIAN_ALERT
    assert res.should_stop_session is True
    assert "radiating_or_nerve_pain" in res.red_flags_detected
    assert res.notify_doctor_immediately is True
