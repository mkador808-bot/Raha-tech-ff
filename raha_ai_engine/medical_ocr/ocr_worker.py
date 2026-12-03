"""Subprocess OCR worker executed inside the isolated `.venv-ocr` environment.

Supports:
- Standalone images via EasyOCR (`['ar', 'en']` default).
- Native text-based PDFs via PyMuPDF (`import pymupdf`).
- Scanned PDFs via PyMuPDF page rendering (200-300 DPI) + EasyOCR.
- Multi-page and mixed (native + scanned) PDFs with per-page provenance.

Invocation (managed automatically by `SubprocessOCRService`):
    .venv-ocr/Scripts/python.exe -m raha_ai_engine.medical_ocr.ocr_worker

Protocol:
    - Reads one UTF-8 JSON `OCRWorkerRequest` object from stdin.
    - Writes one UTF-8 JSON `OCRWorkerResponse` object to stdout.
    - All diagnostic logs and third-party warnings are routed to stderr.
    - Never starts a web server or binds a network port.
"""

from __future__ import annotations

import contextlib
import json
import logging
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, UnidentifiedImageError

from raha_ai_engine.medical_ocr.arabic_text import normalize_pdf_extracted_text
from raha_ai_engine.medical_ocr.worker_protocol import (
    OCRPageResult,
    OCRTextLine,
    OCRWorkerRequest,
    OCRWorkerResponse,
)

_PDF_EXTENSIONS = {".pdf"}
_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff", ".webp"}
_DEFAULT_LANGUAGES = ["ar", "en"]

# Dedicated stderr logger so stdout remains strictly valid JSON
_stderr_logger = logging.getLogger("raha_ai_engine.medical_ocr.ocr_worker")
if not _stderr_logger.handlers:
    _handler = logging.StreamHandler(sys.stderr)
    _handler.setFormatter(
        logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    )
    _stderr_logger.addHandler(_handler)
_stderr_logger.setLevel(logging.INFO)
_stderr_logger.propagate = False

# Cache EasyOCR readers within a worker invocation for multi-page efficiency
_READER_CACHE: dict[tuple[tuple[str, ...], bool], Any] = {}


def _normalize_languages(languages: list[str] | None) -> list[str]:
    """Return normalized language list, defaulting to Arabic + English (`['ar', 'en']`)."""
    cleaned = [lang.strip().lower() for lang in (languages or []) if lang and lang.strip()]
    return cleaned if cleaned else list(_DEFAULT_LANGUAGES)


def _get_easyocr_reader(languages: list[str], use_gpu: bool) -> Any:
    """Lazily initialize and cache an EasyOCR reader while redirecting stdout to stderr."""
    resolved = _normalize_languages(languages)
    cache_key = (tuple(resolved), bool(use_gpu))
    if cache_key not in _READER_CACHE:
        with contextlib.redirect_stdout(sys.stderr):
            import easyocr

            _stderr_logger.info(
                "Initializing EasyOCR reader with languages=%s gpu=%s",
                resolved,
                use_gpu,
            )
            _READER_CACHE[cache_key] = easyocr.Reader(
                resolved,
                gpu=use_gpu,
                verbose=False,
            )
    return _READER_CACHE[cache_key]


def _run_easyocr_on_rgb_array(
    image_rgb: np.ndarray,
    *,
    languages: list[str],
    use_gpu: bool,
    page_number: int,
) -> list[OCRTextLine]:
    """Run EasyOCR on an RGB numpy array and return structured `OCRTextLine` items."""
    reader = _get_easyocr_reader(languages, use_gpu)
    with contextlib.redirect_stdout(sys.stderr):
        results = reader.readtext(image_rgb, detail=1)

    lines: list[OCRTextLine] = []
    for bbox, text, confidence in results:
        cleaned = str(text).strip()
        if not cleaned:
            continue
        norm_bbox = [[float(pt[0]), float(pt[1])] for pt in bbox]
        lines.append(
            OCRTextLine(
                text=cleaned,
                confidence=round(max(0.0, min(1.0, float(confidence))), 4),
                bounding_box=norm_bbox,
                page_number=page_number,
                extraction_method="easyocr",
            )
        )
    return lines


