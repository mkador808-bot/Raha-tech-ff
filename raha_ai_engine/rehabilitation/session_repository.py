"""Local file-based JSON repository for completed rehabilitation `SessionRecord`s.

SECURITY / PRIVACY NOTICE:
    This local file-based repository is intended for local development, testing,
    and offline demonstrations ONLY. Files are stored as plaintext JSON and are
    NOT encrypted at rest. Production deployments must store patient health data
    in an encrypted, access-controlled backend database.
"""

from __future__ import annotations

import re
from pathlib import Path

from raha_ai_engine.config.settings import get_settings
from raha_ai_engine.schemas.session import SessionRecord

_SAFE_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,63}$")


def validate_identifier(value: str, *, field_name: str = "identifier") -> str:
    """Validate that an external ID is safe for filesystem paths (no traversal)."""
    if not isinstance(value, str) or not _SAFE_ID_RE.fullmatch(value):
        raise ValueError(
            f"Invalid {field_name} '{value}': must match ^[A-Za-z0-9][A-Za-z0-9_-]{{0,63}}$ "
            "with no path separators, spaces, or traversal sequences."
        )
    return value


class LocalSessionRepository:
    """File-based JSON session store partitioned by `patient_id`.

    Layout:
        `<base_dir>/<patient_id>/<session_id>.json`

    NOTE: Local plaintext JSON storage is NOT encrypted for production use.
    """

    def __init__(self, base_dir: str | Path | None = None) -> None:
        root = (
            Path(base_dir)
            if base_dir is not None
            else get_settings().raha_data_dir / "sessions"
        )
        self._base_dir = root.resolve()

    @property
    def base_dir(self) -> Path:
        return self._base_dir

    def _patient_dir(self, patient_id: str) -> Path:
        validate_identifier(patient_id, field_name="patient_id")
        candidate = (self._base_dir / patient_id).resolve()
        if candidate.parent != self._base_dir:
            raise ValueError(f"Unsafe patient_id path resolution: '{patient_id}'")
        return candidate

    def _session_path(self, patient_id: str, session_id: str) -> Path:
        validate_identifier(session_id, field_name="session_id")
        p_dir = self._patient_dir(patient_id)
        candidate = (p_dir / f"{session_id}.json").resolve()
        if candidate.parent != p_dir:
            raise ValueError(f"Unsafe session_id path resolution: '{session_id}'")
        return candidate

    def save(self, record: SessionRecord, *, overwrite: bool = True) -> Path:
        """Persist a `SessionRecord` as UTF-8 JSON under `<base_dir>/<patient_id>/`."""
        target = self._session_path(record.patient_id, record.session_id)
        if target.exists() and not overwrite:
            raise FileExistsError(
                f"Session '{record.session_id}' already exists for patient '{record.patient_id}'."
            )
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = target.with_suffix(".json.tmp")
        tmp_path.write_text(record.model_dump_json(indent=2), encoding="utf-8")
        tmp_path.replace(target)
        return target

    def load(self, patient_id: str, session_id: str) -> SessionRecord:
        """Load and validate a `SessionRecord` for `(patient_id, session_id)`."""
        target = self._session_path(patient_id, session_id)
        if not target.exists():
            raise FileNotFoundError(
                f"Session '{session_id}' not found for patient '{patient_id}'."
            )
        return SessionRecord.model_validate_json(target.read_text(encoding="utf-8"))

    def list_sessions(
        self,
        patient_id: str,
        *,
        exercise_id: str | None = None,
    ) -> list[SessionRecord]:
        """Return all stored sessions for `patient_id` ordered chronologically."""
        p_dir = self._patient_dir(patient_id)
        if not p_dir.exists():
            return []

        records: list[SessionRecord] = []
        for file_path in sorted(p_dir.glob("*.json")):
            rec = SessionRecord.model_validate_json(file_path.read_text(encoding="utf-8"))
            if exercise_id is None or rec.exercise_id == exercise_id:
                records.append(rec)

        records.sort(key=lambda r: r.session_timestamp)
        return records

    def delete(self, patient_id: str, session_id: str) -> bool:
        """Delete a stored session. Returns True if removed, False if it did not exist."""
        target = self._session_path(patient_id, session_id)
        if not target.exists():
            return False
        target.unlink()
        return True

    def list_patient_ids(self) -> list[str]:
        """Return all patient IDs that currently have a directory in the store."""
        if not self._base_dir.exists():
            return []
        return sorted(
            entry.name
            for entry in self._base_dir.iterdir()
            if entry.is_dir() and _SAFE_ID_RE.fullmatch(entry.name)
        )
