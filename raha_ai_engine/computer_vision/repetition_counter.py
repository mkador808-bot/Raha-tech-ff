"""Reusable configuration-driven movement phase detector and repetition counter.

Supports:
- Start, Moving-to-Peak, Peak, Returning, Completed, Holding-Stretch, and
  Interrupted movement phases driven strictly by `ExerciseConfig`.
- Automatic repetition counting with hysteresis and configurable min/max timing
  rules to prevent duplicate counting and noise spikes.
- Alternating bilateral counting (e.g., Seated Marching) and static stretch hold
  duration tracking (e.g., Seated Hamstring Stretch, Standing Calf Stretch).
- Left and right side variations via `JointAngleCalculator`.
- Safe handling of missing landmarks, low visibility, invalid frames, and
  interrupted movements.

Scope Note (Phase 2D):
- Performs phase tracking and repetition/hold counting ONLY. Does NOT perform
  movement quality scoring or real-time coaching feedback.
- Built-in thresholds come from provisional `ExerciseConfig` values and remain
  configurable per patient.
"""

from __future__ import annotations

import math
from typing import Literal

from pydantic import BaseModel, Field

from raha_ai_engine.computer_vision.joint_angle_calculator import (
    JOINT_LANDMARK_TRIPLETS,
    JointAngleCalculator,
    JointSide,
    SupportedJointName,
)
from raha_ai_engine.schemas.exercise import ExerciseConfig, JointAngleRule, MovementMode
from raha_ai_engine.schemas.movement import (
    MovementPhase,
    PoseFrameResult,
    RepetitionEvent,
    RepetitionSummary,
)


class PhaseUpdateResult(BaseModel):
    """Per-frame state output from `RepetitionCounter`."""

    exercise_id: str
    side: Literal["left", "right", "bilateral"]
    phase: MovementPhase
    timestamp_sec: float = Field(..., ge=0.0)
    angle_degrees: float | None = None
    is_frame_valid: bool = False
    rep_completed_this_frame: bool = False
    valid_repetitions: int = 0
    invalid_repetitions: int = 0
    interrupted_attempts: int = 0
    hold_duration_sec: float | None = None
    last_event: RepetitionEvent | None = None
    thresholds_are_provisional: bool = True


def _get_primary_joint_rule(config: ExerciseConfig) -> JointAngleRule:
    for rule in config.joint_angle_rules:
        if rule.role == "primary":
            return rule
    return config.joint_angle_rules[0]


def _is_angle_increasing_to_peak(config: ExerciseConfig) -> bool:
    """Return True if the primary metric increases from start toward peak."""
    if config.movement_mode in {
        MovementMode.REPETITION_ANGLE_INCREASE,
        MovementMode.VERTICAL_ELEVATION,
    }:
        return True
    if config.movement_mode in {
        MovementMode.REPETITION_ANGLE_DECREASE,
        MovementMode.ALTERNATING_BILATERAL,
    }:
        return False
    # For STATIC_STRETCH_HOLD, infer direction from start vs peak phase midpoints
    start_mid = 0.5 * (config.start_phase.min_value + config.start_phase.max_value)
    peak_mid = 0.5 * (config.peak_phase.min_value + config.peak_phase.max_value)
    return peak_mid >= start_mid


