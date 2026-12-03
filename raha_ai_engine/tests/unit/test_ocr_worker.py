"""Unit tests for `raha_ai_engine.medical_ocr.ocr_worker` and protocol contracts.

Tests that directly invoke PyMuPDF run inside `.venv-ocr` (automatically skipped
when pytest is executed from the main `.venv` where PyMuPDF is intentionally
not installed).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pytest
from PIL import Image, ImageDraw

from raha_ai_engine.medical_ocr.arabic_text import normalize_pdf_extracted_text
from raha_ai_engine.medical_ocr.ocr_worker import (
    _is_meaningful_native_text,
    _normalize_languages,
    process_request,
)
from raha_ai_engine.medical_ocr.worker_protocol import (
    OCRTextLine,
    OCRWorkerRequest,
    OCRWorkerResponse,
)


def _find_arabic_font_path() -> Path | None:
    """Locate a standard Windows/Linux TTF font with Arabic glyph coverage."""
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


def _make_text_image(path: Path, text: str, size: tuple[int, int] = (900, 260)) -> Path:
    img = Image.new("RGB", size, color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.text((40, 90), text, fill=(0, 0, 0))
    img.save(path, format="PNG")
    return path


def test_protocol_defaults_and_bbox_alias() -> None:
    req = OCRWorkerRequest(input_path="sample.pdf")
    assert req.languages == ["ar", "en"]
    assert 200 <= req.pdf_dpi <= 300

    # Verify backwards-compatible `bbox` alias maps to `bounding_box`
    line = OCRTextLine.model_validate(
        {
            "text": "Knee Flexion 95 deg",
            "confidence": 0.94,
            "bbox": [[0.0, 0.0], [10.0, 0.0], [10.0, 10.0], [0.0, 10.0]],
            "page_number": 2,
            "extraction_method": "easyocr",
        }
    )
    assert line.bounding_box == line.bbox
    assert line.page_number == 2
    assert line.extraction_method == "easyocr"


def test_normalize_languages_defaults_to_ar_en() -> None:
    assert _normalize_languages(None) == ["ar", "en"]
    assert _normalize_languages([]) == ["ar", "en"]
    assert _normalize_languages([" AR ", "En"]) == ["ar", "en"]


def test_meaningful_native_text_heuristic() -> None:
    rich_line = [
        OCRTextLine(
            text="Orthopedic Rehabilitation Discharge Summary",
            confidence=1.0,
            page_number=1,
            extraction_method="native_pdf",
        )
    ]
    tiny_page_num = [
        OCRTextLine(
            text="1",
            confidence=1.0,
            page_number=1,
            extraction_method="native_pdf",
        )
    ]
    assert _is_meaningful_native_text(rich_line, has_images=False, min_native_text_chars=20)
    assert not _is_meaningful_native_text(
        tiny_page_num, has_images=True, min_native_text_chars=20
    )


def test_missing_file_returns_structured_error(tmp_path: Path) -> None:
    missing = tmp_path / "does_not_exist.pdf"
    resp = process_request(OCRWorkerRequest(input_path=str(missing)))
    assert resp.success is False
    assert resp.page_count == 0
    assert resp.error is not None
    assert "does not exist" in resp.error.lower()


def test_unsupported_extension_returns_structured_error(tmp_path: Path) -> None:
    bad_file = tmp_path / "notes.xyz"
    bad_file.write_text("hello", encoding="utf-8")
    resp = process_request(OCRWorkerRequest(input_path=str(bad_file)))
    assert resp.success is False
    assert resp.error is not None
    assert "unsupported" in resp.error.lower()


def test_image_ocr_with_mocked_easyocr(tmp_path: Path) -> None:
    img_path = _make_text_image(tmp_path / "report.png", "KNEE ROM 110")

    fake_lines = [
        OCRTextLine(
            text="KNEE ROM 110",
            confidence=0.92,
            bounding_box=[[10.0, 10.0], [200.0, 10.0], [200.0, 40.0], [10.0, 40.0]],
            page_number=1,
            extraction_method="easyocr",
        )
    ]

    with patch(
        "raha_ai_engine.medical_ocr.ocr_worker._run_easyocr_on_rgb_array",
        return_value=fake_lines,
    ) as mock_ocr:
        resp = process_request(OCRWorkerRequest(input_path=str(img_path)))

    mock_ocr.assert_called_once()
    assert resp.success is True
    assert resp.ocr_engine_used == "easyocr"
    assert resp.page_count == 1
    assert resp.raw_text == "KNEE ROM 110"
    assert resp.lines[0].page_number == 1
    assert resp.lines[0].extraction_method == "easyocr"
    assert resp.average_confidence == pytest.approx(0.92)


def test_pymupdf_english_and_arabic_native_pdf(tmp_path: Path) -> None:
    pymupdf = pytest.importorskip("pymupdf")

    # 1. English native text PDF
    en_pdf = tmp_path / "english_native.pdf"
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Raha Tech Physiotherapy Knee Rehabilitation Report")
    doc.save(str(en_pdf))
    doc.close()

    resp_en = process_request(OCRWorkerRequest(input_path=str(en_pdf)))
    assert resp_en.success is True
    assert resp_en.ocr_engine_used == "native_pdf"
    assert resp_en.page_count == 1
    assert "Physiotherapy" in resp_en.raw_text
    assert all(line.extraction_method == "native_pdf" for line in resp_en.lines)
    assert all(line.page_number == 1 for line in resp_en.lines)

    # 2. Arabic native text PDF (requires a TTF font with Arabic glyphs)
    font_path = _find_arabic_font_path()
    if font_path is None:
        pytest.skip("No Arabic-capable TrueType font found on this system.")

    ar_pdf = tmp_path / "arabic_native.pdf"
    doc_ar = pymupdf.open()
    page_ar = doc_ar.new_page()
    page_ar.insert_text(
        (72, 100),
        "تقرير العلاج الطبيعي وتأهيل مفصل الركبة",
        fontname="arfont",
        fontfile=str(font_path),
        fontsize=14,
    )
    doc_ar.save(str(ar_pdf))
    doc_ar.close()

    resp_ar = process_request(OCRWorkerRequest(input_path=str(ar_pdf)))
    assert resp_ar.success is True
    assert resp_ar.ocr_engine_used == "native_pdf"
    assert resp_ar.raw_text == "تقرير العلاج الطبيعي وتأهيل مفصل الركبة"


def test_arabic_pdf_normalization_and_rtl_reordering() -> None:
    # 1. Exact PyMuPDF visual-order Presentation Forms regression case
    visual_arabic = "ﺓﺏﻙﺭﻝﺍ ﻝﺹﻑﻡ ﻝﻱﻩﺃﺕﻭ ﻱﻉﻱﺏﻁﻝﺍ ﺝﺍﻝﻉﻝﺍ ﺭﻱﺭﻕﺕ"
    assert (
        normalize_pdf_extracted_text(visual_arabic)
        == "تقرير العلاج الطبيعي وتأهيل مفصل الركبة"
    )

    # 2. NBSP (U+00A0) and horizontal whitespace normalization preserving line breaks
    nbsp_visual_arabic = (
        "ﺓﺏﻙﺭﻝﺍ\u00a0ﻝﺹﻑﻡ\u00a0ﻝﻱﻩﺃﺕﻭ\u00a0ﻱﻉﻱﺏﻁﻝﺍ\u00a0ﺝﺍﻝﻉﻝﺍ\u00a0ﺭﻱﺭﻕﺕ"
        "\n"
        "Knee\u00a0ROM\u2009110"
    )
    assert (
        normalize_pdf_extracted_text(nbsp_visual_arabic)
        == "تقرير العلاج الطبيعي وتأهيل مفصل الركبة\nKnee ROM 110"
    )

    # 3. Lam-alef ligature (U+FEFC) must remain 'لا', NOT flip to 'ال'
    visual_with_ligature = "\uFE9F\uFEFC\uFECB\uFEDF\uFE8D"  # visual 'ﺝﻼﻉﻝﺍ'
    assert normalize_pdf_extracted_text(visual_with_ligature) == "العلاج"

    # 4. Mixed RTL Arabic + English + numbers (LTR tokens stay unreversed)
    mixed_rtl = "2026 ﺓﺏﻙﺭﻝﻝ MRI ﺭﻱﺭﻕﺕ"
    assert normalize_pdf_extracted_text(mixed_rtl) == "تقرير MRI للركبة 2026"

    # 5. Arabic name inside an English sentence (must not reverse English or split Arabic)
    mixed_ltr = "Patient: ﺩﻡﺡﺃ ﻱﻝﻉ - Knee ROM 110"
    assert normalize_pdf_extracted_text(mixed_ltr) == "Patient: علي أحمد - Knee ROM 110"

    # 6. Multiple Arabic words inside an English sentence with acronyms and numbers
    multi_word_embedded = (
        "Clinic Note (ACL): ﻱﻉﻱﺏﻁﻝﺍ ﺝﺍﻝﻉﻝﺍ ﺭﻱﺭﻕﺕ - Session 3 / ROM 105 deg"
    )
    assert (
        normalize_pdf_extracted_text(multi_word_embedded)
        == "Clinic Note (ACL): تقرير العلاج الطبيعي - Session 3 / ROM 105 deg"
    )

    # 7. Two separate Arabic spans around English acronyms & numbers on one line
    dual_spans = "Dr. ﺩﻡﺡﺃ (PT-2026) / Patient: ﻱﻝﻉ - MRI C5-C6"
    assert (
        normalize_pdf_extracted_text(dual_spans)
        == "Dr. أحمد (PT-2026) / Patient: علي - MRI C5-C6"
    )

    # 8. Arabic text containing hamza variants and combining diacritics
    hamza_and_diacritics = "ﻝ\u0652ﻱﻩ\u064eﺃﺕ\u064e ﺀﺍﻑﺵ ﻥﻭﺅﺵ"
    assert (
        normalize_pdf_extracted_text(hamza_and_diacritics)
        == "شؤون شفاء تَأهَيلْ"
    )

    # 9. Already-logical Arabic text (no Presentation Forms) must NOT be reversed
    logical_arabic = "تقرير العلاج الطبيعي وتأهيل مفصل الركبة"
    assert normalize_pdf_extracted_text(logical_arabic) == logical_arabic

    # 10. Pure English text must remain completely untouched
    english = "Raha Tech Physiotherapy Report (ROM: 105-115 deg)"
    assert normalize_pdf_extracted_text(english) == english


def test_pymupdf_mixed_pdf_and_multipage_order(tmp_path: Path) -> None:
    pymupdf = pytest.importorskip("pymupdf")

    scan_img = _make_text_image(tmp_path / "scan_page.png", "SCANNED PAGE CONTENT")
    mixed_pdf = tmp_path / "mixed.pdf"
    doc = pymupdf.open()
    p1 = doc.new_page()
    p1.insert_text((72, 72), "Page One Native Selectable Physiotherapy Notes")
    p2 = doc.new_page()
    p2.insert_image(p2.rect, filename=str(scan_img))
    doc.save(str(mixed_pdf))
    doc.close()

    def _fake_easyocr(rgb_array: np.ndarray, *, languages, use_gpu, page_number: int):
        assert rgb_array.ndim == 3 and rgb_array.shape[2] == 3
        assert languages == ["ar", "en"]
        return [
            OCRTextLine(
                text=f"SCANNED PAGE {page_number}",
                confidence=0.88,
                bounding_box=[[0.0, 0.0], [50.0, 0.0], [50.0, 20.0], [0.0, 20.0]],
                page_number=page_number,
                extraction_method="easyocr",
            )
        ]

    with patch(
        "raha_ai_engine.medical_ocr.ocr_worker._run_easyocr_on_rgb_array",
        side_effect=_fake_easyocr,
    ):
        resp = process_request(OCRWorkerRequest(input_path=str(mixed_pdf)))

    assert resp.success is True
    assert resp.ocr_engine_used == "hybrid_pdf"
    assert resp.page_count == 2
    assert len(resp.pages) == 2
    assert resp.pages[0].page_number == 1
    assert resp.pages[0].extraction_method == "native_pdf"
    assert resp.pages[1].page_number == 2
    assert resp.pages[1].extraction_method == "easyocr"
    assert "SCANNED PAGE 2" in resp.raw_text


def test_pymupdf_error_cases_invalid_empty_encrypted_and_page_failure(tmp_path: Path) -> None:
    pymupdf = pytest.importorskip("pymupdf")

    # Invalid PDF
    invalid_pdf = tmp_path / "corrupt.pdf"
    invalid_pdf.write_bytes(b"not a pdf at all %%%")
    resp_invalid = process_request(OCRWorkerRequest(input_path=str(invalid_pdf)))
    assert resp_invalid.success is False
    assert resp_invalid.error is not None

    # Empty 0-byte PDF
    empty_pdf = tmp_path / "empty.pdf"
    empty_pdf.write_bytes(b"")
    resp_empty = process_request(OCRWorkerRequest(input_path=str(empty_pdf)))
    assert resp_empty.success is False
    assert "empty" in (resp_empty.error or "").lower()

    # Password-protected PDF
    locked_pdf = tmp_path / "locked.pdf"
    doc = pymupdf.open()
    p = doc.new_page()
    p.insert_text((72, 72), "Confidential clinical note")
    doc.save(
        str(locked_pdf),
        encryption=pymupdf.PDF_ENCRYPT_AES_256,
        user_pw="patient123",
        owner_pw="owner123",
    )
    doc.close()

    resp_locked = process_request(OCRWorkerRequest(input_path=str(locked_pdf)))
    assert resp_locked.success is False
    assert "password" in (resp_locked.error or "").lower()

    # Simulated page processing error must NOT be silently ignored
    valid_pdf = tmp_path / "page_err.pdf"
    doc2 = pymupdf.open()
    doc2.new_page()  # blank scanned-like page
    doc2.save(str(valid_pdf))
    doc2.close()

    with patch(
        "raha_ai_engine.medical_ocr.ocr_worker._render_pdf_page_to_rgb",
        side_effect=RuntimeError("Simulated rasterization crash"),
    ):
        resp_fail = process_request(OCRWorkerRequest(input_path=str(valid_pdf)))

    assert resp_fail.success is False
    assert resp_fail.failed_pages == [1]
    assert resp_fail.pages[0].extraction_method == "failed"
    assert "Simulated rasterization crash" in (resp_fail.error or "")
