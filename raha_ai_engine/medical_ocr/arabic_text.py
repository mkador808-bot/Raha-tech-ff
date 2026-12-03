"""Arabic Unicode normalization and visual-to-logical RTL reordering for native PDF text.

Many PDF generators (including PyMuPDF's TTF text insertion and clinical EHR PDF
exports) store shaped Arabic glyphs in visual left-to-right order using Unicode
Arabic Presentation Forms-A (U+FB50..U+FDFF) and Forms-B (U+FE70..U+FEFF), and
often emit non-breaking spaces (U+00A0) between words.

This module:
1. Normalizes Unicode horizontal whitespace (e.g. U+00A0 NBSP) to standard ASCII
   spaces while preserving line breaks (`\\n`, `\\r`).
2. Leaves pure English and non-Arabic text order completely untouched.
3. Leaves already-logical Arabic text (base U+0600..U+06FF without Presentation
   Forms) in logical order without reversing it.
4. For visual-order Arabic text (detected via Arabic Presentation Forms),
   reorders visual LTR segments into logical RTL order BEFORE applying NFKC
   normalization so lam-alef ligatures (e.g. U+FEFC -> 'لا') remain in correct
   logical order, while preserving embedded English words, acronyms, and numbers.
"""

from __future__ import annotations

import re
import unicodedata

# Unicode horizontal space characters that should normalize to regular ASCII space
# (deliberately excludes \n and \r to preserve document line breaks).
_HORIZONTAL_UNICODE_SPACE_RE = re.compile(
    r"[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]"
)

# Arabic Presentation Forms-A (U+FB50..U+FDFF) & Forms-B (U+FE70..U+FEFF)
_ARABIC_PRESENTATION_FORM_RE = re.compile(r"[\uFB50-\uFDFF\uFE70-\uFEFF]")

# All Arabic script characters (base block + supplement + presentation forms)
_ARABIC_CHAR_RE = re.compile(
    r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]"
)

# Arabic letter/diacritic class (excludes Arabic-Indic digits which are LTR)
_ARABIC_LETTER_CLASS = (
    r"[\u0600-\u065F\u066E-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]"
)

# Latin letters (used to detect LTR-dominant vs RTL-dominant lines)
_LATIN_CHAR_RE = re.compile(r"[A-Za-z]")

# Tokenizer for visual-order RTL lines:
# - Arabic runs (Arabic letters + combining marks, excluding Arabic-Indic digits)
# - LTR runs (Latin words, ASCII or Arabic-Indic numbers, dates/codes like 2026-12-02 or C5-C6)
# - Whitespace runs
# - Single punctuation / other characters
_RTL_TOKEN_RE = re.compile(
    rf"(?P<arabic>{_ARABIC_LETTER_CLASS}+)"
    r"|(?P<ltr>[A-Za-z0-9\u0660-\u0669\u06F0-\u06F9]+(?:[._:/\-+][A-Za-z0-9\u0660-\u0669\u06F0-\u06F9]+)*)"
    r"|(?P<space>[ \t]+)"
    r"|(?P<other>.)",
)

# Greedy match for a full contiguous visual Arabic span (one or more Arabic words
# separated by horizontal spaces) embedded inside an English/LTR-dominant sentence.
_EMBEDDED_ARABIC_SPAN_RE = re.compile(
    rf"{_ARABIC_LETTER_CLASS}(?:(?:{_ARABIC_LETTER_CLASS}|[ \t])*{_ARABIC_LETTER_CLASS})?"
)

_BRACKET_MIRROR = {
    "(": ")",
    ")": "(",
    "[": "]",
    "]": "[",
    "{": "}",
    "}": "{",
    "<": ">",
    ">": "<",
}


def normalize_horizontal_whitespace(text: str) -> str:
    """Convert NBSP and equivalent Unicode horizontal spaces to regular spaces.

    Preserves newline characters (`\\n`, `\\r`) so multi-line structure is intact.
    """
    return _HORIZONTAL_UNICODE_SPACE_RE.sub(" ", text)


