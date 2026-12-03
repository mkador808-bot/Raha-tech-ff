"""Structured logging configuration with secret redaction.

Ensures API keys and sensitive tokens are never written to logs.
"""

from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timezone
from typing import Any

_SENSITIVE_PATTERNS = [
    re.compile(r"(sk-[A-Za-z0-9_\-]{12,})"),
    re.compile(r"(AIza[0-9A-Za-z_\-]{20,})"),
    re.compile(r"(?i)(api[_-]?key\s*[:=]\s*)([^\s,;\"']+)"),
    re.compile(r"(?i)(bearer\s+)([A-Za-z0-9._\-]{10,})"),
]


def redact_sensitive(text: str) -> str:
    """Mask potential credentials or tokens in log strings."""
    sanitized = text
    for pattern in _SENSITIVE_PATTERNS:
        if pattern.groups >= 2:
            sanitized = pattern.sub(r"\1[REDACTED]", sanitized)
        else:
            sanitized = pattern.sub("[REDACTED]", sanitized)
    return sanitized


class JsonStructuredFormatter(logging.Formatter):
    """Emit structured JSON log lines with automatic secret redaction."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": redact_sensitive(record.getMessage()),
        }
        if record.exc_info:
            payload["exception"] = redact_sensitive(self.formatException(record.exc_info))
        return json.dumps(payload, ensure_ascii=False)


def configure_logging(level: str = "INFO") -> None:
    """Configure root logger for Raha Tech AI Engine."""
    root = logging.getLogger("raha_ai_engine")
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(JsonStructuredFormatter())
        root.addHandler(handler)
    root.propagate = False


def get_logger(name: str) -> logging.Logger:
    """Return a module logger under the raha_ai_engine namespace."""
    if not name.startswith("raha_ai_engine"):
        name = f"raha_ai_engine.{name}"
    return logging.getLogger(name)
