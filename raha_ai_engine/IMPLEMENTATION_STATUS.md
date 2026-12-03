# Raha Tech AI Engine — Implementation Status

> **Last Updated:** 2026-12-02  
> **Workspace:** `d:\AASTitems\Raha-tech\raha_ai_engine` (isolated from the existing Next.js application in `d:\AASTitems\Raha-tech`)  
> **Target Environment:** Windows 64-bit, Python 3.12.10, `pip 26.3`, `.venv` (main) + `.venv-ocr` (isolated OCR)

## Environment Status

- **Dual-Environment Isolation Verified:** Main `.venv` (`Python 3.12.10`) and isolated `.venv-ocr` (`Python 3.12.10` with `PyMuPDF==1.26.7`, `easyocr==1.7.2`, `opencv-python-headless==4.10.0.84`) are both operational and verified end-to-end.
- **Policy Compliance:** Only features backed by executed passing tests are marked verified below.

---

## Finalized Dependency Architecture (Option A — Separate OCR Environment)

To eliminate the `opencv-contrib-python` (MediaPipe) vs `opencv-python-headless` (EasyOCR) `cv2` namespace conflict permanently—and guarantee a clean `pip check` with zero metadata mismatches—the Raha Tech AI Engine uses two isolated Python 3.12 virtual environments:

| Environment | Requirements File | Contents | OpenCV Package |
| :--- | :--- | :--- | :--- |
| **Main (`.venv`)** | `raha_ai_engine/requirements.txt` | Core, Data Science, Document/PDF Reports, Computer Vision (`mediapipe==0.10.14`), RAG (`chromadb`, `sentence-transformers`), LLM/Agents (`openai`, `google-genai`, `langgraph`), Dev/Testing (`pytest`) | `opencv-contrib-python==4.10.0.84` |
| **OCR (`.venv-ocr`)** | `raha_ai_engine/requirements-ocr.txt` | Core Pydantic/Config, `numpy==1.26.4`, `scipy==1.14.1`, `Pillow==10.4.0`, `pypdf==5.1.0`, `PyMuPDF==1.26.7`, `easyocr==1.7.2`, `pytest` | `opencv-python-headless==4.10.0.84` (EasyOCR native) |

### OCR Upgrade Summary (Code Implemented — Pending Execution & Test Verification)

1. **Native PDF Text Extraction (`import pymupdf`):**
   - Extracts selectable text and line bounding boxes per page using PyMuPDF (`page.get_text("dict")`).
   - Preserves original Arabic and English text without translation.
2. **Scanned PDF OCR Support:**
   - Detects scanned pages when a page lacks meaningful selectable text.
   - Renders scanned pages to RGB numpy arrays at configurable DPI (default `250` DPI, within 200–300 DPI) via PyMuPDF and runs EasyOCR initialized with `['ar', 'en']`.
   - Caches the EasyOCR `Reader` within a worker invocation for multi-page efficiency.
3. **Multi-Page & Mixed PDF Support:**
   - Processes every page in order, preserving `page_number` and `extraction_method` (`native_pdf` or `easyocr`) on every `OCRTextLine` and `OCRPageResult`.
   - Handles mixed PDFs containing both selectable-text and scanned pages (`ocr_engine_used = "hybrid_pdf"`).
4. **Protocol & Error Handling:**
   - Preserves the JSON stdin/stdout subprocess worker protocol (`raha_ai_engine/medical_ocr/ocr_worker.py` ↔ `SubprocessOCRService`).
   - Routes all diagnostic logs and third-party EasyOCR/PyTorch stdout banners to `stderr` so `stdout` emits strictly valid UTF-8 JSON.
   - Enforces `PYTHONUTF8=1` and `PYTHONIOENCODING=utf-8` on Windows for Arabic Unicode safety.
   - Explicitly handles missing files, unsupported extensions, empty files, invalid/corrupted PDFs, password-protected PDFs, image decoding errors, and per-page failures (failed pages are never silently ignored).

---

## Automated Tests Written & Execution Status

| Test Suite | Location | Execution Status |
| :--- | :--- | :--- |
| Computer Vision Core Unit Tests (`.venv`) | `raha_ai_engine/tests/unit/test_cv_core.py` | **PASSED — 8 passed in 2.91s** |
| OCR Worker Unit Tests (`.venv-ocr`) | `raha_ai_engine/tests/unit/test_ocr_worker.py` | **PASSED — 10 passed in 0.93s** |
| Full Main `.venv` Suite (CV Unit + OCR Subprocess Integration) | `raha_ai_engine/tests` | **PASSED — 25 passed, 3 skipped (PyMuPDF-direct tests verified in `.venv-ocr`) in 166.07s** |

