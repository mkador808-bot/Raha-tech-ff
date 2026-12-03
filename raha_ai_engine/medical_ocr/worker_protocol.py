"""Typed JSON protocol and service interface for the isolated OCR worker.

Used by both the main AI Engine (.venv) and the isolated OCR worker (.venv-ocr)
to exchange structured OCR requests and results over stdin/stdout JSON without
introducing a web server or REST API.
"""

from __future__ import annotations

from pathlib import Path
from typing import Literal, Protocol, runtime_checkable
from uuid import uuid4

from pydantic import AliasChoices, BaseModel, Field

ExtractionMethod = Literal["native_pdf", "easyocr"]


class OCRTextLine(BaseModel):
    """Single recognized text item with page provenance, confidence, and coordinates."""

    text: str
    confidence: float = Field(..., ge=0.0, le=1.0)
    bounding_box: list[list[float]] = Field(
        default_factory=list,
        validation_alias=AliasChoices("bounding_box", "bbox"),
        description="Four-corner [x, y] polygon coordinates when available.",
    )
    page_number: int = Field(default=1, ge=1)
    extraction_method: ExtractionMethod = Field(default="easyocr")

    @property
    def bbox(self) -> list[list[float]]:
        """Backwards-compatible alias for `bounding_box`."""
        return self.bounding_box


class OCRPageResult(BaseModel):
    """Structured extraction summary for a single document page."""

    page_number: int = Field(..., ge=1)
    extraction_method: Literal["native_pdf", "easyocr", "failed"]
    raw_text: str = ""
    lines: list[OCRTextLine] = Field(default_factory=list)
    average_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    error: str | None = None


class OCRWorkerRequest(BaseModel):
    """JSON payload sent via stdin from the main engine to the OCR worker."""

    request_id: str = Field(default_factory=lambda: uuid4().hex)
    input_path: str = Field(..., description="Absolute path to an image or PDF file.")
    languages: list[str] = Field(default_factory=lambda: ["ar", "en"])
    use_gpu: bool = Field(default=False)
    detail_level: int = Field(default=1, ge=0, le=1)
    pdf_dpi: int = Field(default=250, ge=150, le=400)
    min_native_text_chars: int = Field(default=20, ge=1, le=500)


class OCRWorkerResponse(BaseModel):
    """JSON payload returned via stdout from the OCR worker to the main engine."""

    request_id: str
    success: bool
    ocr_engine_used: str = "easyocr"
    languages_requested: list[str] = Field(default_factory=list)
    raw_text: str = ""
    lines: list[OCRTextLine] = Field(default_factory=list)
    pages: list[OCRPageResult] = Field(default_factory=list)
    failed_pages: list[int] = Field(default_factory=list)
    average_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    page_count: int = Field(default=0, ge=0)
    error: str | None = None


@runtime_checkable
class OCRServiceProtocol(Protocol):
    """Stable Python interface consumed by the main Raha AI Engine."""

    def extract_text(
        self,
        input_path: str | Path,
        *,
        languages: list[str] | None = None,
        use_gpu: bool | None = None,
        pdf_dpi: int | None = None,
        min_native_text_chars: int | None = None,
    ) -> OCRWorkerResponse:
        """Run OCR on an image or PDF file and return structured results."""
        ...

    def health_check(self) -> bool:
        """Return True if the configured OCR worker environment is reachable."""
        ...
