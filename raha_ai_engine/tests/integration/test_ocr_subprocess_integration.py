"""End-to-end subprocess integration tests for the isolated OCR architecture.

Workflow verified (executed from Main `.venv`):
    Main `.venv` -> SubprocessOCRService -> `.venv-ocr` -> ocr_worker.py
    -> Real PyMuPDF + Real EasyOCR (`['ar', 'en']`) -> JSON stdout -> Main `.venv`

All temporary test PDFs and images are generated using Main `.venv` dependencies
only (`reportlab`, `Pillow`, `pypdf`) so `.venv` never requires PyMuPDF or EasyOCR.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfReader, PdfWriter
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from raha_ai_engine.medical_ocr import (
    OCRWorkerResponse,
    SubprocessOCRService,
    resolve_ocr_python_executable,
)


def _find_ttf_font() -> Path | None:
    """Locate a system TrueType font with both Latin and Arabic glyph support."""
    candidates = [
        Path(r"C:\Windows\Fonts\arial.ttf"),
        Path(r"C:\Windows\Fonts\tahoma.ttf"),
        Path(r"C:\Windows\Fonts\segoeui.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    ]
    for path in candidates:
        if path.exists():
            return path
    return None


def _render_text_png(
    output_path: Path,
    lines: list[str],
    *,
    font_size: int = 44,
    size: tuple[int, int] = (1200, 420),
) -> Path:
    """Render high-contrast text onto a white PNG image for real EasyOCR testing."""
    img = Image.new("RGB", size, color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    font_path = _find_ttf_font()
    if font_path is not None:
        font = ImageFont.truetype(str(font_path), size=font_size)
    else:
        font = ImageFont.load_default()

    y = 70
    for line in lines:
        draw.text((60, y), line, fill=(0, 0, 0), font=font)
        y += font_size + 30
    img.save(output_path, format="PNG")
    return output_path


def _create_english_text_pdf(output_path: Path, lines: list[str]) -> Path:
    c = canvas.Canvas(str(output_path))
    c.setFont("Helvetica", 14)
    y = 760
    for line in lines:
        c.drawString(72, y, line)
        y -= 24
    c.save()
    return output_path


def _create_arabic_text_pdf(output_path: Path, lines: list[str]) -> Path:
    """Create a valid RTL Arabic native PDF using ReportLab.

    ReportLab's low-level `canvas.drawString()` lays glyphs left-to-right without
    a BiDi engine. Placing characters in visual LTR order (`line[::-1]`) positions
    the first Arabic letter on the right and the last letter on the left, matching
    real RTL Arabic PDFs produced by Word/Chrome/LibreOffice so PyMuPDF extracts
    the logical Arabic reading order natively.
    """
    font_path = _find_ttf_font()
    if font_path is None:
        pytest.skip("No Arabic-capable TrueType font available on this system.")
    font_name = "RahaArabicTestFont"
    if font_name not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(font_name, str(font_path)))

    c = canvas.Canvas(str(output_path))
    c.setFont(font_name, 16)
    y = 760
    for line in lines:
        c.drawString(72, y, line[::-1])
        y -= 28
    c.save()
    return output_path


def _create_scanned_pdf_from_images(output_path: Path, image_paths: list[Path]) -> Path:
    """Create a PDF whose pages contain ONLY raster images (zero selectable text)."""
    c = canvas.Canvas(str(output_path))
    for img_path in image_paths:
        c.drawImage(str(img_path), 40, 260, width=515, height=220, preserveAspectRatio=True)
        c.showPage()
    c.save()
    return output_path


def _create_mixed_pdf(output_path: Path, native_lines: list[str], scan_image: Path) -> Path:
    """Create a 2-page PDF: Page 1 native text, Page 2 scanned image."""
    c = canvas.Canvas(str(output_path))
    c.setFont("Helvetica", 14)
    y = 760
    for line in native_lines:
        c.drawString(72, y, line)
        y -= 24
    c.showPage()
    c.drawImage(str(scan_image), 40, 260, width=515, height=220, preserveAspectRatio=True)
    c.showPage()
    c.save()
    return output_path


@pytest.fixture(scope="module")
def ocr_service() -> SubprocessOCRService:
    """Provide a real SubprocessOCRService pointing to `.venv-ocr`."""
    exe = resolve_ocr_python_executable()
    if exe is None:
        pytest.skip(
            "Isolated `.venv-ocr` environment not found; skipping live OCR integration tests."
        )
    service = SubprocessOCRService(ocr_python_executable=exe, timeout_sec=180)
    if not service.health_check():
        pytest.skip(
            f"`{exe}` failed health_check (cv2, easyocr, pymupdf must be installed in .venv-ocr)."
        )
    return service


def test_environment_selection_and_health_check(ocr_service: SubprocessOCRService) -> None:
    exe = ocr_service.ocr_python_path
    assert exe is not None
    assert ".venv-ocr" in str(exe).lower()
    assert ocr_service.health_check() is True


def test_real_image_ocr_english(ocr_service: SubprocessOCRService, tmp_path: Path) -> None:
    img_path = _render_text_png(
        tmp_path / "english_report.png",
        ["RAHA TECH REHAB", "KNEE ROM 110 DEG"],
    )
    resp = ocr_service.extract_text(img_path, languages=["ar", "en"])
    assert isinstance(resp, OCRWorkerResponse)
    assert resp.success is True, f"OCR failed: {resp.error}"
    assert resp.ocr_engine_used == "easyocr"
    assert resp.page_count == 1
    assert len(resp.lines) >= 1
    assert resp.average_confidence > 0.0
    assert all(line.page_number == 1 for line in resp.lines)
    assert all(line.extraction_method == "easyocr" for line in resp.lines)
    assert any(token in resp.raw_text.upper() for token in ("RAHA", "KNEE", "110"))


def test_english_text_based_pdf(ocr_service: SubprocessOCRService, tmp_path: Path) -> None:
    pdf_path = _create_english_text_pdf(
        tmp_path / "en_native.pdf",
        [
            "Raha Tech Physiotherapy Clinic",
            "Diagnosis Draft: Post-ACL Reconstruction Rehabilitation",
            "Measured Knee Flexion ROM: 105 degrees",
        ],
    )
    resp = ocr_service.extract_text(pdf_path, languages=["ar", "en"])
    assert resp.success is True, f"Native English PDF failed: {resp.error}"
    assert resp.ocr_engine_used == "native_pdf"
    assert resp.page_count == 1
    assert "Physiotherapy" in resp.raw_text
    assert "105" in resp.raw_text
    assert all(line.extraction_method == "native_pdf" for line in resp.lines)
    assert all(line.page_number == 1 for line in resp.lines)


def test_arabic_text_based_pdf(ocr_service: SubprocessOCRService, tmp_path: Path) -> None:
    expected_lines = [
        "تقرير العلاج الطبيعي وتأهيل مفصل الركبة",
        "مركز راحة تك للتأهيل الطبي",
    ]
    pdf_path = _create_arabic_text_pdf(tmp_path / "ar_native.pdf", expected_lines)
    resp = ocr_service.extract_text(pdf_path, languages=["ar", "en"])
    assert resp.success is True, f"Native Arabic PDF failed: {resp.error}"
    assert resp.ocr_engine_used == "native_pdf"
    assert resp.page_count == 1
    assert all(line.extraction_method == "native_pdf" for line in resp.lines)
    assert any(word in resp.raw_text for word in ("تقرير", "العلاج", "راحة"))
    assert expected_lines[0] in resp.raw_text
    assert expected_lines[1] in resp.raw_text


def test_arabic_native_pdf_regression_subprocess_matches_direct_worker(
    ocr_service: SubprocessOCRService, tmp_path: Path
) -> None:
    """Regression test: verify valid RTL Arabic native PDF extracts identically
    via direct `.venv-ocr` worker invocation and `SubprocessOCRService` over UTF-8 JSON.
    """
    import subprocess

    from raha_ai_engine.medical_ocr.worker_protocol import OCRWorkerRequest

    expected_lines = [
        "تقرير العلاج الطبيعي وتأهيل مفصل الركبة",
        "مركز راحة تك للتأهيل الطبي",
    ]
    pdf_path = _create_arabic_text_pdf(tmp_path / "ar_regression.pdf", expected_lines)

    # 1. End-to-end via SubprocessOCRService
    svc_resp = ocr_service.extract_text(pdf_path, languages=["ar", "en"])
    assert svc_resp.success is True, f"SubprocessOCRService failed: {svc_resp.error}"
    assert svc_resp.ocr_engine_used == "native_pdf"

    # 2. Direct worker invocation via stdin/stdout JSON in `.venv-ocr`
    req = OCRWorkerRequest(input_path=str(pdf_path.resolve()), languages=["ar", "en"])
    proc = subprocess.run(
        [str(ocr_service.ocr_python_path), "-m", "raha_ai_engine.medical_ocr.ocr_worker"],
        input=req.model_dump_json(),
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=60,
        check=False,
        env=ocr_service._build_worker_env(),
    )
    assert proc.returncode == 0, f"Direct worker failed: stderr={proc.stderr}"
    direct_resp = OCRWorkerResponse.model_validate_json(proc.stdout.strip().splitlines()[-1])

    assert direct_resp.success is True
    assert direct_resp.ocr_engine_used == "native_pdf"
    assert direct_resp.raw_text == svc_resp.raw_text
    assert svc_resp.raw_text == "\n".join(expected_lines)


def test_real_english_scanned_pdf(ocr_service: SubprocessOCRService, tmp_path: Path) -> None:
    scan_png = _render_text_png(
        tmp_path / "en_scan.png",
        ["PHYSIOTHERAPY REPORT", "SHOULDER FLEXION 140"],
    )
    pdf_path = _create_scanned_pdf_from_images(tmp_path / "en_scanned.pdf", [scan_png])

    resp = ocr_service.extract_text(pdf_path, languages=["ar", "en"], pdf_dpi=250)
    assert resp.success is True, f"Scanned English PDF failed: {resp.error}"
    assert resp.ocr_engine_used == "easyocr"
    assert resp.page_count == 1
    assert len(resp.lines) >= 1
    assert resp.average_confidence > 0.0
    assert all(line.page_number == 1 for line in resp.lines)
    assert all(line.extraction_method == "easyocr" for line in resp.lines)
    assert any(token in resp.raw_text.upper() for token in ("REPORT", "SHOULDER", "140"))


def test_real_arabic_scanned_pdf(ocr_service: SubprocessOCRService, tmp_path: Path) -> None:
    if _find_ttf_font() is None:
        pytest.skip("No Arabic-capable TrueType font available on this system.")

    scan_png = _render_text_png(
        tmp_path / "ar_scan.png",
        ["العلاج الطبيعي", "تاهيل الركبة"],
        font_size=52,
    )
    pdf_path = _create_scanned_pdf_from_images(tmp_path / "ar_scanned.pdf", [scan_png])

    resp = ocr_service.extract_text(pdf_path, languages=["ar", "en"], pdf_dpi=250)
    assert resp.success is True, f"Scanned Arabic PDF failed: {resp.error}"
    assert resp.ocr_engine_used == "easyocr"
    assert resp.page_count == 1
    assert len(resp.lines) >= 1
    assert resp.average_confidence > 0.0
    assert all(line.page_number == 1 for line in resp.lines)
    assert all(line.extraction_method == "easyocr" for line in resp.lines)
    # Verify non-empty Arabic Unicode characters were recognized without translation
    has_arabic = any("\u0600" <= ch <= "\u06ff" for ch in resp.raw_text)
    assert has_arabic, f"Expected Arabic characters in OCR output, got: {resp.raw_text!r}"


def test_real_multipage_scanned_pdf(ocr_service: SubprocessOCRService, tmp_path: Path) -> None:
    png1 = _render_text_png(tmp_path / "page1.png", ["PAGE ONE KNEE REHAB"])
    png2 = _render_text_png(tmp_path / "page2.png", ["PAGE TWO ANKLE PUMPS"])
    pdf_path = _create_scanned_pdf_from_images(tmp_path / "multipage_scanned.pdf", [png1, png2])

    resp = ocr_service.extract_text(pdf_path, languages=["ar", "en"], pdf_dpi=220)
    assert resp.success is True, f"Multi-page scanned PDF failed: {resp.error}"
    assert resp.ocr_engine_used == "easyocr"
    assert resp.page_count == 2
    assert [p.page_number for p in resp.pages] == [1, 2]
    assert all(p.extraction_method == "easyocr" for p in resp.pages)
    assert any(line.page_number == 1 for line in resp.lines)
    assert any(line.page_number == 2 for line in resp.lines)


def test_real_mixed_native_and_scanned_pdf(
    ocr_service: SubprocessOCRService, tmp_path: Path
) -> None:
    png2 = _render_text_png(tmp_path / "mixed_p2.png", ["SCANNED PAGE TWO ROM"])
    pdf_path = _create_mixed_pdf(
        tmp_path / "mixed.pdf",
        ["Page One Native Selectable Medical Summary for Orthopedic Rehab"],
        png2,
    )

    resp = ocr_service.extract_text(pdf_path, languages=["ar", "en"], pdf_dpi=220)
    assert resp.success is True, f"Mixed PDF failed: {resp.error}"
    assert resp.ocr_engine_used == "hybrid_pdf"
    assert resp.page_count == 2
    assert len(resp.pages) == 2
    assert resp.pages[0].page_number == 1
    assert resp.pages[0].extraction_method == "native_pdf"
    assert "Orthopedic" in resp.pages[0].raw_text
    assert resp.pages[1].page_number == 2
    assert resp.pages[1].extraction_method == "easyocr"
    assert len(resp.pages[1].lines) >= 1


def test_subprocess_error_cases(ocr_service: SubprocessOCRService, tmp_path: Path) -> None:
    # 1. Invalid PDF
    bad_pdf = tmp_path / "invalid.pdf"
    bad_pdf.write_bytes(b"corrupted-not-a-pdf-content")
    resp_bad = ocr_service.extract_text(bad_pdf)
    assert resp_bad.success is False
    assert resp_bad.error is not None

    # 2. Empty 0-byte PDF
    empty_pdf = tmp_path / "empty.pdf"
    empty_pdf.write_bytes(b"")
    resp_empty = ocr_service.extract_text(empty_pdf)
    assert resp_empty.success is False
    assert "empty" in (resp_empty.error or "").lower()

    # 3. Password-protected PDF
    plain_pdf = _create_english_text_pdf(tmp_path / "plain.pdf", ["Secret Patient Report"])
    locked_pdf = tmp_path / "locked.pdf"
    writer = PdfWriter()
    for page in PdfReader(str(plain_pdf)).pages:
        writer.add_page(page)
    writer.encrypt("secret123")
    with locked_pdf.open("wb") as fh:
        writer.write(fh)

    resp_locked = ocr_service.extract_text(locked_pdf)
    assert resp_locked.success is False
    assert "password" in (resp_locked.error or "").lower()

    # 4. Missing file
    missing_pdf = tmp_path / "missing_report.pdf"
    resp_missing = ocr_service.extract_text(missing_pdf)
    assert resp_missing.success is False
    assert "does not exist" in (resp_missing.error or "").lower()