def _extract_native_page_lines(page: Any, page_number: int) -> list[OCRTextLine]:
    """Extract selectable text lines and bounding boxes from a PyMuPDF page."""
    lines: list[OCRTextLine] = []
    text_dict = page.get_text("dict")
    for block in text_dict.get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            spans = line.get("spans", [])
            raw_line_text = "".join(span.get("text", "") for span in spans).strip()
            line_text = normalize_pdf_extracted_text(raw_line_text).strip()
            if not line_text:
                continue
            bbox = line.get("bbox")
            polygon: list[list[float]] = []
            if bbox and len(bbox) == 4:
                x0, y0, x1, y1 = (float(v) for v in bbox)
                polygon = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
            lines.append(
                OCRTextLine(
                    text=line_text,
                    confidence=1.0,
                    bounding_box=polygon,
                    page_number=page_number,
                    extraction_method="native_pdf",
                )
            )
    return lines


def _is_meaningful_native_text(
    native_lines: list[OCRTextLine],
    has_images: bool,
    min_native_text_chars: int,
) -> bool:
    """Decide whether a page has enough selectable text to skip scanned-page OCR."""
    combined = " ".join(line.text for line in native_lines).strip()
    if not combined:
        return False
    meaningful_chars = sum(1 for ch in combined if ch.isalnum())
    if meaningful_chars >= min_native_text_chars:
        return True
    # Short pure-text pages with no embedded images (e.g. concise labels/headers)
    if meaningful_chars >= 5 and not has_images:
        return True
    return False


def _render_pdf_page_to_rgb(page: Any, dpi: int) -> np.ndarray:
    """Render a PyMuPDF page to an RGB uint8 numpy array at the requested DPI."""
    import pymupdf

    pixmap = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csRGB, alpha=False)
    if pixmap.width <= 0 or pixmap.height <= 0 or not pixmap.samples:
        raise ValueError("PyMuPDF rendered an empty pixmap for page.")
    array = np.frombuffer(pixmap.samples, dtype=np.uint8).reshape(
        pixmap.height, pixmap.width, 3
    )
    # Copy ensures contiguous, writeable buffer independent of pixmap lifetime
    return np.ascontiguousarray(array)


