"""Local FastAPI + WebSocket Real-Time CV Service (Phase 2).

Wraps the existing `ExerciseSessionEngine`, `ExerciseRegistry`, and session models
(`SessionFrameUpdate`, `ExerciseSessionSummary`) without duplicating CV math.

Security & Privacy Guarantees:
- Authenticates every WebSocket session with a short-lived HMAC-SHA256 signed token.
- Reads `CV_SESSION_SIGNING_SECRET` strictly from environment variables (fails closed).
- Never trusts `patient_id`, `booking_id`, `prescription_id`, or `exercise_id` from
  client frame messages — always derived from the verified signed token.
- Decodes incoming JPEG frames strictly in memory; never records or writes raw frames
  or video to disk.
- Local development only: binds to `127.0.0.1:8001` by default.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from typing import Any, Callable, Literal

import cv2
import numpy as np
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, ValidationError

from raha_ai_engine.computer_vision.joint_angle_calculator import JointSide
from raha_ai_engine.computer_vision.landmark_detector import PoseDetectorProtocol
from raha_ai_engine.computer_vision.session_engine import (
    ExerciseSessionEngine,
    ExerciseSessionSummary,
)
from raha_ai_engine.config.logging_config import get_logger
from raha_ai_engine.exercises.exercise_registry import ExerciseRegistry
from raha_ai_engine.schemas.common import CLINICAL_DISCLAIMER
from raha_ai_engine.schemas.movement import CameraView

logger = get_logger(__name__)

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8001
DEFAULT_MAX_FRAME_BYTES = 2 * 1024 * 1024  # 2 MB
DEFAULT_MAX_TOKEN_TTL_SEC = 3600  # 1 hour max
MIN_SIGNING_SECRET_LEN = 16
CLOCK_SKEW_LEEWAY_SEC = 60
JPEG_MAGIC_PREFIX = b"\xff\xd8\xff"

PRIVACY_NOTICE = (
    "Camera frames are decoded transiently in memory for real-time movement estimation "
    "and are never recorded or stored."
)


class TokenValidationError(ValueError):
    """Raised when a CV session token is missing, malformed, expired, or invalid."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class FrameDecodeError(ValueError):
    """Raised when an incoming WebSocket frame is not a valid JPEG image."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class SessionTokenClaims(BaseModel):
    """Validated claims carried inside an HMAC-signed CV session token."""

    session_id: str = Field(..., min_length=1, max_length=128)
    patient_id: str = Field(..., min_length=1, max_length=128)
    booking_id: str = Field(..., min_length=1, max_length=128)
    prescription_id: str = Field(..., min_length=1, max_length=128)
    exercise_id: str = Field(..., min_length=1, max_length=128)
    iat: int = Field(..., ge=0)
    exp: int = Field(..., ge=1)
    side: Literal["left", "right"] = "right"
    camera_view: CameraView = CameraView.UNKNOWN
    target_fps: float | None = Field(default=8.0, gt=0.0, le=30.0)
    clinician_target_rom: float | None = Field(default=None, ge=0.0, le=180.0)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode((segment + padding).encode("ascii"))


def _resolve_signing_secret(explicit_secret: str | None = None) -> str:
    secret = (
        explicit_secret
        if explicit_secret is not None
        else os.getenv("CV_SESSION_SIGNING_SECRET", "")
    ).strip()
    if len(secret) < MIN_SIGNING_SECRET_LEN:
        raise TokenValidationError(
            "SIGNING_SECRET_UNCONFIGURED",
            "CV_SESSION_SIGNING_SECRET is not configured or is too short (min 16 chars).",
        )
    return secret


def sign_session_token(claims: SessionTokenClaims | dict[str, Any], secret: str) -> str:
    """Create a compact HMAC-SHA256 signed token: `<payload_b64>.<signature_b64>`."""
    resolved_secret = _resolve_signing_secret(secret)
    validated = (
        claims
        if isinstance(claims, SessionTokenClaims)
        else SessionTokenClaims.model_validate(claims)
    )
    payload_bytes = json.dumps(
        validated.model_dump(mode="json"),
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    payload_b64 = _b64url_encode(payload_bytes)
    sig = hmac.new(
        resolved_secret.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def verify_session_token(
    token: str | None,
    *,
    secret: str | None = None,
    registry: ExerciseRegistry,
    now_ts: int | None = None,
    max_ttl_sec: int = DEFAULT_MAX_TOKEN_TTL_SEC,
) -> SessionTokenClaims:
    """Verify HMAC signature, expiration, TTL, required claims, and exercise ID."""
    resolved_secret = _resolve_signing_secret(secret)

    raw_token = (token or "").strip()
    if not raw_token or "." not in raw_token:
        raise TokenValidationError("MISSING_OR_MALFORMED_TOKEN", "Valid session token is required.")

    parts = raw_token.split(".")
    if len(parts) != 2 or not parts[0] or not parts[1]:
        raise TokenValidationError("MALFORMED_TOKEN", "Session token format is invalid.")

    payload_b64, provided_sig_b64 = parts
    expected_sig = hmac.new(
        resolved_secret.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    expected_sig_b64 = _b64url_encode(expected_sig)

    if not hmac.compare_digest(provided_sig_b64, expected_sig_b64):
        raise TokenValidationError("INVALID_SIGNATURE", "Session token signature is invalid.")

    try:
        payload_dict = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except Exception as exc:
        raise TokenValidationError("INVALID_PAYLOAD", f"Session token payload could not be decoded: {exc}") from exc

    if not isinstance(payload_dict, dict):
        raise TokenValidationError("INVALID_PAYLOAD", "Session token payload must be a JSON object.")

    try:
        claims = SessionTokenClaims.model_validate(payload_dict)
    except ValidationError as exc:
        raise TokenValidationError("MISSING_REQUIRED_CLAIMS", f"Invalid token claims: {exc.errors()[0]['msg']}") from exc

    now = int(time.time()) if now_ts is None else int(now_ts)
    if claims.exp <= now:
        raise TokenValidationError("TOKEN_EXPIRED", "Session token has expired.")
    if claims.iat > now + CLOCK_SKEW_LEEWAY_SEC:
        raise TokenValidationError("TOKEN_NOT_YET_VALID", "Session token issued-at time is in the future.")
    if claims.exp - claims.iat > max_ttl_sec:
        raise TokenValidationError(
            "TOKEN_TTL_EXCEEDED",
            f"Session token lifetime exceeds maximum allowed {max_ttl_sec} seconds.",
        )

    # Validate exercise_id against the canonical 20-exercise registry
    try:
        registry.get(claims.exercise_id)
    except KeyError as exc:
        raise TokenValidationError(
            "UNKNOWN_EXERCISE_ID",
            f"Unsupported exercise_id '{claims.exercise_id}'.",
        ) from exc

    return claims


def sign_session_summary(summary: ExerciseSessionSummary, secret: str) -> str:
    """Compute an HMAC-SHA256 integrity signature over a finalized session summary."""
    resolved_secret = _resolve_signing_secret(secret)
    canonical = json.dumps(
        summary.model_dump(mode="json"),
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    digest = hmac.new(resolved_secret.encode("utf-8"), canonical, hashlib.sha256).digest()
    return _b64url_encode(digest)


def decode_jpeg_bytes(raw_bytes: bytes, *, max_frame_bytes: int = DEFAULT_MAX_FRAME_BYTES) -> np.ndarray:
    """Decode JPEG bytes strictly in memory into a BGR OpenCV frame."""
    if not raw_bytes:
        raise FrameDecodeError("EMPTY_FRAME", "Received empty frame payload.")
    if len(raw_bytes) > max_frame_bytes:
        raise FrameDecodeError(
            "FRAME_TOO_LARGE",
            f"Frame exceeds maximum allowed size of {max_frame_bytes} bytes.",
        )
    if not raw_bytes.startswith(JPEG_MAGIC_PREFIX):
        raise FrameDecodeError("INVALID_JPEG_HEADER", "Frame payload must be a valid JPEG image.")

    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if frame is None or frame.size == 0 or frame.ndim != 3:
        raise FrameDecodeError("CORRUPT_JPEG", "Could not decode JPEG image data.")
    return frame


def _extract_ws_token(websocket: WebSocket) -> str | None:
    query_token = websocket.query_params.get("token")
    if query_token:
        return query_token
    auth_header = websocket.headers.get("authorization", "")
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return None


def create_app(
    *,
    registry: ExerciseRegistry | None = None,
    signing_secret: str | None = None,
    pose_detector_factory: Callable[[], PoseDetectorProtocol] | None = None,
    max_frame_bytes: int | None = None,
    max_token_ttl_sec: int | None = None,
) -> FastAPI:
    """Build the FastAPI application wrapping `ExerciseSessionEngine`."""
    ex_registry = registry or ExerciseRegistry(load_builtin=True)
    frame_limit = (
        max_frame_bytes
        if max_frame_bytes is not None
        else int(os.getenv("CV_API_MAX_FRAME_BYTES", str(DEFAULT_MAX_FRAME_BYTES)))
    )
    ttl_limit = (
        max_token_ttl_sec
        if max_token_ttl_sec is not None
        else int(os.getenv("CV_API_MAX_TOKEN_TTL_SEC", str(DEFAULT_MAX_TOKEN_TTL_SEC)))
    )

    allowed_origins_raw = os.getenv(
        "CV_API_ALLOWED_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    )
    allowed_origins = [o.strip() for o in allowed_origins_raw.split(",") if o.strip()]

    app = FastAPI(
        title="Raha Tech Real-Time CV Service (Local Dev)",
        version="0.1.0",
        docs_url="/docs",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=False,
        allow_methods=["GET"],
        allow_headers=["Authorization", "Content-Type"],
    )

    app.state.registry = ex_registry
    app.state.active_sessions = {}

    @app.get("/health")
    def health() -> dict[str, Any]:
        configured = True
        try:
            _resolve_signing_secret(signing_secret)
        except TokenValidationError:
            configured = False
        return {
            "status": "ok",
            "engine": "raha_ai_engine",
            "exercise_count": len(ex_registry.list_all()),
            "active_sessions": len(app.state.active_sessions),
            "signing_configured": configured,
            "raw_video_stored": False,
        }

    @app.websocket("/ws/cv/session")
    async def cv_session_ws(websocket: WebSocket) -> None:
        raw_token = _extract_ws_token(websocket)
        try:
            resolved_secret = _resolve_signing_secret(signing_secret)
            claims = verify_session_token(
                raw_token,
                secret=resolved_secret,
                registry=ex_registry,
                max_ttl_sec=ttl_limit,
            )
        except TokenValidationError as exc:
            logger.warning("Rejected CV WebSocket connection: %s", exc.code)
            await websocket.close(code=4401, reason=exc.code)
            return

        if claims.session_id in app.state.active_sessions:
            await websocket.close(code=4409, reason="SESSION_ALREADY_ACTIVE")
            return

        exercise_cfg = ex_registry.get(claims.exercise_id)
        detector = pose_detector_factory() if pose_detector_factory is not None else None
        side: JointSide = claims.side
        # MediaPipePoseDetector does not classify camera_view (returns UNKNOWN);
        # default UNKNOWN to the exercise's primary configured camera view so live
        # webcam sessions are never silently blocked by _is_camera_view_supported.
        resolved_camera_view = (
            claims.camera_view
            if claims.camera_view != CameraView.UNKNOWN
            else (
                exercise_cfg.required_camera_views[0]
                if exercise_cfg.required_camera_views
                else CameraView.FRONT
            )
        )
        engine = ExerciseSessionEngine(
            exercise_cfg,
            session_id=claims.session_id,
            patient_id=claims.patient_id,
            side=side,
            camera_view=resolved_camera_view,
            target_fps=claims.target_fps,
            clinician_target_rom=claims.clinician_target_rom,
            pose_detector=detector,
        )
        logger.info(
            "Started CV session %s | exercise=%s | camera_view=%s | side=%s | target_fps=%s",
            claims.session_id,
            exercise_cfg.exercise_id,
            resolved_camera_view.value,
            side,
            claims.target_fps,
        )
        last_logged_phase: str | None = None
        last_logged_reps: int = 0

        app.state.active_sessions[claims.session_id] = engine
        await websocket.accept()

        try:
            await websocket.send_json(
                {
                    "type": "session_started",
                    "session_id": claims.session_id,
                    "booking_id": claims.booking_id,
                    "prescription_id": claims.prescription_id,
                    "exercise_id": exercise_cfg.exercise_id,
                    "exercise_name": exercise_cfg.exercise_name,
                    "target_fps": claims.target_fps,
                    "privacy_notice": PRIVACY_NOTICE,
                    "clinical_disclaimer": CLINICAL_DISCLAIMER,
                }
            )

            while True:
                message = await websocket.receive()
                if message.get("type") == "websocket.disconnect":
                    break

                if int(time.time()) > claims.exp:
                    await websocket.send_json(
                        {
                            "type": "error",
                            "code": "TOKEN_EXPIRED",
                            "message": "Session token expired during tracking. Please start a new session.",
                        }
                    )
                    await websocket.close(code=4401, reason="TOKEN_EXPIRED")
                    break

                # Binary JPEG frame path (never persisted)
                if message.get("bytes") is not None:
                    raw_bytes: bytes = message["bytes"]
                    try:
                        frame = decode_jpeg_bytes(raw_bytes, max_frame_bytes=frame_limit)
                        update = engine.process_frame(frame, color_space="BGR")
                        cur_phase = update.specialized_phase or update.phase.value
                        if (
                            cur_phase != last_logged_phase
                            or update.valid_repetitions != last_logged_reps
                            or update.frame_index % 30 == 0
                        ):
                            logger.info(
                                "CV frame #%d | ex=%s | view_ok=%s | pose=%s | phase=%s | reps=%d/%d | angles=%s | diag=%s",
                                update.frame_index,
                                update.exercise_id,
                                update.camera_view_supported,
                                update.pose_detected,
                                cur_phase,
                                update.valid_repetitions,
                                update.invalid_repetitions,
                                update.joint_angles,
                                update.diagnostics,
                            )
                            last_logged_phase = cur_phase
                            last_logged_reps = update.valid_repetitions
                        await websocket.send_json(
                            {
                                "type": "frame_update",
                                "update": update.model_dump(mode="json"),
                            }
                        )
                    except FrameDecodeError as exc:
                        await websocket.send_json(
                            {"type": "error", "code": exc.code, "message": exc.message}
                        )
                    except Exception as exc:
                        logger.exception("Frame processing error in session %s", claims.session_id)
                        await websocket.send_json(
                            {
                                "type": "error",
                                "code": "TRACKING_ERROR",
                                "message": f"Unable to process frame: {exc}",
                            }
                        )
                    continue

                # JSON control / base64 frame path
                text_data = message.get("text")
                if text_data is None:
                    continue

                try:
                    payload = json.loads(text_data)
                except json.JSONDecodeError:
                    await websocket.send_json(
                        {
                            "type": "error",
                            "code": "INVALID_JSON",
                            "message": "Message must be valid JSON or binary JPEG bytes.",
                        }
                    )
                    continue

                if not isinstance(payload, dict):
                    await websocket.send_json(
                        {
                            "type": "error",
                            "code": "INVALID_MESSAGE",
                            "message": "JSON message must be an object.",
                        }
                    )
                    continue

                msg_type = str(payload.get("type", "")).strip().lower()

                if msg_type == "ping":
                    await websocket.send_json({"type": "pong"})
                    continue

                if msg_type in {"finalize", "stop"}:
                    summary = engine.finalize()
                    signature = sign_session_summary(summary, resolved_secret)
                    await websocket.send_json(
                        {
                            "type": "session_summary",
                            "summary": summary.model_dump(mode="json"),
                            "summary_signature": signature,
                        }
                    )
                    await websocket.close(code=1000, reason="SESSION_FINALIZED")
                    break

                if msg_type == "frame":
                    # Strictly ignore any untrusted identity/exercise fields in frame messages.
                    b64_data = payload.get("jpeg_base64")
                    if not isinstance(b64_data, str) or not b64_data.strip():
                        await websocket.send_json(
                            {
                                "type": "error",
                                "code": "MISSING_JPEG_BASE64",
                                "message": "Frame message must include non-empty 'jpeg_base64'.",
                            }
                        )
                        continue

                    cleaned_b64 = b64_data.split(",", 1)[-1].strip()
                    try:
                        raw_bytes = base64.b64decode(cleaned_b64, validate=True)
                    except Exception:
                        await websocket.send_json(
                            {
                                "type": "error",
                                "code": "INVALID_BASE64",
                                "message": "Invalid base64 encoding for JPEG frame.",
                            }
                        )
                        continue

                    ts_raw = payload.get("timestamp_sec")
                    ts_val: float | None = None
                    if ts_raw is not None:
                        try:
                            ts_float = float(ts_raw)
                            if not np.isfinite(ts_float) or ts_float < 0.0:
                                raise ValueError("timestamp_sec must be a non-negative finite number")
                            ts_val = ts_float
                        except (TypeError, ValueError):
                            await websocket.send_json(
                                {
                                    "type": "error",
                                    "code": "INVALID_TIMESTAMP",
                                    "message": "timestamp_sec must be a non-negative finite number.",
                                }
                            )
                            continue

                    try:
                        frame = decode_jpeg_bytes(raw_bytes, max_frame_bytes=frame_limit)
                        update = engine.process_frame(
                            frame,
                            timestamp_sec=ts_val,
                            color_space="BGR",
                        )
                        await websocket.send_json(
                            {
                                "type": "frame_update",
                                "update": update.model_dump(mode="json"),
                            }
                        )
                    except FrameDecodeError as exc:
                        await websocket.send_json(
                            {"type": "error", "code": exc.code, "message": exc.message}
                        )
                    except Exception as exc:
                        logger.exception("Frame processing error in session %s", claims.session_id)
                        await websocket.send_json(
                            {
                                "type": "error",
                                "code": "TRACKING_ERROR",
                                "message": f"Unable to process frame: {exc}",
                            }
                        )
                    continue

                await websocket.send_json(
                    {
                        "type": "error",
                        "code": "UNKNOWN_MESSAGE_TYPE",
                        "message": f"Unsupported message type '{msg_type}'.",
                    }
                )
        except WebSocketDisconnect:
            logger.info("CV WebSocket client disconnected for session %s", claims.session_id)
        finally:
            app.state.active_sessions.pop(claims.session_id, None)
            try:
                engine.close()
            except Exception:
                logger.exception("Error closing ExerciseSessionEngine for session %s", claims.session_id)
            if detector is not None:
                try:
                    detector.close()
                except Exception:
                    logger.exception("Error closing injected pose detector for session %s", claims.session_id)

    return app


app = create_app()


def run_local_server() -> None:
    """Start the local-only FastAPI + WebSocket CV server on 127.0.0.1:8001."""
    import uvicorn

    host = os.getenv("CV_API_HOST", DEFAULT_HOST).strip() or DEFAULT_HOST
    port = int(os.getenv("CV_API_PORT", str(DEFAULT_PORT)))
    uvicorn.run(
        "raha_ai_engine.server.cv_api:app",
        host=host,
        port=port,
        reload=False,
        log_level="info",
    )


if __name__ == "__main__":
    run_local_server()
