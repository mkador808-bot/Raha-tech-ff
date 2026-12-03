"""Configuration-driven physiotherapy exercise library (Phase 2C)."""

from raha_ai_engine.exercises.definitions import get_all_builtin_exercises
from raha_ai_engine.exercises.exercise_registry import ExerciseRegistry
from raha_ai_engine.exercises.helpers import (
    PROVISIONAL_THRESHOLD_NOTE,
    VALID_POSE_LANDMARKS,
    build_instructional_image_refs,
    validate_exercise_landmarks,
)

__all__ = [
    "ExerciseRegistry",
    "get_all_builtin_exercises",
    "PROVISIONAL_THRESHOLD_NOTE",
    "VALID_POSE_LANDMARKS",
    "build_instructional_image_refs",
    "validate_exercise_landmarks",
]
