"""Medical OCR package exposing the isolated subprocess OCR service interface."""

from raha_ai_engine.medical_ocr.ocr_service import (
    SubprocessOCRService,
    resolve_ocr_python_executable,
)
from raha_ai_engine.medical_ocr.worker_protocol import (
    ExtractionMethod,
    OCRPageResult,
    OCRServiceProtocol,
    OCRTextLine,
    OCRWorkerRequest,
    OCRWorkerResponse,
)

__all__ = [
    "ExtractionMethod",
    "OCRPageResult",
    "OCRServiceProtocol",
    "OCRTextLine",
    "OCRWorkerRequest",
    "OCRWorkerResponse",
    "SubprocessOCRService",
    "resolve_ocr_python_executable",
]
