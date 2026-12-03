"""Unit tests for Phase 2D: Movement Phase Detection & Repetition Counting."""

from __future__ import annotations

import math

import pytest

from raha_ai_engine.computer_vision import (
    RepetitionCounter,
    build_pose_frame_result,
)
from raha_ai_engine.exercises import ExerciseRegistry
from raha_ai_engine.schemas.exercise import ExerciseConfig, MovementMode
from raha_ai_engine.schemas.movement import LandmarkPoint, MovementPhase

ALL_20_IDS = tuple(ExerciseRegistry().list_ids())


def _lm(name: str, x: float, y: float, visibility: float = 0.95) -> LandmarkPoint:
    return LandmarkPoint(name=name, x=x, y=y, z=0.0, visibility=visibility, presence=visibility)


def _generate_synthetic_rep_angles(
    cfg: ExerciseConfig, *, num_reps: int = 2
) -> list[tuple[float, float]]:
    """Synthesize a clean (timestamp, angle) sequence matching `cfg`'s phase ranges."""
    start_val = 0.5 * (cfg.start_phase.min_value + cfg.start_phase.max_value)
    peak_val = 0.5 * (cfg.peak_phase.min_value + cfg.peak_phase.max_value)
    # Ensure sufficient ROM for primary rule
    primary = next((r for r in cfg.joint_angle_rules if r.role == "primary"), cfg.joint_angle_rules[0])
    if abs(peak_val - start_val) < primary.min_valid_rom + 5.0:
        if peak_val >= start_val:
            peak_val = cfg.peak_phase.max_value
            start_val = cfg.start_phase.min_value
        else:
            peak_val = cfg.peak_phase.min_value
            start_val = cfg.start_phase.max_value

    rep_dur = max(cfg.quality_rules.min_rep_duration_sec + 1.0, 2.5)
    dt = rep_dur / 10.0

    samples: list[tuple[float, float]] = [(0.0, start_val), (0.2, start_val)]
    t = 0.4
    for _ in range(num_reps):
        # Smooth ramp start -> peak -> start
        for frac in (0.25, 0.5, 0.75, 1.0, 1.0, 0.75, 0.5, 0.25, 0.0, 0.0):
            angle = start_val + frac * (peak_val - start_val)
            samples.append((round(t, 3), round(angle, 2)))
            t += dt
    return samples


@pytest.mark.parametrize("exercise_id", ALL_20_IDS)
def test_all_20_exercises_synthetic_phase_and_rep_counting(exercise_id: str) -> None:
    registry = ExerciseRegistry()
    cfg = registry.get(exercise_id)
    counter = RepetitionCounter(cfg)

    if cfg.movement_mode == MovementMode.STATIC_STRETCH_HOLD:
        start_val = 0.5 * (cfg.start_phase.min_value + cfg.start_phase.max_value)
        peak_val = 0.5 * (cfg.peak_phase.min_value + cfg.peak_phase.max_value)
        phases_seen: set[MovementPhase] = set()
        t = 0.0
        for angle in [start_val, start_val] + [peak_val] * 11 + [start_val]:
            res = counter.update_angle(angle, t, confidence=0.95)
            phases_seen.add(res.phase)
            t += 1.0
        summary = counter.get_summary()
        assert MovementPhase.START in phases_seen
        assert MovementPhase.HOLDING_STRETCH in phases_seen
        assert summary.valid_repetitions == 0
        assert summary.hold_duration_sec == pytest.approx(10.0)
        return

    if cfg.movement_mode == MovementMode.ALTERNATING_BILATERAL:
        seq = _generate_synthetic_rep_angles(cfg, num_reps=2)
        for ts, angle in seq:
            counter.update_angle(angle, ts, confidence=0.95, side="left")
        offset_t = seq[-1][0] + 1.0
        for ts, angle in seq:
            counter.update_angle(angle, round(offset_t + ts, 3), confidence=0.95, side="right")
        summary = counter.get_summary()
        assert summary.left_valid_repetitions == 2
        assert summary.right_valid_repetitions == 2
        assert summary.valid_repetitions == 4
        assert summary.invalid_repetitions == 0
        return

    seq = _generate_synthetic_rep_angles(cfg, num_reps=2)
    phases_seen = set()
    for ts, angle in seq:
        res = counter.update_angle(angle, ts, confidence=0.95)
        phases_seen.add(res.phase)

    summary = counter.get_summary()
    assert MovementPhase.START in phases_seen
    assert MovementPhase.PEAK in phases_seen
    assert summary.valid_repetitions == 2
    assert summary.invalid_repetitions == 0
    assert summary.interrupted_attempts == 0


def test_hysteresis_prevents_duplicate_counting_under_boundary_noise() -> None:
    cfg = ExerciseRegistry().get("seated_knee_extension")  # start 75..110, peak 155..180, hyst 6
    counter = RepetitionCounter(cfg)

    noisy_single_rep = [
        (0.0, 90.0),
        (0.4, 112.0),   # within hysteresis of start (110+6=116) -> still START
        (0.8, 120.0),   # MOVING_TO_PEAK
        (1.2, 156.0),   # PEAK
        (1.5, 152.0),   # slight jitter near peak (155-6=149) -> stays PEAK
        (1.8, 160.0),   # still PEAK (must NOT double count)
        (2.2, 140.0),   # RETURNING
        (2.6, 100.0),   # completed 1 rep -> START
        (2.9, 113.0),   # small bounce inside hysteresis -> still START
        (3.2, 95.0),
    ]
    for ts, angle in noisy_single_rep:
        counter.update_angle(angle, ts, confidence=0.95)

    summary = counter.get_summary()
    assert summary.valid_repetitions == 1
    assert summary.invalid_repetitions == 0


