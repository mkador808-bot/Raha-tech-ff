"""Unit tests for Phase 2C: 20-Exercise Configuration System & Registry."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
import yaml
from pydantic import ValidationError

from raha_ai_engine.exercises import (
    VALID_POSE_LANDMARKS,
    ExerciseRegistry,
    validate_exercise_landmarks,
)
from raha_ai_engine.schemas.exercise import ExerciseConfig, MovementMode

EXPECTED_20_EXERCISE_IDS: tuple[str, ...] = (
    "seated_knee_extension",
    "straight_leg_raise",
    "supported_squat",
    "standing_hip_abduction",
    "standing_knee_flexion",
    "heel_raises",
    "glute_bridge",
    "shoulder_flexion",
    "shoulder_abduction",
    "ankle_pumps",
    "wall_push_ups",
    "seated_marching",
    "clamshell",
    "side_lying_leg_raise",
    "prone_hip_extension",
    "seated_hamstring_stretch",
    "standing_calf_stretch",
    "biceps_curl",
    "elbow_extension",
    "seated_shoulder_external_rotation",
)


def test_registry_loads_all_20_builtin_exercises() -> None:
    registry = ExerciseRegistry()
    assert len(registry) == 20
    assert tuple(registry.list_ids()) == EXPECTED_20_EXERCISE_IDS
    for exercise_id in EXPECTED_20_EXERCISE_IDS:
        assert exercise_id in registry


@pytest.mark.parametrize("exercise_id", EXPECTED_20_EXERCISE_IDS)
def test_each_exercise_configuration_is_complete_and_valid(exercise_id: str) -> None:
    registry = ExerciseRegistry()
    cfg = registry.get(exercise_id)

    assert isinstance(cfg, ExerciseConfig)
    assert cfg.exercise_id == exercise_id
    assert cfg.exercise_name.strip()
    assert cfg.target_body_region.strip()
    assert len(cfg.relevant_joints) >= 1

    # All landmarks must belong to the canonical 33 MediaPipe Pose landmarks
    assert len(cfg.required_landmarks) >= 3
    assert validate_exercise_landmarks(cfg) == []
    assert set(cfg.required_landmarks).issubset(VALID_POSE_LANDMARKS)

    # Camera requirements & positioning
    assert len(cfg.required_camera_views) >= 1
    assert len(cfg.camera_positioning_instructions.strip()) >= 20

    # Movement phase definitions
    assert cfg.start_phase.min_value <= cfg.start_phase.max_value
    assert cfg.peak_phase.min_value <= cfg.peak_phase.max_value
    assert cfg.return_phase.min_value <= cfg.return_phase.max_value

    # At least one primary joint angle rule
    primary_rules = [r for r in cfg.joint_angle_rules if r.role == "primary"]
    assert len(primary_rules) >= 1

    # Provisional threshold labeling & safety limitations
    assert cfg.thresholds_are_provisional is True
    assert "provisional" in cfg.threshold_provenance_note.lower()
    assert len(cfg.safety_limitations) >= 2

    # Sequential instructional image references (5-6 ordered steps, not fabricated on disk)
    assert 5 <= len(cfg.instructional_images) <= 6
    assert [img.order for img in cfg.instructional_images] == list(
        range(1, len(cfg.instructional_images) + 1)
    )


def test_specialized_movement_modes_for_stretches_and_alternating() -> None:
    registry = ExerciseRegistry()

    for stretch_id in ("seated_hamstring_stretch", "standing_calf_stretch"):
        cfg = registry.get(stretch_id)
        assert cfg.movement_mode == MovementMode.STATIC_STRETCH_HOLD
        assert cfg.quality_rules.min_hold_duration_sec >= 15.0

    marching = registry.get("seated_marching")
    assert marching.movement_mode == MovementMode.ALTERNATING_BILATERAL


def test_clinician_threshold_overrides_do_not_mutate_defaults() -> None:
    registry = ExerciseRegistry()
    original = registry.get("seated_knee_extension")
    assert original.thresholds_are_provisional is True
    assert original.peak_phase.min_value == pytest.approx(155.0)

    customized = registry.get_with_overrides(
        "seated_knee_extension",
        overrides={
            "peak_phase": {"min_value": 140.0, "max_value": 175.0},
            "confidence_requirements": 0.7,
        },
    )
    assert customized.thresholds_are_provisional is False
    assert customized.peak_phase.min_value == pytest.approx(140.0)
    assert customized.confidence_requirements == pytest.approx(0.7)

    # Registry default must remain untouched
    refetched = registry.get("seated_knee_extension")
    assert refetched.thresholds_are_provisional is True
    assert refetched.peak_phase.min_value == pytest.approx(155.0)


def test_external_yaml_and_json_exercise_registration(tmp_path: Path) -> None:
    registry = ExerciseRegistry()
    base_data = registry.get("biceps_curl").model_dump(mode="json")

    # Register new exercise from YAML
    yaml_data = dict(base_data)
    yaml_data["exercise_id"] = "custom_wrist_flexion_demo"
    yaml_data["exercise_name"] = "Custom Wrist Flexion Demo"
    yaml_file = tmp_path / "custom_exercise.yaml"
    yaml_file.write_text(yaml.safe_dump(yaml_data), encoding="utf-8")

    loaded_yaml = registry.register_from_file(yaml_file)
    assert loaded_yaml.exercise_id == "custom_wrist_flexion_demo"
    assert "custom_wrist_flexion_demo" in registry

    # Register new exercise from JSON
    json_data = dict(base_data)
    json_data["exercise_id"] = "custom_shoulder_press_demo"
    json_data["exercise_name"] = "Custom Shoulder Press Demo"
    json_file = tmp_path / "custom_exercise.json"
    json_file.write_text(json.dumps(json_data), encoding="utf-8")

    loaded_json = registry.register_from_file(json_file)
    assert loaded_json.exercise_id == "custom_shoulder_press_demo"
    assert len(registry) == 22


def test_invalid_configurations_and_errors_are_rejected() -> None:
    registry = ExerciseRegistry()
    base = registry.get("seated_knee_extension").model_dump()

    # Unknown landmark rejected by registry
    bad_lm = dict(base)
    bad_lm["exercise_id"] = "bad_landmark_ex"
    bad_lm["required_landmarks"] = ["right_hip", "not_a_real_landmark"]
    with pytest.raises(ValueError, match="unknown MediaPipe landmark"):
        registry.register(ExerciseConfig.model_validate(bad_lm))

    # Inverted phase threshold rejected by Pydantic
    bad_phase = dict(base)
    bad_phase["start_phase"] = {
        "metric_name": "knee_angle",
        "min_value": 120.0,
        "max_value": 80.0,
        "description": "invalid",
    }
    with pytest.raises(ValidationError):
        ExerciseConfig.model_validate(bad_phase)

    # Inverted min/max rep duration rejected by Pydantic
    bad_dur = dict(base)
    bad_dur["quality_rules"] = dict(base["quality_rules"], min_rep_duration_sec=15.0, max_rep_duration_sec=5.0)
    with pytest.raises(ValidationError):
        ExerciseConfig.model_validate(bad_dur)

    # Duplicate exercise ID rejected unless overwrite=True
    with pytest.raises(ValueError, match="already registered"):
        registry.register(registry.get("seated_knee_extension"))

    # Unknown exercise lookup raises KeyError
    with pytest.raises(KeyError):
        registry.get("nonexistent_exercise")
