"""Shared helpers for building validated ExerciseConfig definitions."""

from __future__ import annotations

from raha_ai_engine.computer_vision.landmark_detector import POSE_LANDMARK_NAMES
from raha_ai_engine.schemas.exercise import ExerciseConfig, InstructionalImageReference

VALID_POSE_LANDMARKS: frozenset[str] = frozenset(POSE_LANDMARK_NAMES)

PROVISIONAL_THRESHOLD_NOTE = (
    "Provisional configurable 2D computer-vision thresholds only; not clinically "
    "validated goniometric targets. Customize per patient under physiotherapist supervision."
)


def build_instructional_image_refs(
    exercise_id: str,
    captions: list[tuple[str, str]],
) -> list[InstructionalImageReference]:
    """Create 5-6 ordered sequential instructional image references without fabricating files.

    Args:
        exercise_id: Canonical exercise identifier (matches folder name under
            `data/exercise_images/<exercise_id>/`).
        captions: Ordered list of `(stage, caption)` tuples.
    """
    refs: list[InstructionalImageReference] = []
    for idx, (stage, caption) in enumerate(captions, start=1):
        filename = f"{idx:02d}_{stage}.png"
        refs.append(
            InstructionalImageReference(
                order=idx,
                stage=stage,  # type: ignore[arg-type]
                filename=filename,
                caption=caption,
                relative_path=f"data/exercise_images/{exercise_id}/{filename}",
                exists_on_disk=False,
            )
        )
    return refs


def validate_exercise_landmarks(config: ExerciseConfig) -> list[str]:
    """Return any unknown landmark names referenced by `config`."""
    unknown: list[str] = []
    for name in (*config.required_landmarks, *config.optional_landmarks):
        if name not in VALID_POSE_LANDMARKS:
            unknown.append(name)
    return unknown