class _SingleSidePhaseTracker:
    """Internal state machine tracking Start -> Peak -> Return for one side."""

    def __init__(
        self,
        config: ExerciseConfig,
        *,
        side: Literal["left", "right", "bilateral"],
        max_dropout_sec: float = 1.5,
        min_inter_rep_interval_sec: float = 0.25,
    ) -> None:
        self._config = config
        self._side = side
        self._primary_rule = _get_primary_joint_rule(config)
        self._increasing = _is_angle_increasing_to_peak(config)
        self._is_static_stretch = config.movement_mode == MovementMode.STATIC_STRETCH_HOLD
        self._hysteresis = config.repetition_hysteresis_degrees
        self._max_dropout_sec = max_dropout_sec
        self._min_inter_rep_interval_sec = min_inter_rep_interval_sec

        self.phase: MovementPhase = MovementPhase.IDLE
        self.events: list[RepetitionEvent] = []
        self.valid_repetitions: int = 0
        self.invalid_repetitions: int = 0
        self.interrupted_attempts: int = 0
        self.hold_duration_sec: float = 0.0

        # Active attempt state
        self._attempt_counter: int = 0
        self._attempt_start_time: float | None = None
        self._attempt_start_angle: float | None = None
        self._attempt_peak_time: float | None = None
        self._attempt_peak_angle: float | None = None
        self._attempt_confidences: list[float] = []
        self._last_valid_time: float | None = None
        self._last_completed_time: float | None = None
        self._stretch_last_time: float | None = None

    def reset(self) -> None:
        self.phase = MovementPhase.IDLE
        self.events.clear()
        self.valid_repetitions = 0
        self.invalid_repetitions = 0
        self.interrupted_attempts = 0
        self.hold_duration_sec = 0.0
        self._attempt_counter = 0
        self._clear_active_attempt()
        self._last_valid_time = None
        self._last_completed_time = None
        self._stretch_last_time = None

    def _clear_active_attempt(self) -> None:
        self._attempt_start_time = None
        self._attempt_start_angle = None
        self._attempt_peak_time = None
        self._attempt_peak_angle = None
        self._attempt_confidences.clear()

    def _in_core_start_zone(self, angle: float) -> bool:
        s = self._config.start_phase
        return s.min_value <= angle <= s.max_value

    def _in_start_zone(self, angle: float) -> bool:
        s = self._config.start_phase
        return (s.min_value - self._hysteresis) <= angle <= (s.max_value + self._hysteresis)

    def _in_return_zone(self, angle: float) -> bool:
        r = self._config.return_phase
        if self._increasing:
            return angle <= r.max_value
        return angle >= r.min_value

    def _left_start_toward_peak(self, angle: float) -> bool:
        s = self._config.start_phase
        if self._increasing:
            return angle > (s.max_value + self._hysteresis)
        return angle < (s.min_value - self._hysteresis)

    def _in_peak_zone(self, angle: float) -> bool:
        p = self._config.peak_phase
        if self._increasing:
            return angle >= p.min_value
        return angle <= p.max_value

    def _left_peak_toward_return(self, angle: float) -> bool:
        p = self._config.peak_phase
        if self._increasing:
            return angle < (p.min_value - self._hysteresis)
        return angle > (p.max_value + self._hysteresis)

    def _update_peak_extremum(self, angle: float, timestamp_sec: float) -> None:
        if self._attempt_peak_angle is None:
            self._attempt_peak_angle = angle
            self._attempt_peak_time = timestamp_sec
            return
        if self._increasing and angle > self._attempt_peak_angle:
            self._attempt_peak_angle = angle
            self._attempt_peak_time = timestamp_sec
        elif not self._increasing and angle < self._attempt_peak_angle:
            self._attempt_peak_angle = angle
            self._attempt_peak_time = timestamp_sec

    def _record_event(
        self,
        *,
        end_time_sec: float,
        is_valid: bool,
        rejection_reason: str | None = None,
    ) -> RepetitionEvent:
        self._attempt_counter += 1
        start_time = (
            self._attempt_start_time
            if self._attempt_start_time is not None
            else end_time_sec
        )
        duration = max(0.0, round(end_time_sec - start_time, 4))
        rom: float | None = None
        if self._attempt_start_angle is not None and self._attempt_peak_angle is not None:
            rom = round(abs(self._attempt_peak_angle - self._attempt_start_angle), 2)
        avg_conf = (
            round(sum(self._attempt_confidences) / len(self._attempt_confidences), 4)
            if self._attempt_confidences
            else 0.0
        )
        event = RepetitionEvent(
            rep_index=self._attempt_counter,
            side=self._side,
            start_time_sec=start_time,
            peak_time_sec=self._attempt_peak_time,
            end_time_sec=end_time_sec,
            duration_sec=duration,
            start_angle=self._attempt_start_angle,
            peak_angle=self._attempt_peak_angle,
            estimated_rom=rom,
            is_valid=is_valid,
            rejection_reason=rejection_reason,
            average_confidence=avg_conf,
        )
        self.events.append(event)
        if is_valid:
            self.valid_repetitions += 1
            self._last_completed_time = end_time_sec
        else:
            self.invalid_repetitions += 1
        return event

    def _handle_invalid_sample(self, timestamp_sec: float) -> PhaseUpdateResult:
        in_active_movement = self.phase in {
            MovementPhase.MOVING_TO_PEAK,
            MovementPhase.PEAK,
            MovementPhase.RETURNING,
            MovementPhase.HOLDING_STRETCH,
        }
        last_event: RepetitionEvent | None = None
        if (
            in_active_movement
            and self._last_valid_time is not None
            and (timestamp_sec - self._last_valid_time) > self._max_dropout_sec
        ):
            self.interrupted_attempts += 1
            if not self._is_static_stretch:
                last_event = self._record_event(
                    end_time_sec=timestamp_sec,
                    is_valid=False,
                    rejection_reason="interrupted_tracking_loss",
                )
            self._clear_active_attempt()
            self._stretch_last_time = None
            self.phase = MovementPhase.INTERRUPTED

        return PhaseUpdateResult(
            exercise_id=self._config.exercise_id,
            side=self._side,
            phase=self.phase,
            timestamp_sec=timestamp_sec,
            angle_degrees=None,
            is_frame_valid=False,
            rep_completed_this_frame=False,
            valid_repetitions=self.valid_repetitions,
            invalid_repetitions=self.invalid_repetitions,
            interrupted_attempts=self.interrupted_attempts,
            hold_duration_sec=round(self.hold_duration_sec, 3) if self._is_static_stretch else None,
            last_event=last_event,
            thresholds_are_provisional=self._config.thresholds_are_provisional,
        )

    def _update_static_stretch(
        self, angle: float, timestamp_sec: float
    ) -> PhaseUpdateResult:
        if self._in_peak_zone(angle):
            if self.phase == MovementPhase.HOLDING_STRETCH and self._stretch_last_time is not None:
                delta = max(0.0, timestamp_sec - self._stretch_last_time)
                self.hold_duration_sec += delta
            self.phase = MovementPhase.HOLDING_STRETCH
            self._stretch_last_time = timestamp_sec
        elif self._in_start_zone(angle):
            self.phase = MovementPhase.START
            self._stretch_last_time = None
        else:
            if self.phase == MovementPhase.HOLDING_STRETCH and not self._left_peak_toward_return(angle):
                # Hysteresis band: stay in HOLDING_STRETCH until clearly exiting
                if self._stretch_last_time is not None:
                    self.hold_duration_sec += max(0.0, timestamp_sec - self._stretch_last_time)
                self._stretch_last_time = timestamp_sec
            else:
                self.phase = (
                    MovementPhase.RETURNING
                    if self.phase == MovementPhase.HOLDING_STRETCH
                    else MovementPhase.MOVING_TO_PEAK
                )
                self._stretch_last_time = None

        return PhaseUpdateResult(
            exercise_id=self._config.exercise_id,
            side=self._side,
            phase=self.phase,
            timestamp_sec=timestamp_sec,
            angle_degrees=angle,
            is_frame_valid=True,
            rep_completed_this_frame=False,
            valid_repetitions=0,
            invalid_repetitions=0,
            interrupted_attempts=self.interrupted_attempts,
            hold_duration_sec=round(self.hold_duration_sec, 3),
            last_event=None,
            thresholds_are_provisional=self._config.thresholds_are_provisional,
        )

    def update(
        self,
        angle_degrees: float | None,
        timestamp_sec: float,
        *,
        confidence: float = 1.0,
        is_valid: bool = True,
    ) -> PhaseUpdateResult:
        """Advance the state machine by one sample."""
        sample_ok = (
            is_valid
            and angle_degrees is not None
            and math.isfinite(angle_degrees)
            and math.isfinite(confidence)
            and confidence >= self._config.confidence_requirements
        )
        if not sample_ok:
            return self._handle_invalid_sample(timestamp_sec)

        assert angle_degrees is not None
        self._last_valid_time = timestamp_sec

        if self._is_static_stretch:
            return self._update_static_stretch(angle_degrees, timestamp_sec)

        rep_completed = False
        last_event: RepetitionEvent | None = None

        if self.phase in {MovementPhase.IDLE, MovementPhase.INTERRUPTED, MovementPhase.COMPLETED}:
            if self._in_start_zone(angle_degrees):
                self.phase = MovementPhase.START
                self._attempt_start_angle = angle_degrees
                self._attempt_start_time = timestamp_sec

        elif self.phase == MovementPhase.START:
            if self._left_start_toward_peak(angle_degrees):
                self.phase = MovementPhase.MOVING_TO_PEAK
                if self._attempt_start_time is None:
                    self._attempt_start_time = timestamp_sec
                if self._attempt_start_angle is None:
                    self._attempt_start_angle = angle_degrees
                self._attempt_peak_angle = angle_degrees
                self._attempt_peak_time = timestamp_sec
                self._attempt_confidences = [confidence]
                if self._in_peak_zone(angle_degrees):
                    self.phase = MovementPhase.PEAK
            elif self._in_core_start_zone(angle_degrees):
                # Keep the resting start extremum and latest resting timestamp
                # so movement initiation through the exit hysteresis band does
                # not shrink measured ROM or duration.
                if self._attempt_start_angle is None:
                    self._attempt_start_angle = angle_degrees
                    self._attempt_start_time = timestamp_sec
                elif (self._increasing and angle_degrees <= self._attempt_start_angle) or (
                    not self._increasing and angle_degrees >= self._attempt_start_angle
                ):
                    self._attempt_start_angle = angle_degrees
                    self._attempt_start_time = timestamp_sec

        elif self.phase == MovementPhase.MOVING_TO_PEAK:
            self._attempt_confidences.append(confidence)
            self._update_peak_extremum(angle_degrees, timestamp_sec)
            if self._in_peak_zone(angle_degrees):
                self.phase = MovementPhase.PEAK
            elif self._in_return_zone(angle_degrees):
                # Returned to start without ever reaching peak -> incomplete rep
                last_event = self._record_event(
                    end_time_sec=timestamp_sec,
                    is_valid=False,
                    rejection_reason="incomplete_range_of_motion",
                )
                self._clear_active_attempt()
                self.phase = MovementPhase.START
                self._attempt_start_angle = angle_degrees
                self._attempt_start_time = timestamp_sec

        elif self.phase == MovementPhase.PEAK:
            self._attempt_confidences.append(confidence)
            self._update_peak_extremum(angle_degrees, timestamp_sec)
            if self._in_return_zone(angle_degrees):
                last_event, rep_completed = self._finalize_completed_return(
                    angle_degrees, timestamp_sec
                )
            elif self._left_peak_toward_return(angle_degrees):
                self.phase = MovementPhase.RETURNING

        elif self.phase == MovementPhase.RETURNING:
            self._attempt_confidences.append(confidence)
            if self._in_return_zone(angle_degrees):
                last_event, rep_completed = self._finalize_completed_return(
                    angle_degrees, timestamp_sec
                )

        return PhaseUpdateResult(
            exercise_id=self._config.exercise_id,
            side=self._side,
            phase=self.phase,
            timestamp_sec=timestamp_sec,
            angle_degrees=angle_degrees,
            is_frame_valid=True,
            rep_completed_this_frame=rep_completed,
            valid_repetitions=self.valid_repetitions,
            invalid_repetitions=self.invalid_repetitions,
            interrupted_attempts=self.interrupted_attempts,
            hold_duration_sec=None,
            last_event=last_event,
            thresholds_are_provisional=self._config.thresholds_are_provisional,
        )

    def _finalize_completed_return(
        self, angle_degrees: float, timestamp_sec: float
    ) -> tuple[RepetitionEvent, bool]:
        start_time = (
            self._attempt_start_time
            if self._attempt_start_time is not None
            else timestamp_sec
        )
        duration = max(0.0, timestamp_sec - start_time)
        rom = (
            abs(self._attempt_peak_angle - self._attempt_start_angle)
            if self._attempt_peak_angle is not None and self._attempt_start_angle is not None
            else 0.0
        )

        rejection_reason: str | None = None
        if (
            self._last_completed_time is not None
            and (timestamp_sec - self._last_completed_time) < self._min_inter_rep_interval_sec
        ):
            rejection_reason = "duplicate_rep_cooldown"
        elif duration < self._config.quality_rules.min_rep_duration_sec:
            rejection_reason = "duration_below_minimum"
        elif duration > self._config.quality_rules.max_rep_duration_sec:
            rejection_reason = "duration_exceeded_maximum"
        elif rom < self._primary_rule.min_valid_rom:
            rejection_reason = "rom_below_minimum"

        is_valid = rejection_reason is None
        event = self._record_event(
            end_time_sec=timestamp_sec,
            is_valid=is_valid,
            rejection_reason=rejection_reason,
        )
        self._clear_active_attempt()
        self.phase = MovementPhase.START
        self._attempt_start_angle = angle_degrees
        self._attempt_start_time = timestamp_sec
        return event, is_valid