def has_arabic_presentation_forms(text: str) -> bool:
    """Return True if text contains Arabic Presentation Forms-A or Forms-B."""
    return bool(_ARABIC_PRESENTATION_FORM_RE.search(text))


def has_arabic_characters(text: str) -> bool:
    """Return True if text contains any Arabic script characters."""
    return bool(_ARABIC_CHAR_RE.search(text))


def _reverse_grapheme_clusters(segment: str) -> str:
    """Reverse an Arabic visual run while keeping combining diacritics on their base letter."""
    clusters: list[str] = []
    for ch in segment:
        if unicodedata.combining(ch) and clusters:
            clusters[-1] += ch
        else:
            clusters.append(ch)
    return "".join(reversed(clusters))


def _reorder_visual_rtl_line(text: str) -> str:
    """Convert an RTL-dominant visual-order line into logical order, then apply NFKC."""
    tokens: list[tuple[str, str]] = []
    for match in _RTL_TOKEN_RE.finditer(text):
        kind = match.lastgroup or "other"
        tokens.append((kind, match.group(0)))

    reordered_parts: list[str] = []
    for kind, value in reversed(tokens):
        if kind == "arabic":
            # Reverse visual glyphs BEFORE NFKC so ligatures (e.g. U+FEFC -> 'لا')
            # decompose in logical order rather than flipped ('ال').
            reordered_parts.append(
                unicodedata.normalize("NFKC", _reverse_grapheme_clusters(value))
            )
        elif kind == "ltr":
            reordered_parts.append(value)
        elif kind == "other":
            reordered_parts.append(_BRACKET_MIRROR.get(value, value))
        else:
            reordered_parts.append(value)

    return "".join(reordered_parts)


def _reorder_embedded_arabic_in_ltr_line(text: str) -> str:
    """Preserve an English/LTR-dominant line while fixing embedded visual-order Arabic spans."""

    def _fix_span(match: re.Match[str]) -> str:
        span = match.group(0)
        if not has_arabic_presentation_forms(span):
            return unicodedata.normalize("NFKC", span)
        return _reorder_visual_rtl_line(span)

    return _EMBEDDED_ARABIC_SPAN_RE.sub(_fix_span, text)


def _normalize_single_line(line: str) -> str:
    """Normalize one line of PDF-extracted text (without altering line breaks)."""
    cleaned = normalize_horizontal_whitespace(line)
    if not cleaned or not has_arabic_characters(cleaned):
        return cleaned

    if not has_arabic_presentation_forms(cleaned):
        return unicodedata.normalize("NFKC", cleaned)

    arabic_count = len(_ARABIC_CHAR_RE.findall(cleaned))
    latin_count = len(_LATIN_CHAR_RE.findall(cleaned))

    if arabic_count >= latin_count:
        return _reorder_visual_rtl_line(cleaned)
    return _reorder_embedded_arabic_in_ltr_line(cleaned)


def normalize_pdf_extracted_text(text: str) -> str:
    """Normalize whitespace, Arabic Presentation Forms, and visual RTL ordering.

    - Converts NBSP (U+00A0) and equivalent horizontal Unicode spaces to regular
      ASCII spaces while preserving `\\n` line breaks.
    - Pure English / non-Arabic text order is returned unchanged.
    - Already-logical Arabic text (without Presentation Forms) is normalized
      with NFKC without reversing.
    - Visual-order Arabic text (containing Arabic Presentation Forms) is
      reordered into logical reading order without corrupting embedded English
      words, acronyms, punctuation, or numbers, then normalized with NFKC.
    """
    if not text:
        return text

    if "\n" not in text:
        return _normalize_single_line(text)

    return "\n".join(_normalize_single_line(line) for line in text.split("\n"))