def _extract_pdf_document(path: Path, request: OCRWorkerRequest) -> OCRWorkerResponse:
    """Process a PDF document with PyMuPDF (native text + scanned-page EasyOCR)."""
    import pymupdf

    languages = _normalize_languages(request.languages)

    if path.stat().st_size == 0:
        return OCRWorkerResponse(
            request_id=request.request_id,
            success=False,
            ocr_engine_used="pymupdf",
            languages_requested=languages,
            page_count=0,
            error="PDF file is empty (0 bytes).",
        )

    try:
        doc = pymupdf.open(str(path))
    except Exception as exc:
        return OCRWorkerResponse(
            request_id=request.request_id,
            success=False,
            ocr_engine_used="pymupdf",
            languages_requested=languages,
            page_count=0,
            error=f"Invalid or corrupted PDF file: {type(exc).__name__}: {exc}",
        )

    try:
        if doc.needs_pass:
            return OCRWorkerResponse(
                request_id=request.request_id,
                success=False,
                ocr_engine_used="pymupdf",
                languages_requested=languages,
                page_count=0,
                error="PDF is password-protected and cannot be processed without decryption.",
            )

        total_pages = doc.page_count
        if total_pages == 0:
            return OCRWorkerResponse(
                request_id=request.request_id,
                success=False,
                ocr_engine_used="pymupdf",
                languages_requested=languages,
                page_count=0,
                error="PDF contains 0 pages (empty PDF).",
            )

        all_lines: list[OCRTextLine] = []
        page_results: list[OCRPageResult] = []
        failed_pages: list[int] = []
        page_errors: list[str] = []
        methods_used: set[str] = set()

        for page_index in range(total_pages):
            page_number = page_index + 1
            try:
                page = doc.load_page(page_index)
                native_lines = _extract_native_page_lines(page, page_number)
                has_images = len(page.get_images(full=False)) > 0

                if _is_meaningful_native_text(
                    native_lines,
                    has_images=has_images,
                    min_native_text_chars=request.min_native_text_chars,
                ):
                    page_lines = native_lines
                    method = "native_pdf"
                else:
                    _stderr_logger.info(
                        "Page %d/%d classified as scanned; rendering at %d DPI for EasyOCR.",
                        page_number,
                        total_pages,
                        request.pdf_dpi,
                    )
                    rgb_array = _render_pdf_page_to_rgb(page, dpi=request.pdf_dpi)
                    page_lines = _run_easyocr_on_rgb_array(
                        rgb_array,
                        languages=languages,
                        use_gpu=request.use_gpu,
                        page_number=page_number,
                    )
                    method = "easyocr"

                methods_used.add(method)
                page_raw_text = "\n".join(item.text for item in page_lines)
                page_avg_conf = (
                    round(
                        sum(item.confidence for item in page_lines) / len(page_lines),
                        4,
                    )
                    if page_lines
                    else 0.0
                )
                page_results.append(
                    OCRPageResult(
                        page_number=page_number,
                        extraction_method=method,
                        raw_text=page_raw_text,
                        lines=page_lines,
                        average_confidence=page_avg_conf,
                    )
                )
                all_lines.extend(page_lines)

            except Exception as exc:
                err_msg = f"Page {page_number}: {type(exc).__name__}: {exc}"
                _stderr_logger.error("Failed processing PDF %s", err_msg)
                failed_pages.append(page_number)
                page_errors.append(err_msg)
                page_results.append(
                    OCRPageResult(
                        page_number=page_number,
                        extraction_method="failed",
                        error=err_msg,
                    )
                )

        if methods_used == {"native_pdf"}:
            engine_used = "native_pdf"
        elif methods_used == {"easyocr"}:
            engine_used = "easyocr"
        elif methods_used == {"native_pdf", "easyocr"}:
            engine_used = "hybrid_pdf"
        else:
            engine_used = "pymupdf"

        raw_text = "\n".join(
            page_res.raw_text for page_res in page_results if page_res.raw_text
        )
        avg_conf = (
            round(sum(item.confidence for item in all_lines) / len(all_lines), 4)
            if all_lines
            else 0.0
        )

        if failed_pages:
            return OCRWorkerResponse(
                request_id=request.request_id,
                success=False,
                ocr_engine_used=engine_used,
                languages_requested=languages,
                raw_text=raw_text,
                lines=all_lines,
                pages=page_results,
                failed_pages=failed_pages,
                average_confidence=avg_conf,
                page_count=total_pages,
                error=(
                    f"Failed to process {len(failed_pages)} PDF page(s) "
                    f"{failed_pages}: {'; '.join(page_errors)}"
                ),
            )

        return OCRWorkerResponse(
            request_id=request.request_id,
            success=True,
            ocr_engine_used=engine_used,
            languages_requested=languages,
            raw_text=raw_text,
            lines=all_lines,
            pages=page_results,
            failed_pages=[],
            average_confidence=avg_conf,
            page_count=total_pages,
        )
    finally:
        doc.close()