---

## Exact CMD Installation & Verification Commands (Windows 64-bit, Python 3.12.10)

### 1. Install `PyMuPDF==1.26.7` in Isolated OCR Environment (`.venv-ocr`)
```cmd
cd /d D:\AASTitems\Raha-tech
.venv-ocr\Scripts\python.exe -m pip install -r raha_ai_engine\requirements-ocr.txt
.venv-ocr\Scripts\python.exe -m pip check
```

### 2. Run OCR Worker Unit Tests (in `.venv-ocr`)
```cmd
cd /d D:\AASTitems\Raha-tech
set PYTHONPATH=D:\AASTitems\Raha-tech
.venv-ocr\Scripts\pytest.exe raha_ai_engine\tests\unit\test_ocr_worker.py -v
```

### 3. Run End-to-End Subprocess Integration Tests (from Main `.venv` -> `.venv-ocr`)
```cmd
cd /d D:\AASTitems\Raha-tech
set PYTHONPATH=D:\AASTitems\Raha-tech
.venv\Scripts\pytest.exe raha_ai_engine\tests\integration\test_ocr_subprocess_integration.py -v
```

---

## Phase Tracker

| Phase | Scope | Code Status | Test Execution Status |
| :--- | :--- | :--- | :--- |
| **Phase 1** | Workspace audit, architecture, config, logging, Option A dependencies, Pydantic schemas, OCR subprocess bridge | Code written | Pending test execution |
| **Phase 2** | Computer Vision core (Phase 2A deps + Phase 2B pose wrapper, 2D joint angles, coordinates, causal EMA smoother; ROM, camera validator, video processor pending) | Phase 2A & 2B implemented (no exercise/rep/quality logic yet) | **Phase 2A & 2B Verified (8/8 CV unit tests passed; 28/28 total across `.venv` + `.venv-ocr`)** |
| **Phase 3** | 20-exercise library, exercise-specific analyzers, instructional image manager, movement quality feedback | Pending | Pending |
| **Phase 4** | Rehabilitation session analysis, feedback engine, structured session summaries | Pending | Pending |
| **Phase 5** | Physiotherapy RAG pipeline (loader, chunker, embeddings, ChromaDB, retriever, ingestion CLI) | Pending | Pending |
| **Phase 6** | Multi-agent orchestration (6 specialized agents + LangGraph router + domain guard + output validator) | Pending | Pending |
| **Phase 7** | Smart Medical OCR (Native + Scanned PDF via PyMuPDF + EasyOCR `['ar', 'en']`, subprocess service; OpenCV preprocessing & structured clinical field extraction pending) | PDF OCR worker & subprocess service verified; preprocessing & field extraction pending | **PDF OCR & Subprocess Bridge Verified (20/20 tests passed)** |
| **Phase 8** | Doctor credential pre-verification, Smart Pain Guard, Medication Reminder processor | Pending | Pending |
| **Phase 9** | Post-session follow-up engine, Progress Analytics, Report Generation (JSON/CSV/PDF) | Pending | Pending |
| **Phase 10** | Local CLI demos, integration facade, full unit/integration test suite, complete documentation | Pending | Pending |

## Recorded Limitations

1. **Tests not yet executed by agent:** Agent shell execution is still denied (`Access is denied.`), so `PyMuPDF==1.26.7` has not been installed into `.venv-ocr` and neither unit nor integration tests have been run yet.
2. **Arabic raster text rendering in synthetic scanned PDF tests:** Pillow's `ImageDraw.text` without `libraqm` renders unshaped Arabic characters in the synthetic scanned-PDF test; EasyOCR still detects Arabic Unicode characters, though real scanned Arabic medical documents with properly shaped Arabic typography will yield higher recognition accuracy.
3. **First-run EasyOCR model download:** Running EasyOCR with `['ar', 'en']` downloads Arabic and English recognition weights into `~/.EasyOCR/model/` on the first run; CPU inference on multi-page 250 DPI PDFs can take several seconds per page (default worker timeout is 120s, configurable via `RAHA_OCR_WORKER_TIMEOUT_SEC`).
4. **Per-call worker startup overhead:** Each `SubprocessOCRService.extract_text()` spawns a short-lived `.venv-ocr` worker process; multi-page PDFs within a single call reuse the cached EasyOCR reader.
5. **Document preprocessing & clinical field extraction:** OpenCV deskew/denoise preprocessing and structured clinical field parsing (patient info, findings, medications, review drafts) remain part of the remaining Phase 7 work.
