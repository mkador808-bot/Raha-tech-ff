"""Medication reminder processing schemas (existing clinician-approved schedules only)."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Literal

from pydantic import BaseModel, Field

from raha_ai_engine.schemas.common import BaseContract, CLINICAL_DISCLAIMER, WarningItem


class MedicationResponseStatus(str, Enum):
    TAKEN = "taken"
    MISSED = "missed"
    REMIND_ME_LATER = "remind_me_later"
    PENDING = "pending"


class MedicationScheduleItem(BaseModel):
    """Existing medication schedule supplied by an authorized external system."""

    schedule_id: str
    patient_id: str
    medication_name: str
    dosage_instruction: str | None = Field(
        default=None,
        description="Supplied from existing prescription; never invented by AI.",
    )
    frequency_instruction: str | None = None
    scheduled_times_24h: list[str] = Field(
        default_factory=list,
        description="List of HH:MM times from the approved schedule.",
    )
    prescribing_clinician_name: str | None = None
    start_date: str | None = None
    end_date: str | None = None
    special_instructions: str | None = None
    is_clinician_verified: bool = Field(
        default=True,
        description="Must originate from an existing approved prescription.",
    )


class ScheduleValidationResult(BaseContract):
    """Validation result for a supplied medication schedule."""

    schedule_id: str
    is_valid: bool
    missing_required_fields: list[str] = Field(default_factory=list)
    warnings: list[WarningItem] = Field(default_factory=list)


class MedicationReminderEvent(BaseContract):
    """Formatted reminder event ready for an external notification service."""

    event_id: str
    schedule_id: str
    patient_id: str
    medication_name: str
    scheduled_time: str
    reminder_message: str
    status: MedicationResponseStatus = MedicationResponseStatus.PENDING
    acknowledged_at: datetime | None = None
    snooze_minutes: int | None = None
    disclaimer: str = (
        "Reminder generated from your existing recorded prescription schedule. "
        "Do not change doses or stop medication without consulting your prescribing clinician."
    )


class AdherenceSummary(BaseContract):
    """Adherence statistics computed solely from recorded patient acknowledgments."""

    patient_id: str
    total_scheduled_events: int
    taken_count: int
    missed_count: int
    remind_later_count: int
    pending_count: int
    adherence_rate_percent: float | None = None
    per_medication_breakdown: dict[str, dict[str, int]] = Field(default_factory=dict)
    warnings: list[WarningItem] = Field(default_factory=list)
    disclaimer: str = CLINICAL_DISCLAIMER