def test_incomplete_rep_and_timing_rules_reject_invalid_attempts() -> None:
    cfg = ExerciseRegistry().get("seated_knee_extension")  # min_rep_duration_sec=1.5, max=12.0
    counter = RepetitionCounter(cfg)

    # 1. Incomplete rep (reaches 140 deg, never hits peak 155 deg, returns to 90 deg)
    for ts, angle in [(0.0, 90.0), (0.5, 125.0), (1.0, 140.0), (1.5, 95.0)]:
        counter.update_angle(angle, ts, confidence=0.95)
    assert counter.get_summary().valid_repetitions == 0
    assert counter.get_summary().invalid_repetitions == 1
    assert counter.get_summary().events[-1].rejection_reason == "incomplete_range_of_motion"

    # 2. Too-fast rep (duration 0.6s < min_rep_duration_sec=1.5s)
    for ts, angle in [(2.0, 90.0), (2.2, 130.0), (2.4, 165.0), (2.6, 95.0)]:
        counter.update_angle(angle, ts, confidence=0.95)
    assert counter.get_summary().valid_repetitions == 0
    assert counter.get_summary().invalid_repetitions == 2
    assert counter.get_summary().events[-1].rejection_reason == "duration_below_minimum"

    # 3. Overly long stalled rep (duration 14.0s > max_rep_duration_sec=12.0s)
    for ts, angle in [(4.0, 90.0), (5.0, 130.0), (10.0, 165.0), (18.0, 95.0)]:
        counter.update_angle(angle, ts, confidence=0.95)
    assert counter.get_summary().valid_repetitions == 0
    assert counter.get_summary().invalid_repetitions == 3
    assert counter.get_summary().events[-1].rejection_reason == "duration_exceeded_maximum"

    # 4. Valid rep with a brief pause at peak (duration 3.0s within [1.5, 12.0])
    for ts, angle in [(20.0, 90.0), (20.8, 130.0), (21.5, 168.0), (22.3, 167.0), (23.0, 95.0)]:
        counter.update_angle(angle, ts, confidence=0.95)
    assert counter.get_summary().valid_repetitions == 1


def test_missing_landmarks_low_visibility_and_interruption_recovery() -> None:
    cfg = ExerciseRegistry().get("biceps_curl")
    counter = RepetitionCounter(cfg, max_dropout_sec=1.0)

    # Start rep and move toward peak
    counter.update_angle(165.0, 0.0, confidence=0.95)
    counter.update_angle(120.0, 0.5, confidence=0.95)

    # Short transient low-visibility / NaN dropout (0.4s <= 1.0s) -> does not interrupt yet
    res_short = counter.update_angle(float("nan"), 0.9, confidence=0.95)
    assert res_short.is_frame_valid is False
    assert res_short.phase == MovementPhase.MOVING_TO_PEAK

    # Prolonged dropout (1.7s - 0.5s = 1.2s > 1.0s) -> INTERRUPTED
    res_drop = counter.update_angle(None, 1.7, confidence=0.0, is_valid=False)
    assert res_drop.phase == MovementPhase.INTERRUPTED
    assert res_drop.interrupted_attempts == 1

    # Recovery: return cleanly to start and complete a valid rep
    for ts, angle in [(2.5, 165.0), (3.0, 110.0), (3.6, 55.0), (4.2, 120.0), (4.8, 165.0)]:
        counter.update_angle(angle, ts, confidence=0.95)

    summary = counter.get_summary()
    assert summary.interrupted_attempts == 1
    assert summary.valid_repetitions == 1
    assert summary.invalid_repetitions == 1


def test_left_and_right_pose_frame_processing_and_clinician_override() -> None:
    registry = ExerciseRegistry()
    # Customize provisional peak threshold cleanly via clinician override
    cfg = registry.get_with_overrides(
        "seated_knee_extension",
        overrides={"peak_phase": {"min_value": 150.0, "max_value": 180.0}},
    )
    assert cfg.thresholds_are_provisional is False

    left_counter = RepetitionCounter(cfg, side="left")

    def _make_knee_frame(knee_angle_deg: float, ts: float) -> object:
        # Hip at (0.5, 0.4), knee at (0.5, 0.6); place ankle at exact angle from knee->hip
        rad = math.radians(knee_angle_deg)
        # Vector knee->hip is (0, -1). Rotate by rad to get knee->ankle.
        ax = 0.5 + 0.2 * math.sin(rad)
        ay = 0.6 - 0.2 * math.cos(rad)
        landmarks = {
            "left_hip": _lm("left_hip", 0.5, 0.4),
            "left_knee": _lm("left_knee", 0.5, 0.6),
            "left_ankle": _lm("left_ankle", ax, ay),
            "left_shoulder": _lm("left_shoulder", 0.5, 0.2),
        }
        return build_pose_frame_result(landmarks, frame_index=int(ts * 10), timestamp_sec=ts)

    for ts, deg in [(0.0, 90.0), (0.6, 125.0), (1.2, 160.0), (1.8, 120.0), (2.4, 90.0)]:
        frame = _make_knee_frame(deg, ts)
        res = left_counter.process_pose_frame(frame)  # type: ignore[arg-type]
        assert res.thresholds_are_provisional is False

    summary = left_counter.get_summary()
    assert summary.valid_repetitions == 1
    assert summary.left_valid_repetitions == 1
    assert summary.right_valid_repetitions is None
