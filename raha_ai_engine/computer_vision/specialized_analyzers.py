"""Dedicated Biomechanical Analyzers for Three Core Physiotherapy Exercises.

Reuses the existing MediaPipe 33-landmark `PoseFrameResult` and 2D three-point angle
calculator (`compute_three_point_angle_2d`) without duplicating the CV engine.

Supported exercises:
1. `wall_push_ups` (`WALL_PUSHUPS`) — Side profile: elbow flexion + back alignment.
2. `shoulder_abduction` (`SHOULDER_ABDUCTION`) — Front view: bilateral shoulder + elbow.
3. `standing_march` (`STANDING_MARCH`) — Front / 45-degree view: alternating L/R hip flexion.

Clinical Safety & Provenance Notice:
- All thresholds are provisional defaults until validated by a qualified physiotherapist.
- All outputs are 2D CV approximations (`ESTIMATED_2D_CV`) and NOT clinical diagnoses.
- Low-confidence / occluded landmarks NEVER trigger confirmed movement errors or rep counts.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Literal

from raha_ai_engine.computer_vision.joint_angle_calculator import compute_three_point_angle_2d
from raha_ai_engine.schemas.common import DataProvenance, SeverityLevel, WarningItem
from raha_ai_engine.schemas.movement import LandmarkPoint, PoseFrameResult

SpecializedPhase = Literal["START", "MOVING", "PEAK", "RETURN", "COMPLETED"]

DEFAULT_EMA_ALPHA = 0.35
DEFAULT_VISIBILITY_THRESHOLD = 0.65
DEFAULT_PEAK_CONFIRM_FRAMES = 2  # Never count a rep from a single noisy frame
DEFAULT_DROPOUT_RESET_SEC = 1.5

OVERLAY_LANDMARK_NAMES: tuple[str, ...] = (
    "left_shoulder",
    "right_shoulder",
    "left_elbow",
    "right_elbow",
    "left_wrist",
    "right_wrist",
    "left_hip",
    "right_hip",
    "left_knee",
    "right_knee",
    "left_ankle",
    "right_ankle",
)

EXERCISE_ID_ALIASES: dict[str, str] = {
    "wall_pushups": "wall_push_ups",
    "wall_push_ups": "wall_push_ups",
    "shoulder_abduction": "shoulder_abduction",
    "standing_march": "standing_march",
    "elbow_extension": "elbow_extension",
}


def normalize_specialized_exercise_id(exercise_id: str) -> str | None:
    """Resolve canonical or uppercase exercise IDs to one of the 3 specialized analyzers."""
    return EXERCISE_ID_ALIASES.get(str(exercise_id or "").strip().lower())


def calculate_angle(
    a: LandmarkPoint | tuple[float, float] | None,
    b: LandmarkPoint | tuple[float, float] | None,
    c: LandmarkPoint | tuple[float, float] | None,
    *,
    image_width: int | None = None,
    image_height: int | None = None,
) -> float | None:
    """Reusable angle calculation returning degrees in [0.0, 180.0], or None if invalid."""
    if a is None or b is None or c is None:
        return None

    def _to_xy(pt: LandmarkPoint | tuple[float, float]) -> tuple[float, float] | None:
        if isinstance(pt, LandmarkPoint):
            x, y = pt.x, pt.y
        else:
            x, y = pt[0], pt[1]
        if not (math.isfinite(x) and math.isfinite(y)):
            return None
        if image_width and image_height and image_width > 0 and image_height > 0:
            return (x * float(image_width), y * float(image_height))
        return (x, y)

    pa, pb, pc = _to_xy(a), _to_xy(b), _to_xy(c)
    if pa is None or pb is None or pc is None:
        return None
    return compute_three_point_angle_2d(pa, pb, pc)


# Explicit camelCase alias requested by specification
calculateAngle = calculate_angle


class _AngleEMASmoother:
    """Causal Exponential Moving Average smoother for scalar joint angles (alpha=0.35)."""

    def __init__(self, alpha: float = DEFAULT_EMA_ALPHA) -> None:
        self._alpha = alpha
        self._values: dict[str, float] = {}

    def update(self, key: str, value: float | None) -> float | None:
        if value is None or not math.isfinite(value):
            return None
        prev = self._values.get(key)
        smoothed = value if prev is None else (self._alpha * value + (1.0 - self._alpha) * prev)
        rounded = round(smoothed, 2)
        self._values[key] = rounded
        return rounded

    def reset(self) -> None:
        self._values.clear()


@dataclass
class SpecializedFrameOutput:
    """Per-frame biomechanical result returned by a specialized exercise analyzer."""

    phase: SpecializedPhase = "START"
    is_frame_valid: bool = False
    tracking_confidence: float = 0.0
    joint_angles: dict[str, float] = field(default_factory=dict)
    target_ranges: dict[str, dict[str, float]] = field(default_factory=dict)
    primary_angle_deg: float | None = None
    primary_joint_name: str = ""
    valid_repetitions: int = 0
    invalid_repetitions: int = 0
    total_repetitions: int = 0
    left_repetitions: int | None = None
    right_repetitions: int | None = None
    rep_completed_this_frame: bool = False
    form_score: float = 100.0
    form_breakdown: dict[str, float] = field(default_factory=dict)
    warnings: list[WarningItem] = field(default_factory=list)
    feedback_messages: list[str] = field(default_factory=list)
    has_technique_warning: bool = False
    overlay_landmarks: dict[str, dict[str, float]] = field(default_factory=dict)
    selected_side: str = "bilateral"
    last_transition_reason: str | None = None
    rejection_reason: str | None = None
    diagnostics_extra: dict[str, Any] = field(default_factory=dict)


def extract_overlay_landmarks(
    landmarks: dict[str, LandmarkPoint],
) -> dict[str, dict[str, float]]:
    """Project core MediaPipe skeleton landmarks for lightweight browser canvas overlay."""
    out: dict[str, dict[str, float]] = {}
    for name in OVERLAY_LANDMARK_NAMES:
        lm = landmarks.get(name)
        if lm is not None and math.isfinite(lm.x) and math.isfinite(lm.y) and math.isfinite(lm.visibility):
            out[name] = {
                "x": round(float(lm.x), 4),
                "y": round(float(lm.y), 4),
                "visibility": round(float(lm.visibility), 3),
            }
    return out


class BaseSpecializedAnalyzer:
    """Shared state, EMA smoothing, form scoring, and dropout handling for specialized exercises."""

    exercise_id: str = ""
    primary_joint_name: str = ""

    def __init__(
        self,
        *,
        visibility_threshold: float = DEFAULT_VISIBILITY_THRESHOLD,
        ema_alpha: float = DEFAULT_EMA_ALPHA,
        hysteresis_deg: float = 6.0,
        min_rep_duration_sec: float = 1.0,
        clinician_target_rom: float | None = None,
    ) -> None:
        self._vis_thresh = visibility_threshold
        self._smoother = _AngleEMASmoother(alpha=ema_alpha)
        self._hysteresis = hysteresis_deg
        self._min_rep_duration = min_rep_duration_sec
        self._clinician_target_rom = clinician_target_rom

        self._phase: SpecializedPhase = "START"
        self._valid_reps = 0
        self._invalid_reps = 0
        self._rep_start_ts: float | None = None
        self._peak_reached = False
        self._peak_confirm_count = 0
        self._rep_had_warning = False
        self._last_valid_ts: float | None = None

        # Form-score running accumulators
        self._total_valid_frames = 0
        self._alignment_ok_frames = 0
        self._rom_scores: list[float] = []
        self._angle_deltas: list[float] = []
        self._prev_primary_angle: float | None = None
        self._all_warning_codes: list[str] = []
        self._last_form_score: float = 100.0
        self._last_transition_reason: str = "Initialized in START"
        self._last_rejection_reason: str | None = None

    def _lm_reliable(self, landmarks: dict[str, LandmarkPoint], name: str) -> LandmarkPoint | None:
        lm = landmarks.get(name)
        if lm is None:
            return None
        if not (math.isfinite(lm.x) and math.isfinite(lm.y) and math.isfinite(lm.visibility)):
            return None
        if lm.visibility < self._vis_thresh:
            return None
        return lm

    def _handle_dropout(
        self,
        ts: float,
        overlay: dict[str, dict[str, float]],
        conf: float,
        target_ranges: dict[str, dict[str, float]],
        reason: str = "Key landmarks below visibility threshold",
    ) -> SpecializedFrameOutput:
        if self._last_valid_ts is not None and (ts - self._last_valid_ts) > DEFAULT_DROPOUT_RESET_SEC:
            self._phase = "START"
            self._peak_reached = False
            self._peak_confirm_count = 0
            self._rep_start_ts = None
            self._smoother.reset()
            self._last_transition_reason = f"Reset to START after >{DEFAULT_DROPOUT_RESET_SEC}s landmark dropout"
        self._last_rejection_reason = reason
        return SpecializedFrameOutput(
            phase=self._phase,
            is_frame_valid=False,
            tracking_confidence=round(conf, 3),
            target_ranges=target_ranges,
            primary_joint_name=self.primary_joint_name,
            valid_repetitions=self._valid_reps,
            invalid_repetitions=self._invalid_reps,
            total_repetitions=self._valid_reps + self._invalid_reps,
            form_score=self._last_form_score,
            form_breakdown=self._compute_form_breakdown(),
            warnings=[
                WarningItem(
                    code="UNRELIABLE_LANDMARKS",
                    message="Key body landmarks are not clearly visible. Adjust camera framing or lighting.",
                    severity=SeverityLevel.MODERATE,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            ],
            feedback_messages=["Step fully into frame so all required joints are visible."],
            has_technique_warning=False,  # Low-confidence is never a confirmed movement error
            overlay_landmarks=overlay,
            selected_side=getattr(self, "_selected_arm", getattr(self, "_active_leg", "bilateral")) or "bilateral",
            last_transition_reason=self._last_transition_reason,
            rejection_reason=reason,
        )

    def _record_smoothness(self, primary_angle: float | None) -> None:
        if primary_angle is not None:
            if self._prev_primary_angle is not None:
                self._angle_deltas.append(abs(primary_angle - self._prev_primary_angle))
            self._prev_primary_angle = primary_angle

    def _compute_form_breakdown(self) -> dict[str, float]:
        alignment = (
            round(100.0 * self._alignment_ok_frames / self._total_valid_frames, 1)
            if self._total_valid_frames > 0
            else 100.0
        )
        rom = (
            round(sum(self._rom_scores) / len(self._rom_scores), 1)
            if self._rom_scores
            else 100.0
        )
        if self._angle_deltas:
            avg_delta = sum(self._angle_deltas[-30:]) / min(30, len(self._angle_deltas))
            # Penalize jerky frame-to-frame jumps > 18 deg
            smoothness = round(max(0.0, min(100.0, 100.0 - max(0.0, avg_delta - 12.0) * 3.0)), 1)
        else:
            smoothness = 100.0
        total_reps = self._valid_reps + self._invalid_reps
        consistency = round(100.0 * self._valid_reps / total_reps, 1) if total_reps > 0 else 100.0

        weighted = round(
            alignment * 0.30 + rom * 0.30 + smoothness * 0.20 + consistency * 0.20,
            1,
        )
        self._last_form_score = weighted
        return {
            "alignment": alignment,
            "rom": rom,
            "smoothness": smoothness,
            "consistency": consistency,
        }

    def get_improvement_suggestions(self) -> list[str]:
        """Generate concise actionable suggestions from observed session warnings."""
        counts: dict[str, int] = {}
        for code in self._all_warning_codes:
            counts[code] = counts.get(code, 0) + 1
        suggestions: list[str] = []
        mapping = {
            "BACK_ALIGNMENT_SAG": "Keep your back and hips in a straight line throughout each Wall Push-Up.",
            "INCOMPLETE_ELBOW_FLEXION": "Bend your elbows further toward the target 85–110° peak range.",
            "MOVEMENT_TOO_FAST": "Slow down each repetition for controlled eccentric and concentric phases.",
            "ELBOW_BENDING": "Keep both arms straight during Shoulder Abduction.",
            "ARM_ASYMMETRY": "Raise both arms smoothly and evenly at the same pace.",
            "SHOULDER_RANGE_EXCEEDED": "Stop at your prescribed target shoulder height without shrugging.",
            "INCOMPLETE_ROM": "Aim to reach your prescribed target range of motion smoothly.",
            "TORSO_LEAN": "Keep your torso upright without leaning to the side during Standing March.",
            "INCOMPLETE_KNEE_RAISE": "Lift your knee higher toward the target hip-flexion range.",
            "RAPID_FOOT_RETURN": "Return your foot slowly and with control to the standing position.",
            "SHOULDER_ELEVATION": "Keep your shoulder relaxed and down. Don't shrug.",
            "UPPER_BODY_INSTABILITY": "Keep your upper body steady.",
            "INCOMPLETE_ELBOW_EXTENSION": "Complete the movement through the target range.",
        }
        for code, _ in sorted(counts.items(), key=lambda kv: -kv[1])[:4]:
            if code in mapping:
                suggestions.append(mapping[code])
        if not suggestions:
            suggestions.append("Maintain steady tempo and clear camera framing on your next session.")
        return suggestions

    def process_pose_frame(
        self,
        pose_result: PoseFrameResult,
        *,
        image_width: int | None = None,
        image_height: int | None = None,
    ) -> SpecializedFrameOutput:
        raise NotImplementedError


class WallPushupsAnalyzer(BaseSpecializedAnalyzer):
    """Exercise 1: Wall Push-Ups (Side Profile)."""

    exercise_id = "wall_push_ups"
    primary_joint_name = "elbow"

    def __init__(
        self,
        *,
        start_elbow_min: float = 155.0,
        peak_elbow_min: float = 85.0,
        peak_elbow_max: float = 110.0,
        min_back_alignment: float = 160.0,
        **kwargs,
    ) -> None:
        super().__init__(**kwargs)
        self._start_elbow_min = start_elbow_min
        self._peak_elbow_min = peak_elbow_min
        self._peak_elbow_max = peak_elbow_max
        self._min_back_alignment = min_back_alignment
        self._min_elbow_in_rep: float | None = None

    def _select_best_side(self, landmarks: dict[str, LandmarkPoint]) -> Literal["left", "right"]:
        def _side_score(side: str) -> float:
            names = (f"{side}_shoulder", f"{side}_elbow", f"{side}_wrist", f"{side}_hip", f"{side}_ankle")
            vis = [landmarks[n].visibility for n in names if n in landmarks and math.isfinite(landmarks[n].visibility)]
            return sum(vis) / len(names) if vis else 0.0

        return "left" if _side_score("left") > _side_score("right") else "right"

    def process_pose_frame(
        self,
        pose_result: PoseFrameResult,
        *,
        image_width: int | None = None,
        image_height: int | None = None,
    ) -> SpecializedFrameOutput:
        overlay = extract_overlay_landmarks(pose_result.landmarks)
        targets = {
            "elbow": {"start_min": self._start_elbow_min, "peak_min": self._peak_elbow_min, "peak_max": self._peak_elbow_max},
            "back_alignment": {"min": self._min_back_alignment, "max": 180.0},
        }
        if not pose_result.detected or not pose_result.landmarks:
            return self._handle_dropout(pose_result.timestamp_sec, overlay, 0.0, targets)

        side = self._select_best_side(pose_result.landmarks)
        sh = self._lm_reliable(pose_result.landmarks, f"{side}_shoulder")
        el = self._lm_reliable(pose_result.landmarks, f"{side}_elbow")
        wr = self._lm_reliable(pose_result.landmarks, f"{side}_wrist")
        hp = self._lm_reliable(pose_result.landmarks, f"{side}_hip")
        ak = self._lm_reliable(pose_result.landmarks, f"{side}_ankle")

        if sh is None or el is None or wr is None:
            return self._handle_dropout(pose_result.timestamp_sec, overlay, pose_result.overall_confidence, targets)

        raw_elbow = calculate_angle(sh, el, wr, image_width=image_width, image_height=image_height)
        elbow = self._smoother.update("elbow", raw_elbow)
        if elbow is None:
            return self._handle_dropout(pose_result.timestamp_sec, overlay, pose_result.overall_confidence, targets)

        back_angle: float | None = None
        if hp is not None and ak is not None:
            raw_back = calculate_angle(sh, hp, ak, image_width=image_width, image_height=image_height)
            back_angle = self._smoother.update("back_alignment", raw_back)

        ts = pose_result.timestamp_sec
        self._last_valid_ts = ts
        self._total_valid_frames += 1
        self._record_smoothness(elbow)

        warnings: list[WarningItem] = []
        feedback: list[str] = []

        # Back alignment check (only when hip & ankle are reliably visible)
        back_ok = True
        if back_angle is not None and back_angle < self._min_back_alignment:
            back_ok = False
            self._rep_had_warning = True
            self._all_warning_codes.append("BACK_ALIGNMENT_SAG")
            warnings.append(
                WarningItem(
                    code="BACK_ALIGNMENT_SAG",
                    message="Keep your back and hips in a straight line.",
                    severity=SeverityLevel.MODERATE,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )
            feedback.append("Keep your back and hips in a straight line.")
        if back_ok:
            self._alignment_ok_frames += 1

        # State machine: START (>155) -> MOVING -> PEAK (85-110) -> RETURN -> COMPLETED (>155)
        rep_completed = False
        enter_moving = self._start_elbow_min - self._hysteresis

        if self._phase in ("START", "COMPLETED"):
            if elbow < enter_moving:
                self._phase = "MOVING"
                self._rep_start_ts = ts
                self._peak_reached = False
                self._peak_confirm_count = 0
                self._rep_had_warning = not back_ok
                self._min_elbow_in_rep = elbow
            else:
                self._phase = "START"

        elif self._phase == "MOVING":
            self._min_elbow_in_rep = min(self._min_elbow_in_rep or elbow, elbow)
            if self._peak_elbow_min <= elbow <= self._peak_elbow_max or elbow < self._peak_elbow_min:
                self._peak_confirm_count += 1
                if self._peak_confirm_count >= DEFAULT_PEAK_CONFIRM_FRAMES:
                    self._phase = "PEAK"
                    self._peak_reached = True
            elif elbow >= self._start_elbow_min:
                # Returned without reaching peak -> incomplete flexion
                if (self._min_elbow_in_rep or 180.0) < (enter_moving - 10.0):
                    self._invalid_reps += 1
                    self._rom_scores.append(45.0)
                    self._all_warning_codes.append("INCOMPLETE_ELBOW_FLEXION")
                    warnings.append(
                        WarningItem(
                            code="INCOMPLETE_ELBOW_FLEXION",
                            message="Incomplete elbow flexion. Bend elbows to 85–110°.",
                            severity=SeverityLevel.LOW,
                            source=DataProvenance.ESTIMATED_2D_CV,
                        )
                    )
                    feedback.append("Bend your elbows slightly deeper toward the wall.")
                self._phase = "START"
                self._rep_start_ts = None

        elif self._phase == "PEAK":
            self._min_elbow_in_rep = min(self._min_elbow_in_rep or elbow, elbow)
            if elbow > self._peak_elbow_max + self._hysteresis:
                self._phase = "RETURN"

        elif self._phase == "RETURN":
            if elbow >= self._start_elbow_min:
                duration = (ts - self._rep_start_ts) if self._rep_start_ts is not None else self._min_rep_duration
                if duration < self._min_rep_duration:
                    self._invalid_reps += 1
                    self._all_warning_codes.append("MOVEMENT_TOO_FAST")
                    warnings.append(
                        WarningItem(
                            code="MOVEMENT_TOO_FAST",
                            message="Movement too fast. Control the push-up tempo.",
                            severity=SeverityLevel.LOW,
                            source=DataProvenance.ESTIMATED_2D_CV,
                        )
                    )
                    feedback.append("Slow down and control each repetition.")
                else:
                    self._valid_reps += 1
                    rep_completed = True
                    self._rom_scores.append(100.0)
                    feedback.append("Good repetition! Smooth control.")
                self._phase = "COMPLETED"
                self._peak_reached = False
                self._peak_confirm_count = 0
                self._rep_start_ts = None

        if not feedback:
            if self._phase == "START":
                feedback.append("Bend your elbows slowly toward the wall.")
            elif self._phase == "MOVING":
                feedback.append("Keep lowering smoothly while keeping your body straight.")
            elif self._phase == "PEAK":
                feedback.append("Target depth reached — push back smoothly.")
            elif self._phase == "RETURN":
                feedback.append("Extend your arms fully to complete the repetition.")

        angles: dict[str, float] = {"elbow": elbow}
        if back_angle is not None:
            angles["back_alignment"] = back_angle

        vis_vals = [lm.visibility for lm in (sh, el, wr, hp, ak) if lm is not None]
        conf = round(sum(vis_vals) / len(vis_vals), 3) if vis_vals else 0.0
        breakdown = self._compute_form_breakdown()

        return SpecializedFrameOutput(
            phase=self._phase,
            is_frame_valid=True,
            tracking_confidence=conf,
            joint_angles=angles,
            target_ranges=targets,
            primary_angle_deg=elbow,
            primary_joint_name="elbow",
            valid_repetitions=self._valid_reps,
            invalid_repetitions=self._invalid_reps,
            total_repetitions=self._valid_reps + self._invalid_reps,
            rep_completed_this_frame=rep_completed,
            form_score=self._last_form_score,
            form_breakdown=breakdown,
            warnings=warnings,
            feedback_messages=feedback,
            has_technique_warning=len(warnings) > 0,
            overlay_landmarks=overlay,
            selected_side=side,
            last_transition_reason=f"phase={self._phase} (elbow={elbow:.1f}°)",
            rejection_reason=warnings[0].message if warnings else None,
        )


class ShoulderAbductionAnalyzer(BaseSpecializedAnalyzer):
    """Exercise 2: Shoulder Abduction (Front View, Bilateral, Configurable Target Range)."""

    exercise_id = "shoulder_abduction"
    primary_joint_name = "shoulder"

    def __init__(
        self,
        *,
        start_max_deg: float = 25.0,
        target_min_deg: float = 80.0,
        target_max_deg: float = 105.0,
        min_elbow_straight_deg: float = 150.0,
        max_asymmetry_deg: float = 18.0,
        **kwargs,
    ) -> None:
        super().__init__(**kwargs)
        self._start_max = start_max_deg
        if self._clinician_target_rom is not None and 35.0 <= self._clinician_target_rom <= 165.0:
            self._target_min = max(35.0, round(self._clinician_target_rom - 12.0, 1))
            self._target_max = min(175.0, round(self._clinician_target_rom + 13.0, 1))
        else:
            self._target_min = target_min_deg
            self._target_max = target_max_deg
        self._min_elbow_straight = min_elbow_straight_deg
        self._max_asymmetry = max_asymmetry_deg
        self._max_angle_in_rep: float = 0.0

    def process_pose_frame(
        self,
        pose_result: PoseFrameResult,
        *,
        image_width: int | None = None,
        image_height: int | None = None,
    ) -> SpecializedFrameOutput:
        overlay = extract_overlay_landmarks(pose_result.landmarks)
        targets = {
            "left_shoulder": {"start_max": self._start_max, "peak_min": self._target_min, "peak_max": self._target_max},
            "right_shoulder": {"start_max": self._start_max, "peak_min": self._target_min, "peak_max": self._target_max},
            "elbow": {"min": self._min_elbow_straight, "max": 180.0},
        }
        if not pose_result.detected or not pose_result.landmarks:
            return self._handle_dropout(pose_result.timestamp_sec, overlay, 0.0, targets)

        l_sh = self._lm_reliable(pose_result.landmarks, "left_shoulder")
        r_sh = self._lm_reliable(pose_result.landmarks, "right_shoulder")
        l_el = self._lm_reliable(pose_result.landmarks, "left_elbow")
        r_el = self._lm_reliable(pose_result.landmarks, "right_elbow")
        l_wr = self._lm_reliable(pose_result.landmarks, "left_wrist")
        r_wr = self._lm_reliable(pose_result.landmarks, "right_wrist")
        l_hp = self._lm_reliable(pose_result.landmarks, "left_hip")
        r_hp = self._lm_reliable(pose_result.landmarks, "right_hip")

        if any(lm is None for lm in (l_sh, r_sh, l_el, r_el, l_hp, r_hp)):
            return self._handle_dropout(pose_result.timestamp_sec, overlay, pose_result.overall_confidence, targets)

        l_shoulder = self._smoother.update(
            "left_shoulder", calculate_angle(l_hp, l_sh, l_el, image_width=image_width, image_height=image_height)
        )
        r_shoulder = self._smoother.update(
            "right_shoulder", calculate_angle(r_hp, r_sh, r_el, image_width=image_width, image_height=image_height)
        )
        if l_shoulder is None or r_shoulder is None:
            return self._handle_dropout(pose_result.timestamp_sec, overlay, pose_result.overall_confidence, targets)

        l_elbow = (
            self._smoother.update(
                "left_elbow", calculate_angle(l_sh, l_el, l_wr, image_width=image_width, image_height=image_height)
            )
            if l_wr is not None
            else None
        )
        r_elbow = (
            self._smoother.update(
                "right_elbow", calculate_angle(r_sh, r_el, r_wr, image_width=image_width, image_height=image_height)
            )
            if r_wr is not None
            else None
        )

        avg_shoulder = round((l_shoulder + r_shoulder) / 2.0, 2)
        min_shoulder = min(l_shoulder, r_shoulder)
        max_shoulder = max(l_shoulder, r_shoulder)

        ts = pose_result.timestamp_sec
        self._last_valid_ts = ts
        self._total_valid_frames += 1
        self._record_smoothness(avg_shoulder)

        warnings: list[WarningItem] = []
        feedback: list[str] = []
        form_ok = True

        # 1. Shoulder range exceeded
        if max_shoulder > self._target_max + 8.0:
            form_ok = False
            self._all_warning_codes.append("SHOULDER_RANGE_EXCEEDED")
            warnings.append(
                WarningItem(
                    code="SHOULDER_RANGE_EXCEEDED",
                    message="Stop at your prescribed target height.",
                    severity=SeverityLevel.MODERATE,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )
            feedback.append("Stop at your prescribed target height.")

        # 2. Elbow bending check
        if (l_elbow is not None and l_elbow < self._min_elbow_straight) or (
            r_elbow is not None and r_elbow < self._min_elbow_straight
        ):
            form_ok = False
            self._all_warning_codes.append("ELBOW_BENDING")
            warnings.append(
                WarningItem(
                    code="ELBOW_BENDING",
                    message="Keep both arms straight.",
                    severity=SeverityLevel.MODERATE,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )
            feedback.append("Keep both arms straight.")

        # 3. Left/right movement asymmetry
        if abs(l_shoulder - r_shoulder) > self._max_asymmetry and max_shoulder > self._start_max + 10.0:
            form_ok = False
            self._all_warning_codes.append("ARM_ASYMMETRY")
            warnings.append(
                WarningItem(
                    code="ARM_ASYMMETRY",
                    message="Raise your arms smoothly and evenly on both sides.",
                    severity=SeverityLevel.LOW,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )
            feedback.append("Raise your arms smoothly.")

        if form_ok:
            self._alignment_ok_frames += 1

        # State machine: START (both < 25) -> MOVING -> PEAK (both in [target_min, target_max]) -> RETURN -> COMPLETED
        rep_completed = False
        leave_start = self._start_max + self._hysteresis

        if self._phase in ("START", "COMPLETED"):
            if min_shoulder > leave_start:
                self._phase = "MOVING"
                self._rep_start_ts = ts
                self._peak_reached = False
                self._peak_confirm_count = 0
                self._max_angle_in_rep = avg_shoulder
            else:
                self._phase = "START"

        elif self._phase == "MOVING":
            self._max_angle_in_rep = max(self._max_angle_in_rep, avg_shoulder)
            if l_shoulder >= self._target_min and r_shoulder >= self._target_min:
                self._peak_confirm_count += 1
                if self._peak_confirm_count >= DEFAULT_PEAK_CONFIRM_FRAMES:
                    self._phase = "PEAK"
                    self._peak_reached = True
            elif max_shoulder <= self._start_max:
                if self._max_angle_in_rep > leave_start + 15.0:
                    self._invalid_reps += 1
                    self._rom_scores.append(round(min(100.0, 100.0 * self._max_angle_in_rep / self._target_min), 1))
                    self._all_warning_codes.append("INCOMPLETE_ROM")
                    warnings.append(
                        WarningItem(
                            code="INCOMPLETE_ROM",
                            message=f"Incomplete range of motion. Aim for {self._target_min:.0f}–{self._target_max:.0f}°.",
                            severity=SeverityLevel.LOW,
                            source=DataProvenance.ESTIMATED_2D_CV,
                        )
                    )
                    feedback.append("Raise your arms slightly higher to reach target height.")
                self._phase = "START"
                self._rep_start_ts = None

        elif self._phase == "PEAK":
            self._max_angle_in_rep = max(self._max_angle_in_rep, avg_shoulder)
            if avg_shoulder < self._target_min - self._hysteresis:
                self._phase = "RETURN"

        elif self._phase == "RETURN":
            if max_shoulder <= self._start_max:
                duration = (ts - self._rep_start_ts) if self._rep_start_ts is not None else self._min_rep_duration
                if duration < self._min_rep_duration:
                    self._invalid_reps += 1
                    self._all_warning_codes.append("MOVEMENT_TOO_FAST")
                    warnings.append(
                        WarningItem(
                            code="MOVEMENT_TOO_FAST",
                            message="Lower your arms more slowly and with control.",
                            severity=SeverityLevel.LOW,
                            source=DataProvenance.ESTIMATED_2D_CV,
                        )
                    )
                    feedback.append("Raise and lower your arms smoothly.")
                else:
                    self._valid_reps += 1
                    rep_completed = True
                    self._rom_scores.append(100.0)
                    feedback.append("Great repetition! Smooth, controlled range.")
                self._phase = "COMPLETED"
                self._peak_reached = False
                self._peak_confirm_count = 0
                self._rep_start_ts = None

        if not feedback:
            if self._phase == "START":
                feedback.append("Raise both arms smoothly out to the sides.")
            elif self._phase == "PEAK":
                feedback.append("Target height reached — lower both arms slowly.")
            else:
                feedback.append("Raise your arms smoothly.")

        angles: dict[str, float] = {
            "left_shoulder": l_shoulder,
            "right_shoulder": r_shoulder,
        }
        if l_elbow is not None:
            angles["left_elbow"] = l_elbow
        if r_elbow is not None:
            angles["right_elbow"] = r_elbow

        vis_vals = [lm.visibility for lm in (l_sh, r_sh, l_el, r_el, l_hp, r_hp, l_wr, r_wr) if lm is not None]
        conf = round(sum(vis_vals) / len(vis_vals), 3) if vis_vals else 0.0
        breakdown = self._compute_form_breakdown()

        return SpecializedFrameOutput(
            phase=self._phase,
            is_frame_valid=True,
            tracking_confidence=conf,
            joint_angles=angles,
            target_ranges=targets,
            primary_angle_deg=avg_shoulder,
            primary_joint_name="shoulder",
            valid_repetitions=self._valid_reps,
            invalid_repetitions=self._invalid_reps,
            total_repetitions=self._valid_reps + self._invalid_reps,
            rep_completed_this_frame=rep_completed,
            form_score=self._last_form_score,
            form_breakdown=breakdown,
            warnings=warnings,
            feedback_messages=feedback,
            has_technique_warning=len(warnings) > 0,
            overlay_landmarks=overlay,
            selected_side="bilateral",
            last_transition_reason=f"phase={self._phase} (L={l_shoulder:.1f}°, R={r_shoulder:.1f}°)",
            rejection_reason=warnings[0].message if warnings else None,
        )


class StandingMarchAnalyzer(BaseSpecializedAnalyzer):
    """Exercise 3: Standing March (Front or 45-degree View, Alternating Left/Right)."""

    exercise_id = "standing_march"
    primary_joint_name = "hip"

    def __init__(
        self,
        *,
        standing_hip_min_deg: float = 160.0,
        peak_hip_min_deg: float = 85.0,
        peak_hip_max_deg: float = 110.0,
        max_torso_lean_deg: float = 15.0,
        **kwargs,
    ) -> None:
        super().__init__(**kwargs)
        self._standing_hip_min = standing_hip_min_deg
        self._peak_hip_min = peak_hip_min_deg
        self._peak_hip_max = peak_hip_max_deg
        self._max_torso_lean = max_torso_lean_deg

        self._active_leg: Literal["left", "right"] | None = None
        self._left_reps = 0
        self._right_reps = 0
        self._min_hip_in_rep: float = 180.0

    def process_pose_frame(
        self,
        pose_result: PoseFrameResult,
        *,
        image_width: int | None = None,
        image_height: int | None = None,
    ) -> SpecializedFrameOutput:
        overlay = extract_overlay_landmarks(pose_result.landmarks)
        targets = {
            "left_hip": {"start_min": self._standing_hip_min, "peak_min": self._peak_hip_min, "peak_max": self._peak_hip_max},
            "right_hip": {"start_min": self._standing_hip_min, "peak_min": self._peak_hip_min, "peak_max": self._peak_hip_max},
            "torso_lean": {"min": 0.0, "max": self._max_torso_lean},
        }
        if not pose_result.detected or not pose_result.landmarks:
            out = self._handle_dropout(pose_result.timestamp_sec, overlay, 0.0, targets)
            out.left_repetitions = self._left_reps
            out.right_repetitions = self._right_reps
            return out

        l_sh = self._lm_reliable(pose_result.landmarks, "left_shoulder")
        r_sh = self._lm_reliable(pose_result.landmarks, "right_shoulder")
        l_hp = self._lm_reliable(pose_result.landmarks, "left_hip")
        r_hp = self._lm_reliable(pose_result.landmarks, "right_hip")
        l_kn = self._lm_reliable(pose_result.landmarks, "left_knee")
        r_kn = self._lm_reliable(pose_result.landmarks, "right_knee")

        if any(lm is None for lm in (l_sh, r_sh, l_hp, r_hp, l_kn, r_kn)):
            out = self._handle_dropout(pose_result.timestamp_sec, overlay, pose_result.overall_confidence, targets)
            out.left_repetitions = self._left_reps
            out.right_repetitions = self._right_reps
            return out

        l_hip = self._smoother.update(
            "left_hip", calculate_angle(l_sh, l_hp, l_kn, image_width=image_width, image_height=image_height)
        )
        r_hip = self._smoother.update(
            "right_hip", calculate_angle(r_sh, r_hp, r_kn, image_width=image_width, image_height=image_height)
        )
        if l_hip is None or r_hip is None:
            out = self._handle_dropout(pose_result.timestamp_sec, overlay, pose_result.overall_confidence, targets)
            out.left_repetitions = self._left_reps
            out.right_repetitions = self._right_reps
            return out

        # Torso lateral lean relative to vertical
        mid_sh_x = (l_sh.x + r_sh.x) / 2.0
        mid_sh_y = (l_sh.y + r_sh.y) / 2.0
        mid_hp_x = (l_hp.x + r_hp.x) / 2.0
        mid_hp_y = (l_hp.y + r_hp.y) / 2.0
        dx = abs(mid_sh_x - mid_hp_x)
        dy = max(1e-6, abs(mid_hp_y - mid_sh_y))
        torso_lean = self._smoother.update("torso_lean", round(math.degrees(math.atan2(dx, dy)), 2)) or 0.0

        ts = pose_result.timestamp_sec
        self._last_valid_ts = ts
        self._total_valid_frames += 1

        warnings: list[WarningItem] = []
        feedback: list[str] = []

        posture_ok = True
        if torso_lean > self._max_torso_lean:
            posture_ok = False
            self._all_warning_codes.append("TORSO_LEAN")
            warnings.append(
                WarningItem(
                    code="TORSO_LEAN",
                    message="Keep your torso upright.",
                    severity=SeverityLevel.MODERATE,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )
            feedback.append("Keep your torso upright.")
        if posture_ok:
            self._alignment_ok_frames += 1

        # Determine active leg angle (locks onto one leg per rep to prevent double counting)
        leave_standing = self._standing_hip_min - self._hysteresis
        rep_completed = False

        if self._phase in ("START", "COMPLETED"):
            if l_hip < leave_standing and l_hip <= r_hip:
                self._active_leg = "left"
                self._phase = "MOVING"
                self._rep_start_ts = ts
                self._peak_confirm_count = 0
                self._min_hip_in_rep = l_hip
            elif r_hip < leave_standing and r_hip < l_hip:
                self._active_leg = "right"
                self._phase = "MOVING"
                self._rep_start_ts = ts
                self._peak_confirm_count = 0
                self._min_hip_in_rep = r_hip
            else:
                self._phase = "START"
                self._active_leg = None

        active_angle = l_hip if self._active_leg == "left" else (r_hip if self._active_leg == "right" else min(l_hip, r_hip))
        self._record_smoothness(active_angle)

        if self._phase == "MOVING" and self._active_leg is not None:
            self._min_hip_in_rep = min(self._min_hip_in_rep, active_angle)
            if self._peak_hip_min <= active_angle <= self._peak_hip_max or active_angle < self._peak_hip_min:
                self._peak_confirm_count += 1
                if self._peak_confirm_count >= DEFAULT_PEAK_CONFIRM_FRAMES:
                    self._phase = "PEAK"
                    self._peak_reached = True
            elif active_angle >= self._standing_hip_min:
                if self._min_hip_in_rep < leave_standing - 10.0:
                    self._invalid_reps += 1
                    self._rom_scores.append(50.0)
                    self._all_warning_codes.append("INCOMPLETE_KNEE_RAISE")
                    warnings.append(
                        WarningItem(
                            code="INCOMPLETE_KNEE_RAISE",
                            message="Lift your knee higher.",
                            severity=SeverityLevel.LOW,
                            source=DataProvenance.ESTIMATED_2D_CV,
                        )
                    )
                    feedback.append("Lift your knee higher.")
                self._phase = "START"
                self._active_leg = None
                self._rep_start_ts = None

        elif self._phase == "PEAK" and self._active_leg is not None:
            self._min_hip_in_rep = min(self._min_hip_in_rep, active_angle)
            if active_angle > self._peak_hip_max + self._hysteresis:
                self._phase = "RETURN"

        elif self._phase == "RETURN" and self._active_leg is not None:
            if active_angle >= self._standing_hip_min:
                duration = (ts - self._rep_start_ts) if self._rep_start_ts is not None else self._min_rep_duration
                if duration < self._min_rep_duration:
                    self._invalid_reps += 1
                    self._all_warning_codes.append("RAPID_FOOT_RETURN")
                    warnings.append(
                        WarningItem(
                            code="RAPID_FOOT_RETURN",
                            message="Return your foot slowly.",
                            severity=SeverityLevel.LOW,
                            source=DataProvenance.ESTIMATED_2D_CV,
                        )
                    )
                    feedback.append("Return your foot slowly.")
                else:
                    self._valid_reps += 1
                    if self._active_leg == "left":
                        self._left_reps += 1
                    else:
                        self._right_reps += 1
                    rep_completed = True
                    self._rom_scores.append(100.0)
                    feedback.append(f"Good {self._active_leg} march! Switch sides smoothly.")
                self._phase = "COMPLETED"
                self._active_leg = None
                self._peak_reached = False
                self._peak_confirm_count = 0
                self._rep_start_ts = None

        if not feedback:
            if self._phase == "START":
                feedback.append("Lift one knee smoothly while keeping your torso upright.")
            elif self._phase == "PEAK":
                feedback.append("Return your foot slowly.")
            else:
                feedback.append("Keep your torso upright.")

        vis_vals = [lm.visibility for lm in (l_sh, r_sh, l_hp, r_hp, l_kn, r_kn) if lm is not None]
        conf = round(sum(vis_vals) / len(vis_vals), 3) if vis_vals else 0.0
        breakdown = self._compute_form_breakdown()

        return SpecializedFrameOutput(
            phase=self._phase,
            is_frame_valid=True,
            tracking_confidence=conf,
            joint_angles={
                "left_hip": l_hip,
                "right_hip": r_hip,
                "torso_lean": torso_lean,
            },
            target_ranges=targets,
            primary_angle_deg=active_angle,
            primary_joint_name="hip",
            valid_repetitions=self._valid_reps,
            invalid_repetitions=self._invalid_reps,
            total_repetitions=self._valid_reps + self._invalid_reps,
            left_repetitions=self._left_reps,
            right_repetitions=self._right_reps,
            rep_completed_this_frame=rep_completed,
            form_score=self._last_form_score,
            form_breakdown=breakdown,
            warnings=warnings,
            feedback_messages=feedback,
            has_technique_warning=len(warnings) > 0,
            overlay_landmarks=overlay,
            selected_side=self._active_leg or "bilateral",
            last_transition_reason=f"phase={self._phase} (L_hip={l_hip:.1f}°, R_hip={r_hip:.1f}°)",
            rejection_reason=warnings[0].message if warnings else None,
        )


class ElbowExtensionAnalyzer(BaseSpecializedAnalyzer):
    """Exercise 4: Elbow Extension (Front / 3-4 View).

    Guided by reference image (`19. Elbow Extension`):
    - START: Standing upright, arm straight down at side (`elbowAngle > 155 deg`).
    - PEAK: Forearm raised toward chest/shoulder (`elbowAngle < 65 deg`) with upper arm steady.
    - RETURN -> COMPLETED: Controlled downward elbow extension back to `> 155 deg`.
    """

    exercise_id = "ELBOW_EXTENSION"
    primary_joint_name = "elbow"

    def __init__(
        self,
        *,
        start_elbow_min_deg: float = 155.0,
        peak_elbow_max_deg: float = 65.0,
        max_shoulder_elevation_deg: float = 35.0,
        max_torso_lean_deg: float = 15.0,
        min_cooldown_sec: float = 0.4,
        ema_alpha: float = 0.6,
        **kwargs,
    ) -> None:
        super().__init__(ema_alpha=ema_alpha, **kwargs)
        self._start_elbow_min = start_elbow_min_deg
        self._peak_elbow_max = peak_elbow_max_deg
        self._max_shoulder_elevation = max_shoulder_elevation_deg
        self._max_torso_lean = max_torso_lean_deg
        self._min_cooldown_sec = min_cooldown_sec
        self._last_rep_completed_ts: float | None = None
        self._min_elbow_in_rep: float = 180.0
        self._selected_arm: Literal["left", "right"] = "right"
        self._locked_arm: Literal["left", "right"] | None = None
        self._previous_phase: SpecializedPhase = "START"
        self._sh_elev_violation_frames: int = 0
        self._torso_lean_violation_frames: int = 0
        self._rep_violation_codes: list[str] = []

    def _arm_visibility_score(self, landmarks: dict[str, LandmarkPoint], side: str) -> float:
        names = (f"{side}_shoulder", f"{side}_elbow", f"{side}_wrist")
        vis = [
            landmarks[n].visibility
            for n in names
            if n in landmarks and math.isfinite(landmarks[n].visibility)
        ]
        return sum(vis) / len(names) if vis else 0.0

    def _lm_strictly_visible(self, landmarks: dict[str, LandmarkPoint], name: str) -> LandmarkPoint | None:
        """Require landmark visibility strictly > visibility threshold (default 0.65)."""
        lm = landmarks.get(name)
        if lm is None:
            return None
        if not (math.isfinite(lm.x) and math.isfinite(lm.y) and math.isfinite(lm.visibility)):
            return None
        if lm.visibility <= self._vis_thresh:
            return None
        return lm

    def _raw_visibility(self, landmarks: dict[str, LandmarkPoint], name: str) -> float | None:
        lm = landmarks.get(name)
        if lm is None or not math.isfinite(lm.visibility):
            return None
        return round(float(lm.visibility), 3)

    def _compute_arm_angles(
        self,
        landmarks: dict[str, LandmarkPoint],
        side: Literal["left", "right"],
        *,
        image_width: int | None,
        image_height: int | None,
    ) -> tuple[float | None, float | None, float | None, float | None, bool, tuple[LandmarkPoint | None, LandmarkPoint | None, LandmarkPoint | None, LandmarkPoint | None]]:
        """Compute (raw_elbow, smooth_elbow, raw_sh_elev, smooth_sh_elev, hip_visible, (sh, el, wr, hp)) for one side."""
        sh = self._lm_strictly_visible(landmarks, f"{side}_shoulder")
        el = self._lm_strictly_visible(landmarks, f"{side}_elbow")
        wr = self._lm_strictly_visible(landmarks, f"{side}_wrist")
        hp = self._lm_strictly_visible(landmarks, f"{side}_hip")

        if sh is None or el is None or wr is None:
            return (None, None, None, None, hp is not None, (sh, el, wr, hp))

        raw_elbow = calculate_angle(sh, el, wr, image_width=image_width, image_height=image_height)
        # If hip is cropped below a laptop webcam frame, fall back to vertical downward axis below shoulder
        ref_hip: LandmarkPoint | tuple[float, float] = hp if hp is not None else (sh.x, sh.y + 0.25)
        raw_sh_elev = calculate_angle(ref_hip, sh, el, image_width=image_width, image_height=image_height)

        smooth_elbow = self._smoother.update(f"{side}_elbow", raw_elbow)
        smooth_sh_elev = self._smoother.update(f"{side}_shoulder_elevation", raw_sh_elev)
        return (
            round(raw_elbow, 2) if raw_elbow is not None else None,
            smooth_elbow,
            round(raw_sh_elev, 2) if raw_sh_elev is not None else None,
            smooth_sh_elev,
            hp is not None,
            (sh, el, wr, hp),
        )

    def _select_active_arm(
        self,
        landmarks: dict[str, LandmarkPoint],
        *,
        left_elbow: float | None,
        right_elbow: float | None,
        enter_moving: float,
    ) -> Literal["left", "right"] | None:
        left_ok = left_elbow is not None
        right_ok = right_elbow is not None
        if not left_ok and not right_ok:
            return None

        # Keep active arm locked throughout a repetition (MOVING / PEAK / RETURN)
        # so visibility dips when the forearm crosses the torso never switch to the resting arm.
        if self._phase in ("MOVING", "PEAK", "RETURN") and self._locked_arm is not None:
            if self._locked_arm == "left" and left_ok:
                return "left"
            if self._locked_arm == "right" and right_ok:
                return "right"

        if left_ok and not right_ok:
            return "left"
        if right_ok and not left_ok:
            return "right"

        # Both arms strictly visible in START/COMPLETED: prefer whichever arm is actively flexing
        assert left_elbow is not None and right_elbow is not None
        left_flexing = left_elbow < enter_moving
        right_flexing = right_elbow < enter_moving
        if left_flexing and not right_flexing:
            return "left"
        if right_flexing and not left_flexing:
            return "right"
        if left_flexing and right_flexing:
            return "left" if left_elbow < right_elbow else "right"

        return "left" if self._arm_visibility_score(landmarks, "left") > self._arm_visibility_score(landmarks, "right") else "right"

    def process_pose_frame(
        self,
        pose_result: PoseFrameResult,
        *,
        image_width: int | None = None,
        image_height: int | None = None,
    ) -> SpecializedFrameOutput:
        overlay = extract_overlay_landmarks(pose_result.landmarks)
        targets = {
            "elbow": {"start_min": self._start_elbow_min, "peak_max": self._peak_elbow_max},
            "shoulder_elevation": {"min": 0.0, "max": self._max_shoulder_elevation},
        }
        prev_phase = self._phase
        enter_moving = self._start_elbow_min - self._hysteresis

        if not pose_result.detected or not pose_result.landmarks:
            out = self._handle_dropout(pose_result.timestamp_sec, overlay, 0.0, targets, reason="No pose detected in frame")
            if self._phase == "START" and prev_phase != "START":
                self._locked_arm = None
                self._sh_elev_violation_frames = 0
                self._torso_lean_violation_frames = 0
                self._rep_violation_codes = []
            self._previous_phase = prev_phase
            out.selected_side = self._selected_arm
            out.diagnostics_extra = {
                "raw_left_elbow": None,
                "raw_right_elbow": None,
                "smoothed_left_elbow": None,
                "smoothed_right_elbow": None,
                "selected_side": self._selected_arm,
                "shoulder_elevation": None,
                "torso_lean": None,
                "landmark_visibility": {"shoulder": None, "elbow": None, "wrist": None, "hip": None},
                "phase": self._phase,
                "previous_phase": prev_phase,
                "analyzer_status": "waiting_for_pose",
                "valid_repetitions": self._valid_reps,
                "invalid_repetitions": self._invalid_reps,
                "blocking_condition": "no_pose_detected",
            }
            return out

        l_raw_el, l_el, l_raw_sh, l_sh_elev, l_hip_vis, l_lms = self._compute_arm_angles(
            pose_result.landmarks, "left", image_width=image_width, image_height=image_height
        )
        r_raw_el, r_el, r_raw_sh, r_sh_elev, r_hip_vis, r_lms = self._compute_arm_angles(
            pose_result.landmarks, "right", image_width=image_width, image_height=image_height
        )

        arm = self._select_active_arm(
            pose_result.landmarks,
            left_elbow=l_el,
            right_elbow=r_el,
            enter_moving=enter_moving,
        )

        if arm is None:
            # Report exact visibility of the best candidate arm so user sees which landmark is missing
            cand = "left" if self._arm_visibility_score(pose_result.landmarks, "left") > self._arm_visibility_score(pose_result.landmarks, "right") else "right"
            vis_map = {
                "shoulder": self._raw_visibility(pose_result.landmarks, f"{cand}_shoulder"),
                "elbow": self._raw_visibility(pose_result.landmarks, f"{cand}_elbow"),
                "wrist": self._raw_visibility(pose_result.landmarks, f"{cand}_wrist"),
                "hip": self._raw_visibility(pose_result.landmarks, f"{cand}_hip"),
            }
            low_parts = [
                f"{k}={v}" for k, v in (("shoulder", vis_map["shoulder"]), ("elbow", vis_map["elbow"]), ("wrist", vis_map["wrist"]))
                if v is None or v <= self._vis_thresh
            ]
            blocking = f"blocked_by_low_visibility ({', '.join(low_parts)} <= {self._vis_thresh})"
            out = self._handle_dropout(
                pose_result.timestamp_sec,
                overlay,
                pose_result.overall_confidence,
                targets,
                reason=blocking,
            )
            if self._phase == "START" and prev_phase != "START":
                self._locked_arm = None
                self._sh_elev_violation_frames = 0
                self._torso_lean_violation_frames = 0
                self._rep_violation_codes = []
            self._previous_phase = prev_phase
            out.selected_side = cand
            out.diagnostics_extra = {
                "raw_left_elbow": l_raw_el,
                "raw_right_elbow": r_raw_el,
                "smoothed_left_elbow": l_el,
                "smoothed_right_elbow": r_el,
                "selected_side": cand,
                "shoulder_elevation": None,
                "torso_lean": None,
                "landmark_visibility": vis_map,
                "phase": self._phase,
                "previous_phase": prev_phase,
                "analyzer_status": "waiting_for_visible_landmarks",
                "valid_repetitions": self._valid_reps,
                "invalid_repetitions": self._invalid_reps,
                "blocking_condition": blocking,
            }
            return out

        self._selected_arm = arm
        if arm == "left":
            elbow, sh_elev, hip_vis, (sh, el, wr, hp) = l_el, l_sh_elev, l_hip_vis, l_lms
        else:
            elbow, sh_elev, hip_vis, (sh, el, wr, hp) = r_el, r_sh_elev, r_hip_vis, r_lms

        if elbow is None or sh_elev is None or sh is None or el is None or wr is None:
            return self._handle_dropout(
                pose_result.timestamp_sec, overlay, pose_result.overall_confidence, targets
            )

        # Upper-body stability: scale by image dimensions so 16:9 webcams report true geometric lean
        w_scale = float(image_width) if image_width and image_width > 0 else 1.0
        h_scale = float(image_height) if image_height and image_height > 0 else 1.0
        l_sh = self._lm_strictly_visible(pose_result.landmarks, "left_shoulder")
        r_sh = self._lm_strictly_visible(pose_result.landmarks, "right_shoulder")
        l_hp = self._lm_strictly_visible(pose_result.landmarks, "left_hip")
        r_hp = self._lm_strictly_visible(pose_result.landmarks, "right_hip")
        if l_sh and r_sh and l_hp and r_hp:
            dx = abs(((l_sh.x + r_sh.x) / 2.0) - ((l_hp.x + r_hp.x) / 2.0)) * w_scale
            dy = max(1e-6, abs(((l_hp.y + r_hp.y) / 2.0) - ((l_sh.y + r_sh.y) / 2.0)) * h_scale)
            torso_lean = self._smoother.update("torso_lean", round(math.degrees(math.atan2(dx, dy)), 2)) or 0.0
        elif hp is not None:
            dx = abs(sh.x - hp.x) * w_scale
            dy = max(1e-6, abs(hp.y - sh.y) * h_scale)
            torso_lean = self._smoother.update("torso_lean", round(math.degrees(math.atan2(dx, dy)), 2)) or 0.0
        else:
            torso_lean = 0.0

        ts = pose_result.timestamp_sec
        self._last_valid_ts = ts
        self._total_valid_frames += 1
        self._record_smoothness(elbow)

        warnings: list[WarningItem] = []
        feedback: list[str] = []

        # Confirmed form violations: warn immediately, and latch rep-blocking violation on sustained
        # (>= 2 consecutive frames) compensation so single-frame MediaPipe jitter never kills a valid rep.
        form_violation_now = False
        if sh_elev > self._max_shoulder_elevation:
            form_violation_now = True
            self._sh_elev_violation_frames += 1
            self._all_warning_codes.append("SHOULDER_ELEVATION")
            warnings.append(
                WarningItem(
                    code="SHOULDER_ELEVATION",
                    message="Keep your shoulder relaxed and down. Don't shrug.",
                    severity=SeverityLevel.MODERATE,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )
            feedback.append("Keep your shoulder relaxed and down. Don't shrug.")
            if self._sh_elev_violation_frames >= DEFAULT_PEAK_CONFIRM_FRAMES:
                self._rep_had_warning = True
                if "SHOULDER_ELEVATION" not in self._rep_violation_codes:
                    self._rep_violation_codes.append("SHOULDER_ELEVATION")
        else:
            self._sh_elev_violation_frames = 0

        if torso_lean > self._max_torso_lean:
            form_violation_now = True
            self._torso_lean_violation_frames += 1
            self._all_warning_codes.append("UPPER_BODY_INSTABILITY")
            warnings.append(
                WarningItem(
                    code="UPPER_BODY_INSTABILITY",
                    message="Keep your upper body steady.",
                    severity=SeverityLevel.MODERATE,
                    source=DataProvenance.ESTIMATED_2D_CV,
                )
            )
            feedback.append("Keep your upper body steady.")
            if self._torso_lean_violation_frames >= DEFAULT_PEAK_CONFIRM_FRAMES:
                self._rep_had_warning = True
                if "UPPER_BODY_INSTABILITY" not in self._rep_violation_codes:
                    self._rep_violation_codes.append("UPPER_BODY_INSTABILITY")
        else:
            self._torso_lean_violation_frames = 0

        if not form_violation_now:
            self._alignment_ok_frames += 1

        # Repetition state machine: START (>155) -> MOVING -> PEAK (<65, 2-frame confirm) -> RETURN -> COMPLETED (>155)
        rep_completed = False
        transition_reason = f"stay_{self._phase} ({arm}_elbow={elbow:.1f}°, sh_elev={sh_elev:.1f}°)"
        blocking_condition = "none"

        if self._phase in ("START", "COMPLETED"):
            if elbow < enter_moving:
                self._phase = "MOVING"
                self._locked_arm = arm
                self._rep_start_ts = ts
                self._peak_reached = False
                self._peak_confirm_count = 0
                self._rep_had_warning = (
                    self._sh_elev_violation_frames >= DEFAULT_PEAK_CONFIRM_FRAMES
                    or self._torso_lean_violation_frames >= DEFAULT_PEAK_CONFIRM_FRAMES
                )
                self._rep_violation_codes = []
                self._min_elbow_in_rep = elbow
                transition_reason = f"{prev_phase}->MOVING ({arm}_elbow={elbow:.1f}° < {enter_moving:.1f}°)"
                blocking_condition = f"peak_not_reached ({arm}_elbow={elbow:.1f}° >= {self._peak_elbow_max:.1f}°)"
            else:
                self._phase = "START"
                self._locked_arm = None
                blocking_condition = f"waiting_for_flexion ({arm}_elbow={elbow:.1f}° >= {enter_moving:.1f}°)"

        elif self._phase == "MOVING":
            self._min_elbow_in_rep = min(self._min_elbow_in_rep, elbow)
            if elbow < self._peak_elbow_max:
                self._peak_confirm_count += 1
                if self._peak_confirm_count >= DEFAULT_PEAK_CONFIRM_FRAMES:
                    self._phase = "PEAK"
                    self._peak_reached = True
                    transition_reason = f"MOVING->PEAK ({arm}_elbow={elbow:.1f}° < {self._peak_elbow_max:.1f}° x{self._peak_confirm_count})"
                    blocking_condition = f"waiting_for_extension_from_peak ({arm}_elbow={elbow:.1f}° <= {self._peak_elbow_max + self._hysteresis:.1f}°)"
                else:
                    blocking_condition = f"confirming_peak ({self._peak_confirm_count}/{DEFAULT_PEAK_CONFIRM_FRAMES} frames < {self._peak_elbow_max:.1f}°)"
            elif elbow > self._start_elbow_min:
                # Returned to START without reaching PEAK -> incomplete repetition
                if self._min_elbow_in_rep < (enter_moving - 15.0):
                    self._invalid_reps += 1
                    self._rom_scores.append(45.0)
                    self._all_warning_codes.append("INCOMPLETE_ELBOW_EXTENSION")
                    warnings.append(
                        WarningItem(
                            code="INCOMPLETE_ELBOW_EXTENSION",
                            message="Complete the movement through the target range.",
                            severity=SeverityLevel.LOW,
                            source=DataProvenance.ESTIMATED_2D_CV,
                        )
                    )
                    feedback.append("Complete the movement through the target range.")
                    transition_reason = f"MOVING->START_INCOMPLETE (min_elbow={self._min_elbow_in_rep:.1f}° >= {self._peak_elbow_max:.1f}°)"
                    blocking_condition = f"incomplete_rom (min_elbow={self._min_elbow_in_rep:.1f}° never reached < {self._peak_elbow_max:.1f}°)"
                else:
                    transition_reason = f"MOVING->START (returned above {self._start_elbow_min:.1f}°)"
                    blocking_condition = f"waiting_for_flexion ({arm}_elbow={elbow:.1f}° >= {enter_moving:.1f}°)"
                self._phase = "START"
                self._locked_arm = None
                self._rep_start_ts = None
                self._rep_violation_codes = []
            else:
                self._peak_confirm_count = 0
                blocking_condition = f"peak_not_reached ({arm}_elbow={elbow:.1f}° >= {self._peak_elbow_max:.1f}°)"

        elif self._phase == "PEAK":
            self._min_elbow_in_rep = min(self._min_elbow_in_rep, elbow)
            if elbow > self._peak_elbow_max + self._hysteresis:
                self._phase = "RETURN"
                transition_reason = f"PEAK->RETURN ({arm}_elbow={elbow:.1f}° > {self._peak_elbow_max + self._hysteresis:.1f}°)"
                blocking_condition = f"returning_to_start ({arm}_elbow={elbow:.1f}° <= {self._start_elbow_min:.1f}°)"
            else:
                blocking_condition = f"holding_peak_extend_arm ({arm}_elbow={elbow:.1f}° <= {self._peak_elbow_max + self._hysteresis:.1f}°)"

        elif self._phase == "RETURN":
            if elbow > self._start_elbow_min:
                elapsed_cooldown = (
                    (ts - self._last_rep_completed_ts)
                    if self._last_rep_completed_ts is not None
                    else self._min_cooldown_sec
                )
                cooldown_ok = (
                    self._last_rep_completed_ts is None
                    or elapsed_cooldown >= self._min_cooldown_sec
                )
                if cooldown_ok:
                    if self._rep_had_warning:
                        # Do NOT increment valid repetitions when a sustained form violation occurred
                        self._invalid_reps += 1
                        self._rom_scores.append(65.0)
                        causes = ",".join(self._rep_violation_codes) or "FORM_VIOLATION"
                        transition_reason = f"RETURN->COMPLETED_INVALID (blocked by {causes})"
                        blocking_condition = f"blocked_by_sustained_form_violation ({causes})"
                    else:
                        self._valid_reps += 1
                        rep_completed = True
                        self._rom_scores.append(100.0)
                        feedback.append("Smooth elbow extension! Great control.")
                        transition_reason = f"RETURN->COMPLETED_VALID (rep #{self._valid_reps}, {arm}_elbow={elbow:.1f}°)"
                        blocking_condition = "none (repetition completed)"
                    self._last_rep_completed_ts = ts
                else:
                    transition_reason = f"RETURN->COMPLETED_COOLDOWN ({elapsed_cooldown:.2f}s < {self._min_cooldown_sec:.2f}s)"
                    blocking_condition = f"blocked_by_cooldown ({elapsed_cooldown:.2f}s < {self._min_cooldown_sec:.2f}s)"
                self._phase = "COMPLETED"
                self._locked_arm = None
                self._peak_reached = False
                self._peak_confirm_count = 0
                self._rep_start_ts = None
                self._rep_had_warning = False
                self._rep_violation_codes = []
            else:
                blocking_condition = f"returning_to_start ({arm}_elbow={elbow:.1f}° <= {self._start_elbow_min:.1f}°)"

        if not feedback:
            if self._phase == "START":
                feedback.append("Start with your arm relaxed down, then flex smoothly toward your shoulder.")
            elif self._phase == "PEAK":
                feedback.append("Extend your elbow slowly back down to the starting position.")
            else:
                feedback.append("Keep your shoulder relaxed and upper body steady.")

        vis_vals = [sh.visibility, el.visibility, wr.visibility]
        if hp is not None:
            vis_vals.append(hp.visibility)
        conf = round(sum(vis_vals) / len(vis_vals), 3)
        breakdown = self._compute_form_breakdown()
        self._previous_phase = prev_phase

        vis_map = {
            "shoulder": round(float(sh.visibility), 3),
            "elbow": round(float(el.visibility), 3),
            "wrist": round(float(wr.visibility), 3),
            "hip": round(float(hp.visibility), 3) if hp is not None else self._raw_visibility(pose_result.landmarks, f"{arm}_hip"),
        }
        rejection = warnings[0].message if warnings else (
            blocking_condition if blocking_condition.startswith("blocked_") else None
        )

        return SpecializedFrameOutput(
            phase=self._phase,
            is_frame_valid=True,
            tracking_confidence=conf,
            joint_angles={
                "elbow": elbow,
                "shoulder_elevation": sh_elev,
                "torso_lean": torso_lean,
            },
            target_ranges=targets,
            primary_angle_deg=elbow,
            primary_joint_name="elbow",
            valid_repetitions=self._valid_reps,
            invalid_repetitions=self._invalid_reps,
            total_repetitions=self._valid_reps + self._invalid_reps,
            rep_completed_this_frame=rep_completed,
            form_score=self._last_form_score,
            form_breakdown=breakdown,
            warnings=warnings,
            feedback_messages=feedback,
            has_technique_warning=len(warnings) > 0,
            overlay_landmarks=overlay,
            selected_side=arm,
            last_transition_reason=transition_reason,
            rejection_reason=rejection,
            diagnostics_extra={
                "raw_left_elbow": l_raw_el,
                "raw_right_elbow": r_raw_el,
                "smoothed_left_elbow": l_el,
                "smoothed_right_elbow": r_el,
                "selected_side": arm,
                "shoulder_elevation": sh_elev,
                "torso_lean": torso_lean,
                "hip_visible": hip_vis,
                "landmark_visibility": vis_map,
                "phase": self._phase,
                "previous_phase": prev_phase,
                "analyzer_status": "active",
                "valid_repetitions": self._valid_reps,
                "invalid_repetitions": self._invalid_reps,
                "blocking_condition": blocking_condition,
            },
        )


def create_specialized_analyzer(
    exercise_id: str,
    *,
    clinician_target_rom: float | None = None,
    visibility_threshold: float = DEFAULT_VISIBILITY_THRESHOLD,
) -> BaseSpecializedAnalyzer | None:
    """Factory returning the dedicated analyzer for the 4 core exercises, or None for others."""
    canonical = normalize_specialized_exercise_id(exercise_id)
    if canonical == "wall_push_ups":
        return WallPushupsAnalyzer(
            clinician_target_rom=clinician_target_rom,
            visibility_threshold=visibility_threshold,
        )
    if canonical == "shoulder_abduction":
        return ShoulderAbductionAnalyzer(
            clinician_target_rom=clinician_target_rom,
            visibility_threshold=visibility_threshold,
        )
    if canonical == "standing_march":
        return StandingMarchAnalyzer(
            clinician_target_rom=clinician_target_rom,
            visibility_threshold=visibility_threshold,
        )
    if canonical == "elbow_extension":
        return ElbowExtensionAnalyzer(
            clinician_target_rom=clinician_target_rom,
            visibility_threshold=visibility_threshold,
        )
    return None