def _extract_image_easyocr(path: Path, request: OCRWorkerRequest) -> OCRWorkerResponse:
    """Run EasyOCR on a standalone image file using `.venv-ocr`'s native environment."""
    languages = _normalize_languages(request.languages)

    if path.stat().st_size == 0:
        return OCRWorkerResponse(
            request_id=request.request_id,
            success=False,
            ocr_engine_used="easyocr",
            languages_requested=languages,
            page_count=0,
            error="Image file is empty (0 bytes).",
        )

    try:
        with Image.open(path) as img:
            rgb_array = np.ascontiguousarray(img.convert("RGB"), dtype=np.uint8)
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        return OCRWorkerResponse(
            request_id=request.request_id,
            success=False,
            ocr_engine_used="easyocr",
            languages_requested=languages,
            page_count=0,
            error=f"Failed to decode image file: {type(exc).__name__}: {exc}",
        )

    lines = _run_easyocr_on_rgb_array(
        rgb_array,
        languages=languages,
        use_gpu=request.use_gpu,
        page_number=1,
    )
    raw_text = "\n".join(line.text for line in lines)
    avg_conf = (
        round(sum(line.confidence for line in lines) / len(lines), 4)
        if lines
        else 0.0
    )
    page_result = OCRPageResult(
        page_number=1,
        extraction_method="easyocr",
        raw_text=raw_text,
        lines=lines,
        average_confidence=avg_conf,
    )
    return OCRWorkerResponse(
        request_id=request.request_id,
        success=True,
        ocr_engine_used="easyocr",
        languages_requested=languages,
        raw_text=raw_text,
        lines=lines,
        pages=[page_result],
        failed_pages=[],
        average_confidence=avg_conf,
        page_count=1,
    )


def process_request(request: OCRWorkerRequest) -> OCRWorkerResponse:
    """Dispatch an OCRWorkerRequest to the appropriate PDF or image extractor."""
    languages = _normalize_languages(request.languages)
    path = Path(request.input_path)
    if not path.exists() or not path.is_file():
        return OCRWorkerResponse(
            request_id=request.request_id,
            success=False,
            languages_requested=languages,
            page_count=0,
            error=f"Input file does not exist: {path}",
        )

    suffix = path.suffix.lower()
    try:
        if suffix in _PDF_EXTENSIONS:
            return _extract_pdf_document(path, request)
        if suffix in _IMAGE_EXTENSIONS:
            return _extract_image_easyocr(path, request)
        return OCRWorkerResponse(
            request_id=request.request_id,
            success=False,
            languages_requested=languages,
            page_count=0,
            error=f"Unsupported file extension for OCR worker: '{suffix}'",
        )
    except Exception as exc:
        _stderr_logger.exception("Unhandled error in OCR worker")
        return OCRWorkerResponse(
            request_id=request.request_id,
            success=False,
            languages_requested=languages,
            page_count=0,
            error=f"{type(exc).__name__}: {exc}",
        )


def _configure_utf8_stdio() -> None:
    """Ensure UTF-8 stdio on Windows so Arabic Unicode text is never corrupted."""
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")


def main() -> int:
    """CLI entrypoint reading JSON request from stdin and writing JSON response to stdout."""
    _configure_utf8_stdio()
    raw_input = sys.stdin.read().strip()
    if not raw_input:
        response = OCRWorkerResponse(
            request_id="empty",
            success=False,
            page_count=0,
            error="Empty stdin payload; expected OCRWorkerRequest JSON.",
        )
        sys.stdout.write(response.model_dump_json() + "\n")
        return 1

    try:
        payload = json.loads(raw_input)
        request = OCRWorkerRequest.model_validate(payload)
    except Exception as exc:
        response = OCRWorkerResponse(
            request_id="invalid",
            success=False,
            page_count=0,
            error=f"Invalid OCRWorkerRequest JSON: {exc}",
        )
        sys.stdout.write(response.model_dump_json() + "\n")
        return 1

    response = process_request(request)
    sys.stdout.write(response.model_dump_json() + "\n")
    return 0 if response.success else 1


if __name__ == "__main__":
    raise SystemExit(main())
