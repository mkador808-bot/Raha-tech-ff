"""Configurable 2D Range of Motion (ROM) analyzer.

All ROM values are computed from 2D projected joint angles (`ESTIMATED_2D_CV`)
and are NOT clinically validated 3D goniometric measurements. Clinician-supplied
ROM targets are optional and are never invented by the AI engine.
"""

from __future__ import annotations

import math
from typing import Literal

from raha_ai_engine.schemas.common import DataProvenance, QualityGrade
from raha_ai_engine.schemas.movement import JointAngleMeasurement, ROMSummary


def _grade_rom_quality(
    *,
    valid_count: int,
    total_count: int,
    avg_confidence: float,
    min_confidence: float,
    min_valid_ratio: float,
) -> QualityGrade:
    if total_count == 0 or valid_count == 0:
        return QualityGrade.UNRELIABLE
    ratio = valid_count / total_count
    if ratio < min_valid_ratio or avg_confidence < min_confidence:
        return QualityGrade.UNRELIABLE
    if ratio >= 0.85 and avg_confidence >= 0.8:
        return QualityGrade.GOOD
    if ratio >= 0.7 and avg_confidence >= 0.65:
        return QualityGrade.FAIR
    return QualityGrade.POOR


class ROMAnalyzer:
    """Calculates estimated 2D ROM summaries across a sequence of joint angle samples."""

    def __init__(
        self,
        *,
        min_confidence: float = 0.6,
        min_valid_ratio: float = 0.6,
    ) -> None:
        self._min_confidence = min_confidence
        self._min_valid_ratio = min_valid_ratio

    def analyze(
        self,
        measurements: list[JointAngleMeasurement],
        *,
        joint: str,
        side: Literal["left", "right", "bilateral", "central"] = "right",
        min_valid_rom: float | None = None,
        target_rom: float | None = None,
    ) -> ROMSummary:
        """Compute minimum, maximum, and estimated 2D ROM from angle measurements.

        Args:
            measurements: Sequence of `JointAngleMeasurement` items.
            joint: Canonical joint name (e.g., `"knee"`, `"shoulder"`).
            side: Anatomical side.
            min_valid_rom: Optional provisional minimum ROM from `ExerciseConfig`.
            target_rom: Optional physiotherapist-supplied ROM target (never invented).
        """
        total = len(measurements)
        valid_samples = [
            m
            for m in measurements
            if m.is_valid
            and m.angle_degrees is not None
            and math.isfinite(m.angle_degrees)
            and m.confidence >= self._min_confidence
        ]

        if not valid_samples:
            return ROMSummary(
                joint=joint,
                side=side,
                minimum_angle=None,
                maximum_angle=None,
                estimated_rom=None,
                target_rom=target_rom,
                target_achieved=None,
                incomplete_movement_detected=False,
                measurement_quality=QualityGrade.UNRELIABLE,
                confidence=0.0,
                valid_sample_count=0,
                total_sample_count=total,
                calculation_method="2d_three_point_vector_angle",
                provenance=DataProvenance.ESTIMATED_2D_CV,
            )

        angles = [float(m.angle_degrees) for m in valid_samples if m.angle_degrees is not None]
        min_angle = round(min(angles), 2)
        max_angle = round(max(angles), 2)
        estimated_rom = round(max_angle - min_angle, 2)
        avg_conf = round(
            sum(m.confidence for m in valid_samples) / len(valid_samples), 4
        )
        quality = _grade_rom_quality(
            valid_count=len(valid_samples),
            total_count=total,
            avg_confidence=avg_conf,
            min_confidence=self._min_confidence,
            min_valid_ratio=self._min_valid_ratio,
        )

        target_achieved: bool | None = None
        if target_rom is not None:
            target_achieved = estimated_rom >= target_rom

        incomplete = False
        if min_valid_rom is not None and estimated_rom < min_valid_rom:
            incomplete = True

        method = valid_samples[0].calculation_method
        return ROMSummary(
            joint=joint,
            side=side,
            minimum_angle=min_angle,
            maximum_angle=max_angle,
            estimated_rom=estimated_rom,
            target_rom=target_rom,
            target_achieved=target_achieved,
            incomplete_movement_detected=incomplete,
            measurement_quality=quality,
            confidence=avg_conf,
            valid_sample_count=len(valid_samples),
            total_sample_count=total,
            calculation_method=method,
            provenance=DataProvenance.ESTIMATED_2D_CV,
        )
