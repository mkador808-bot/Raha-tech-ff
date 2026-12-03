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
        """Return a deep copy of the registered `ExerciseConfig` by ID."""
        if exercise_id not in self._configs:
            raise KeyError(f"Unknown exercise_id: '{exercise_id}'")
        return self._configs[exercise_id].model_copy(deep=True)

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
