"""Registry loader for all 20 built-in Raha Tech physiotherapy exercise configurations."""

from __future__ import annotations

from raha_ai_engine.exercises.definitions import (
    ankle_pumps,
    biceps_curl,
    clamshell,
    elbow_extension,
    glute_bridge,
    heel_raises,
    prone_hip_extension,
    seated_hamstring_stretch,
    seated_knee_extension,
    seated_marching,
    seated_shoulder_external_rotation,
    shoulder_abduction,
    shoulder_flexion,
    side_lying_leg_raise,
    standing_calf_stretch,
    standing_hip_abduction,
    standing_knee_flexion,
    straight_leg_raise,
    supported_squat,
    wall_push_ups,
)
from raha_ai_engine.schemas.exercise import ExerciseConfig


def get_all_builtin_exercises() -> list[ExerciseConfig]:
    """Return all 20 independent built-in exercise configurations in canonical order."""
    return [
        seated_knee_extension.get_config(),
        straight_leg_raise.get_config(),
        supported_squat.get_config(),
        standing_hip_abduction.get_config(),
        standing_knee_flexion.get_config(),
        heel_raises.get_config(),
        glute_bridge.get_config(),
        shoulder_flexion.get_config(),
        shoulder_abduction.get_config(),
        ankle_pumps.get_config(),
        wall_push_ups.get_config(),
        seated_marching.get_config(),
        clamshell.get_config(),
        side_lying_leg_raise.get_config(),
        prone_hip_extension.get_config(),
        seated_hamstring_stretch.get_config(),
        standing_calf_stretch.get_config(),
        biceps_curl.get_config(),
        elbow_extension.get_config(),
        seated_shoulder_external_rotation.get_config(),
    ]
