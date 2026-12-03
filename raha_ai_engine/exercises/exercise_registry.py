"""Configuration-driven registry for all 20 built-in and custom physiotherapy exercises.

Supports:
- Loading all 20 built-in exercise configurations.
- Validating every configuration (Pydantic schema + canonical 33 MediaPipe landmark names).
- Loading external custom exercise definitions from YAML or JSON files without
  modifying core engine code.
- Applying clinician-supplied threshold overrides cleanly without mutating defaults.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import yaml

from raha_ai_engine.exercises.helpers import validate_exercise_landmarks
from raha_ai_engine.schemas.exercise import ExerciseConfig


class ExerciseRegistry:
    """In-memory registry of validated `ExerciseConfig` definitions."""

    def __init__(self, *, load_builtin: bool = True) -> None:
        self._configs: dict[str, ExerciseConfig] = {}
        if load_builtin:
            self._load_builtin_definitions()

    def _load_builtin_definitions(self) -> None:
        from raha_ai_engine.exercises.definitions import get_all_builtin_exercises

        for config in get_all_builtin_exercises():
            self.register(config)

    def register(self, config: ExerciseConfig, *, overwrite: bool = False) -> None:
        """Validate and register an `ExerciseConfig`."""
        validated = ExerciseConfig.model_validate(config.model_dump())
        unknown_landmarks = validate_exercise_landmarks(validated)
        if unknown_landmarks:
            raise ValueError(
                f"Exercise '{validated.exercise_id}' references unknown MediaPipe "
                f"landmark(s): {', '.join(unknown_landmarks)}"
            )
        if validated.exercise_id in self._configs and not overwrite:
            raise ValueError(
                f"Exercise '{validated.exercise_id}' is already registered."
            )
        self._configs[validated.exercise_id] = validated

    def register_from_file(self, path: str | Path, *, overwrite: bool = False) -> ExerciseConfig:
        """Load, validate, and register a custom exercise from a YAML or JSON file."""
        file_path = Path(path)
        if not file_path.exists() or not file_path.is_file():
            raise FileNotFoundError(f"Exercise config file not found: {file_path}")

        raw_text = file_path.read_text(encoding="utf-8")
        suffix = file_path.suffix.lower()
        if suffix in {".yaml", ".yml"}:
            data = yaml.safe_load(raw_text)
        elif suffix == ".json":
            data = json.loads(raw_text)
        else:
            raise ValueError(
                f"Unsupported exercise config format '{suffix}'; expected .yaml, .yml, or .json."
            )

        config = ExerciseConfig.model_validate(data)
        self.register(config, overwrite=overwrite)
        return config

    def get(self, exercise_id: str) -> ExerciseConfig:
        """Return a deep copy of the registered `ExerciseConfig` by ID (with aliases)."""
        raw_id = str(exercise_id or "").strip()
        if raw_id in self._configs:
            return self._configs[raw_id].model_copy(deep=True)

        lower = raw_id.lower()
        alias_map = {
            "wall_pushups": "wall_push_ups",
            "wall_push_ups": "wall_push_ups",
            "shoulder_abduction": "shoulder_abduction",
            "elbow_extension": "elbow_extension",
        }
        if lower in alias_map and alias_map[lower] in self._configs:
            cfg = self._configs[alias_map[lower]].model_copy(deep=True)
            if raw_id == "ELBOW_EXTENSION":
                cfg.exercise_id = "ELBOW_EXTENSION"
            return cfg

        if lower == "standing_march":
            return _build_standing_march_config()

        raise KeyError(f"Unknown exercise_id: '{exercise_id}'")

    def get_with_overrides(
        self,
        exercise_id: str,
        *,
        overrides: dict[str, Any],
        mark_clinician_customized: bool = True,
    ) -> ExerciseConfig:
        """Return a customized copy of an exercise config without mutating the registry.

        Allows physiotherapists or external applications to supply patient-specific
        provisional threshold adjustments cleanly.
        """
        base = self.get(exercise_id).model_dump()
        for key, value in overrides.items():
            if isinstance(value, dict) and isinstance(base.get(key), dict):
                base[key].update(value)
            else:
                base[key] = value
        if mark_clinician_customized:
            base["thresholds_are_provisional"] = False
        customized = ExerciseConfig.model_validate(base)
        unknown = validate_exercise_landmarks(customized)
        if unknown:
            raise ValueError(
                f"Customized exercise '{exercise_id}' references unknown landmark(s): "
                f"{', '.join(unknown)}"
            )
        return customized

    def list_ids(self) -> list[str]:
        """Return all registered exercise IDs in registration order."""
        return list(self._configs.keys())

    def list_all(self) -> list[ExerciseConfig]:
        """Return deep copies of all registered exercise configurations."""
        return [cfg.model_copy(deep=True) for cfg in self._configs.values()]

    def __len__(self) -> int:
        return len(self._configs)

    def __contains__(self, exercise_id: str) -> bool:
        return exercise_id in self._configs


def _build_standing_march_config() -> ExerciseConfig:
    """Dedicated provisional ExerciseConfig for Standing March (front / 45-degree view)."""
    from raha_ai_engine.exercises.helpers import (
        PROVISIONAL_THRESHOLD_NOTE,
        build_instructional_image_refs,
    )
    from raha_ai_engine.schemas.common import RehabilitationSpecialty
    from raha_ai_engine.schemas.exercise import (
        JointAngleRule,
        MovementMode,
        PhaseThresholdRule,
        QualityRuleSet,
    )
    from raha_ai_engine.schemas.movement import CameraView

    return ExerciseConfig(
        exercise_id="standing_march",
        exercise_name="Standing March",
        exercise_category=RehabilitationSpecialty.ORTHOPEDIC,
        target_body_region="hip_flexors_and_balance",
        relevant_joints=["hip", "knee"],
        required_landmarks=[
            "left_shoulder",
            "right_shoulder",
            "left_hip",
            "right_hip",
            "left_knee",
            "right_knee",
        ],
        optional_landmarks=["left_ankle", "right_ankle", "nose"],
        required_camera_views=[CameraView.FRONT, CameraView.OBLIQUE_45, CameraView.UNKNOWN],
        camera_positioning_instructions=(
            "Stand facing the camera (front or 45-degree angle) with shoulders, hips, and knees clearly visible."
        ),
        movement_mode=MovementMode.ALTERNATING_BILATERAL,
        movement_direction="alternating_standing_hip_flexion",
        start_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=160.0,
            max_value=180.0,
            description="Standing upright with both hips extended (provisional).",
        ),
        peak_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=85.0,
            max_value=110.0,
            description="Alternating knee raised to target hip flexion range (provisional).",
        ),
        return_phase=PhaseThresholdRule(
            metric_name="hip_angle",
            min_value=160.0,
            max_value=180.0,
            description="Controlled foot return to standing position (provisional).",
        ),
        joint_angle_rules=[
            JointAngleRule(
                joint_name="hip",
                role="primary",
                start_angle_min=160.0,
                start_angle_max=180.0,
                peak_angle_min=85.0,
                peak_angle_max=110.0,
                min_valid_rom=45.0,
            ),
        ],
        repetition_hysteresis_degrees=6.0,
        quality_rules=QualityRuleSet(
            min_rep_duration_sec=1.0,
            max_rep_duration_sec=10.0,
            max_trunk_lean_degrees=15.0,
            min_confidence=0.65,
            min_valid_frame_ratio=0.65,
        ),
        observable_movement_errors=[
            "torso_lean",
            "incomplete_knee_raise",
            "rapid_foot_return",
            "unreliable_landmarks",
        ],
        confidence_requirements=0.65,
        thresholds_are_provisional=True,
        threshold_provenance_note=PROVISIONAL_THRESHOLD_NOTE,
        safety_limitations=[
            "Stand near a sturdy chair or counter for balance support if needed.",
            "2D estimation only; not a clinically validated balance or gait assessment.",
        ],
        instructional_images=build_instructional_image_refs(
            "standing_march",
            [
                ("setup", "Stand tall facing the camera with full torso and knees visible."),
                ("start", "Keep both feet planted hip-width apart and torso upright."),
                ("peak", "Lift one knee smoothly toward hip height (85–110°)."),
                ("return", "Lower your foot slowly back to standing before switching legs."),
            ],
        ),
        config_version="1.0.0",
    )
