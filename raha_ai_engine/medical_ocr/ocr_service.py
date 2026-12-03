"""Main-environment OCR service bridging `.venv` to the isolated `.venv-ocr` worker.

The main AI Engine calls `SubprocessOCRService.extract_text(...)` without
importing EasyOCR, PyMuPDF, or `opencv-python-headless` into `.venv`.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

from raha_ai_engine.config.logging_config import get_logger
from raha_ai_engine.config.settings import PACKAGE_ROOT, RahaSettings, get_settings
from raha_ai_engine.medical_ocr.worker_protocol import (
    OCRServiceProtocol,
    OCRWorkerRequest,
    OCRWorkerResponse,
)

logger = get_logger(__name__)


def resolve_ocr_python_executable(
    configured_path: Path | None = None,
    workspace_root: Path | None = None,
) -> Path | None:
    """Locate the Python interpreter for the isolated `.venv-ocr` environment."""
    if configured_path is not None:
        return configured_path if configured_path.exists() else None

    root = workspace_root or PACKAGE_ROOT.parent
    candidates = [
        root / ".venv-ocr" / "Scripts" / "python.exe",  # Windows
        root / ".venv-ocr" / "bin" / "python",          # Linux/macOS
        PACKAGE_ROOT / ".venv-ocr" / "Scripts" / "python.exe",
        PACKAGE_ROOT / ".venv-ocr" / "bin" / "python",
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate
    return None


class SubprocessOCRService(OCRServiceProtocol):
    """Invokes `raha_ai_engine.medical_ocr.ocr_worker` inside `.venv-ocr` via JSON stdin/stdout."""

    def __init__(
        self,
        settings: RahaSettings | None = None,
        ocr_python_executable: str | Path | None = None,
        timeout_sec: int | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        explicit_path = (
            Path(ocr_python_executable)
            if ocr_python_executable is not None
            else self._settings.raha_ocr_python_executable
        )
        self._explicit_python = explicit_path
        self._timeout_sec = (
            timeout_sec
            if timeout_sec is not None
            else self._settings.raha_ocr_worker_timeout_sec
        )

    @property
    def ocr_python_path(self) -> Path | None:
        return resolve_ocr_python_executable(self._explicit_python)

    def _build_worker_env(self) -> dict[str, str]:
        """Configure PYTHONPATH and UTF-8 stdio for reliable Arabic/English JSON IPC."""
        env = os.environ.copy()
        repo_root = str(PACKAGE_ROOT.parent)
        existing_pythonpath = env.get("PYTHONPATH", "")
        if repo_root not in existing_pythonpath.split(os.pathsep):
            env["PYTHONPATH"] = (
                f"{repo_root}{os.pathsep}{existing_pythonpath}"
                if existing_pythonpath
                else repo_root
            )
        env["PYTHONUTF8"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"
        return env

    def health_check(self) -> bool:
        """Verify that `.venv-ocr` exists and can import `cv2`, `easyocr`, and `pymupdf`."""
        python_exe = self.ocr_python_path
        if python_exe is None:
            return False
        try:
            proc = subprocess.run(
                [str(python_exe), "-c", "import cv2, easyocr, pymupdf"],
                capture_output=True,
                text=True,
                timeout=30,
                check=False,
                env=self._build_worker_env(),
            )
            return proc.returncode == 0
        except (OSError, subprocess.SubprocessError):
            return False

    def extract_text(
        self,
        input_path: str | Path,
        *,
        languages: list[str] | None = None,
        use_gpu: bool | None = None,
        pdf_dpi: int | None = None,
        min_native_text_chars: int | None = None,
    ) -> OCRWorkerResponse:
        """Execute OCR in `.venv-ocr` via JSON stdin/stdout and return validated output."""
        resolved_languages = languages or self._settings.ocr_language_list or ["ar", "en"]
        resolved_gpu = (
            use_gpu if use_gpu is not None else self._settings.raha_ocr_use_gpu
        )
        resolved_dpi = (
            pdf_dpi if pdf_dpi is not None else self._settings.raha_ocr_pdf_dpi
        )
        resolved_min_chars = (
            min_native_text_chars
            if min_native_text_chars is not None
            else self._settings.raha_ocr_min_native_text_chars
        )

        request = OCRWorkerRequest(
            input_path=str(Path(input_path).resolve()),
            languages=resolved_languages,
            use_gpu=resolved_gpu,
            pdf_dpi=resolved_dpi,
            min_native_text_chars=resolved_min_chars,
        )

        python_exe = self.ocr_python_path
        if python_exe is None:
            return OCRWorkerResponse(
                request_id=request.request_id,
                success=False,
                languages_requested=request.languages,
                page_count=0,
                error=(
                    "Isolated OCR environment (.venv-ocr) not found. "
                    "Create .venv-ocr with raha_ai_engine/requirements-ocr.txt or set "
                    "RAHA_OCR_PYTHON_EXECUTABLE."
                ),
            )

        logger.info("Dispatching OCR request %s to isolated worker.", request.request_id)
        try:
            proc = subprocess.run(
                [str(python_exe), "-m", "raha_ai_engine.medical_ocr.ocr_worker"],
                input=request.model_dump_json(),
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=self._timeout_sec,
                check=False,
                env=self._build_worker_env(),
            )
        except subprocess.TimeoutExpired:
            return OCRWorkerResponse(
                request_id=request.request_id,
                success=False,
                languages_requested=request.languages,
                page_count=0,
                error=f"OCR worker timed out after {self._timeout_sec}s.",
            )
        except OSError as exc:
            return OCRWorkerResponse(
                request_id=request.request_id,
                success=False,
                languages_requested=request.languages,
                page_count=0,
                error=f"Failed to launch OCR worker process: {exc}",
            )

        stdout_text = (proc.stdout or "").strip()
        if not stdout_text:
            stderr_summary = (proc.stderr or "").strip()[:500]
            return OCRWorkerResponse(
                request_id=request.request_id,
                success=False,
                languages_requested=request.languages,
                page_count=0,
                error=(
                    f"OCR worker exited with code {proc.returncode} and empty stdout. "
                    f"stderr: {stderr_summary}"
                ),
            )

        last_line = stdout_text.splitlines()[-1]
        try:
            return OCRWorkerResponse.model_validate_json(last_line)
        except Exception as exc:
            return OCRWorkerResponse(
                request_id=request.request_id,
                success=False,
                languages_requested=request.languages,
                page_count=0,
                error=f"Failed to parse OCR worker JSON response: {exc}",
            )
