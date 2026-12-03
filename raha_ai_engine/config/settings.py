"""Centralized, validated configuration for Raha Tech AI Engine.

Secrets (API keys) are loaded from environment variables or .env via
pydantic-settings and masked in representations so they are never logged.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PACKAGE_ROOT = Path(__file__).resolve().parent.parent


class RahaSettings(BaseSettings):
    """Application settings loaded from environment variables and .env."""

    model_config = SettingsConfigDict(
        env_file=str(PACKAGE_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # AI Provider
    raha_ai_provider: Literal["openai", "gemini", "mock"] = Field(
        default="mock",
        description="Active LLM provider adapter. 'mock' is for offline testing only.",
    )
    openai_api_key: SecretStr | None = Field(default=None)
    gemini_api_key: SecretStr | None = Field(default=None)
    raha_llm_model: str = Field(default="gpt-4o-mini")
    raha_gemini_model: str = Field(default="gemini-2.0-flash")
    raha_embedding_model: str = Field(
        default="sentence-transformers/all-MiniLM-L6-v2"
    )

    # Directories
    raha_data_dir: Path = Field(default=PACKAGE_ROOT / "data")
    raha_vector_db_path: Path = Field(default=PACKAGE_ROOT / "data" / "chroma_db")
    raha_knowledge_base_dir: Path = Field(
        default=PACKAGE_ROOT / "data" / "knowledge_base"
    )
    raha_exercise_images_dir: Path = Field(
        default=PACKAGE_ROOT / "data" / "exercise_images"
    )
    raha_sample_videos_dir: Path = Field(
        default=PACKAGE_ROOT / "data" / "sample_videos"
    )
    raha_sample_documents_dir: Path = Field(
        default=PACKAGE_ROOT / "data" / "sample_documents"
    )
    raha_models_dir: Path = Field(default=PACKAGE_ROOT / "data" / "models")

    # Computer Vision
    raha_pose_model_path: Path = Field(
        default=PACKAGE_ROOT / "data" / "models" / "pose_landmarker_lite.task"
    )
    raha_hand_model_path: Path = Field(
        default=PACKAGE_ROOT / "data" / "models" / "hand_landmarker.task"
    )
    raha_cv_min_detection_confidence: float = Field(default=0.5, ge=0.0, le=1.0)
    raha_cv_min_tracking_confidence: float = Field(default=0.5, ge=0.0, le=1.0)
    raha_cv_min_landmark_visibility: float = Field(default=0.5, ge=0.0, le=1.0)
    raha_cv_frame_sample_stride: int = Field(default=1, ge=1, le=30)

    # OCR (executed in isolated .venv-ocr via subprocess JSON worker)
    raha_ocr_engine: Literal["easyocr", "paddleocr", "auto"] = Field(default="easyocr")
    raha_ocr_languages: str = Field(default="ar,en")
    raha_ocr_use_gpu: bool = Field(default=False)
    raha_ocr_python_executable: Path | None = Field(
        default=None,
        description="Optional path to .venv-ocr Python executable. Auto-detected if omitted.",
    )
    raha_ocr_worker_timeout_sec: int = Field(default=120, ge=5, le=600)
    raha_ocr_pdf_dpi: int = Field(
        default=250,
        ge=150,
        le=400,
        description="Rendering DPI when rasterizing scanned PDF pages with PyMuPDF.",
    )
    raha_ocr_min_native_text_chars: int = Field(
        default=20,
        ge=1,
        le=500,
        description="Minimum meaningful characters required to treat a PDF page as native text.",
    )

    # RAG
    raha_rag_top_k: int = Field(default=5, ge=1, le=20)
    raha_rag_min_similarity: float = Field(default=0.35, ge=0.0, le=1.0)
    raha_rag_chunk_size: int = Field(default=600, ge=100, le=4000)
    raha_rag_chunk_overlap: int = Field(default=100, ge=0, le=1000)

    # Governance, Privacy & Safety
    raha_log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = Field(
        default="INFO"
    )
    raha_retain_raw_video: bool = Field(
        default=False,
        description="Raw video retention is disabled by default for privacy.",
    )
    raha_default_pain_stop_threshold: int = Field(default=7, ge=1, le=10)
    raha_default_pain_delta_threshold: int = Field(default=3, ge=1, le=10)

    @field_validator(
        "raha_data_dir",
        "raha_vector_db_path",
        "raha_knowledge_base_dir",
        "raha_exercise_images_dir",
        "raha_sample_videos_dir",
        "raha_sample_documents_dir",
        "raha_models_dir",
        "raha_pose_model_path",
        "raha_hand_model_path",
        mode="before",
    )
    @classmethod
    def _resolve_relative_path(cls, value: str | Path) -> Path:
        path = Path(value)
        if not path.is_absolute():
            return (PACKAGE_ROOT / path).resolve()
        return path

    @property
    def ocr_language_list(self) -> list[str]:
        return [lang.strip() for lang in self.raha_ocr_languages.split(",") if lang.strip()]

    def has_live_llm_credentials(self) -> bool:
        """Return True if the selected non-mock provider has a configured API key."""
        if self.raha_ai_provider == "openai":
            return bool(self.openai_api_key and self.openai_api_key.get_secret_value().strip())
        if self.raha_ai_provider == "gemini":
            return bool(self.gemini_api_key and self.gemini_api_key.get_secret_value().strip())
        return False


@lru_cache(maxsize=1)
def get_settings() -> RahaSettings:
    """Return cached singleton settings instance."""
    return RahaSettings()