class RepetitionCounter:
    """Configuration-driven repetition counter supporting all 20 exercises.

    Supports single-side exercises (left or right), alternating bilateral
    exercises (`seated_marching`), and static stretch hold duration tracking
    (`seated_hamstring_stretch`, `standing_calf_stretch`).
    """

    def __init__(
        self,
        config: ExerciseConfig,
        *,
        side: JointSide = "right",
        max_dropout_sec: float = 1.5,
        min_inter_rep_interval_sec: float = 0.25,
        angle_calculator: JointAngleCalculator | None = None,
    ) -> None:
        self._config = config.model_copy(deep=True)
        self._side: JointSide = side
        self._is_alternating = (
            self._config.movement_mode == MovementMode.ALTERNATING_BILATERAL
        )
        self._angle_calculator = angle_calculator or JointAngleCalculator(
            min_visibility=self._config.confidence_requirements
        )

        if self._is_alternating:
            self._left_tracker = _SingleSidePhaseTracker(
                self._config,
                side="left",
                max_dropout_sec=max_dropout_sec,
                min_inter_rep_interval_sec=min_inter_rep_interval_sec,
            )
            self._right_tracker = _SingleSidePhaseTracker(
                self._config,
                side="right",
                max_dropout_sec=max_dropout_sec,
                min_inter_rep_interval_sec=min_inter_rep_interval_sec,
            )
            self._primary_tracker = self._right_tracker
        else:
            self._primary_tracker = _SingleSidePhaseTracker(
                self._config,
                side=side,
                max_dropout_sec=max_dropout_sec,
                min_inter_rep_interval_sec=min_inter_rep_interval_sec,
            )
            self._left_tracker = None
            self._right_tracker = None

    @property
    def config(self) -> ExerciseConfig:
        return self._config

    @property
    def side(self) -> JointSide:
        return self._side

    @property
    def current_phase(self) -> MovementPhase:
        return self._primary_tracker.phase

    def reset(self) -> None:
        """Reset all internal phase and repetition counters."""
        if self._is_alternating:
            assert self._left_tracker is not None and self._right_tracker is not None
            self._left_tracker.reset()
            self._right_tracker.reset()
        else:
            self._primary_tracker.reset()

    def update_angle(
        self,
        angle_degrees: float | None,
        timestamp_sec: float,
        *,
        confidence: float = 1.0,
        is_valid: bool = True,
        side: JointSide | None = None,
    ) -> PhaseUpdateResult:
        """Update the counter directly from a single joint angle sample."""
        if self._is_alternating:
            assert self._left_tracker is not None and self._right_tracker is not None
            target_side = side or self._side
            tracker = self._left_tracker if target_side == "left" else self._right_tracker
            return tracker.update(
                angle_degrees,
                timestamp_sec,
                confidence=confidence,
                is_valid=is_valid,
            )
        return self._primary_tracker.update(
            angle_degrees,
            timestamp_sec,
            confidence=confidence,
            is_valid=is_valid,
        )

    def process_pose_frame(
        self,
        frame_result: PoseFrameResult,
        *,
        side: JointSide | None = None,
        image_width: int | None = None,
        image_height: int | None = None,
    ) -> PhaseUpdateResult:
        """Compute the exercise's primary joint angle from `PoseFrameResult` and advance state."""
        primary_joint = _get_primary_joint_rule(self._config).joint_name
        if primary_joint not in {"shoulder", "elbow", "hip", "knee", "ankle"}:
            raise ValueError(
                f"Primary joint '{primary_joint}' in exercise '{self._config.exercise_id}' "
                "is not supported by JointAngleCalculator."
            )
        joint_key: SupportedJointName = primary_joint  # type: ignore[assignment]

        if not frame_result.detected or not frame_result.landmarks:
            if self._is_alternating:
                assert self._left_tracker is not None and self._right_tracker is not None
                self._left_tracker.update(None, frame_result.timestamp_sec, confidence=0.0, is_valid=False)
                return self._right_tracker.update(
                    None, frame_result.timestamp_sec, confidence=0.0, is_valid=False
                )
            return self._primary_tracker.update(
                None, frame_result.timestamp_sec, confidence=0.0, is_valid=False
            )

        if self._is_alternating:
            assert self._left_tracker is not None and self._right_tracker is not None
            left_m = self._angle_calculator.calculate_joint_angle(
                frame_result.landmarks,
                joint=joint_key,
                side="left",
                timestamp_sec=frame_result.timestamp_sec,
                image_width=image_width,
                image_height=image_height,
            )
            right_m = self._angle_calculator.calculate_joint_angle(
                frame_result.landmarks,
                joint=joint_key,
                side="right",
                timestamp_sec=frame_result.timestamp_sec,
                image_width=image_width,
                image_height=image_height,
            )
            left_res = self._left_tracker.update(
                left_m.angle_degrees,
                frame_result.timestamp_sec,
                confidence=left_m.confidence,
                is_valid=left_m.is_valid,
            )
            right_res = self._right_tracker.update(
                right_m.angle_degrees,
                frame_result.timestamp_sec,
                confidence=right_m.confidence,
                is_valid=right_m.is_valid,
            )
            combined_valid = left_res.valid_repetitions + right_res.valid_repetitions
            combined_invalid = left_res.invalid_repetitions + right_res.invalid_repetitions
            combined_interrupted = (
                left_res.interrupted_attempts + right_res.interrupted_attempts
            )
            active_phase = (
                left_res.phase
                if left_res.phase != MovementPhase.START
                else right_res.phase
            )
            return PhaseUpdateResult(
                exercise_id=self._config.exercise_id,
                side="bilateral",
                phase=active_phase,
                timestamp_sec=frame_result.timestamp_sec,
                angle_degrees=left_res.angle_degrees
                if left_res.rep_completed_this_frame
                else right_res.angle_degrees,
                is_frame_valid=left_res.is_frame_valid or right_res.is_frame_valid,
                rep_completed_this_frame=(
                    left_res.rep_completed_this_frame or right_res.rep_completed_this_frame
                ),
                valid_repetitions=combined_valid,
                invalid_repetitions=combined_invalid,
                interrupted_attempts=combined_interrupted,
                hold_duration_sec=None,
                last_event=left_res.last_event or right_res.last_event,
                thresholds_are_provisional=self._config.thresholds_are_provisional,
            )

        target_side: JointSide = side or self._side
        measurement = self._angle_calculator.calculate_joint_angle(
            frame_result.landmarks,
            joint=joint_key,
            side=target_side,
            timestamp_sec=frame_result.timestamp_sec,
            image_width=image_width,
            image_height=image_height,
        )
        return self._primary_tracker.update(
            measurement.angle_degrees,
            frame_result.timestamp_sec,
            confidence=measurement.confidence,
            is_valid=measurement.is_valid,
        )

    def get_summary(self) -> RepetitionSummary:
        """Return aggregated repetition or static-stretch hold statistics."""
        if self._is_alternating:
            assert self._left_tracker is not None and self._right_tracker is not None
            events = sorted(
                [*self._left_tracker.events, *self._right_tracker.events],
                key=lambda e: e.end_time_sec,
            )
            valid = (
                self._left_tracker.valid_repetitions
                + self._right_tracker.valid_repetitions
            )
            invalid = (
                self._left_tracker.invalid_repetitions
                + self._right_tracker.invalid_repetitions
            )
            interrupted = (
                self._left_tracker.interrupted_attempts
                + self._right_tracker.interrupted_attempts
            )
            return RepetitionSummary(
                total_attempts=len(events),
                valid_repetitions=valid,
                invalid_repetitions=invalid,
                interrupted_attempts=interrupted,
                left_valid_repetitions=self._left_tracker.valid_repetitions,
                right_valid_repetitions=self._right_tracker.valid_repetitions,
                hold_duration_sec=None,
                events=events,
            )

        is_stretch = self._config.movement_mode == MovementMode.STATIC_STRETCH_HOLD
        return RepetitionSummary(
            total_attempts=len(self._primary_tracker.events),
            valid_repetitions=self._primary_tracker.valid_repetitions,
            invalid_repetitions=self._primary_tracker.invalid_repetitions,
            interrupted_attempts=self._primary_tracker.interrupted_attempts,
            left_valid_repetitions=(
                self._primary_tracker.valid_repetitions if self._side == "left" else None
            ),
            right_valid_repetitions=(
                self._primary_tracker.valid_repetitions if self._side == "right" else None
            ),
            hold_duration_sec=(
                round(self._primary_tracker.hold_duration_sec, 3) if is_stretch else None
            ),
            events=list(self._primary_tracker.events),
        )
