"""Focused unit tests for the local FastAPI + WebSocket CV service (Phase 2)."""

from __future__ import annotations

import base64
import time

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from raha_ai_engine.computer_vision.landmark_detector import build_pose_frame_result
from raha_ai_engine.exercises.exercise_registry import ExerciseRegistry
from raha_ai_engine.schemas.common import DataProvenance, ReviewStatus
from raha_ai_engine.schemas.movement import CameraView, LandmarkPoint, PoseFrameResult
from raha_ai_engine.server.cv_api import (
    SessionTokenClaims,
    TokenValidationError,
    create_app,
    sign_session_summary,
    sign_session_token,
    verify_session_token,
)

TEST_SECRET = "test-local-dev-hmac-secret-at-least-32-bytes"


def _make_valid_jpeg_bytes(width: int = 64, height: int = 48) -> bytes:
    img = np.zeros((height, width, 3), dtype=np.uint8)
    img[:, :] = (40, 120, 200)
    ok, encoded = cv2.imencode(".jpg", img)
    assert ok
    return encoded.tobytes()


class _FakePoseDetector:
    """Deterministic PoseDetectorProtocol double for fast WebSocket pipeline tests."""

    def __init__(self) -> None:
        self.frames_seen = 0
        self.closed = False

    def process_frame(
        self,
        frame: np.ndarray,
        *,
        frame_index: int = 0,
        timestamp_sec: float = 0.0,
        color_space: str = "BGR",
    ) -> PoseFrameResult:
        self.frames_seen += 1
        # Provide a minimal valid right-side sagittal pose for seated_knee_extension
        raw_coords = {
            "nose": (0.50, 0.15, 0.95),
            "left_shoulder": (0.48, 0.30, 0.95),
            "right_shoulder": (0.50, 0.30, 0.95),
            "left_elbow": (0.48, 0.45, 0.90),
            "right_elbow": (0.50, 0.45, 0.90),
            "left_wrist": (0.48, 0.55, 0.90),
            "right_wrist": (0.50, 0.55, 0.90),
            "left_hip": (0.48, 0.55, 0.95),
            "right_hip": (0.50, 0.55, 0.95),
            "left_knee": (0.62, 0.55, 0.95),
            "right_knee": (0.64, 0.55, 0.95),
            "left_ankle": (0.62, 0.78, 0.95),
            "right_ankle": (
                0.64 + (0.14 if self.frames_seen % 2 == 0 else 0.0),
                0.78 - (0.18 if self.frames_seen % 2 == 0 else 0.0),
                0.95,
            ),
            "left_heel": (0.61, 0.80, 0.90),
            "right_heel": (0.63, 0.80, 0.90),
            "left_foot_index": (0.66, 0.81, 0.90),
            "right_foot_index": (0.68, 0.81, 0.90),
        }
        landmarks = {
            name: LandmarkPoint(name=name, x=x, y=y, z=0.0, visibility=vis)
            for name, (x, y, vis) in raw_coords.items()
        }
        return build_pose_frame_result(
            landmarks,
            frame_index=frame_index,
            timestamp_sec=timestamp_sec,
            min_visibility=0.5,
        )

    def close(self) -> None:
        self.closed = True


def _make_claims(**overrides) -> SessionTokenClaims:
    now = int(time.time())
    base = {
        "session_id": "sess-cv-001",
        "patient_id": "pat-123",
        "booking_id": "bk-456",
        "prescription_id": "rx-789",
        "exercise_id": "seated_knee_extension",
        "iat": now - 5,
        "exp": now + 300,
        "side": "right",
        "camera_view": CameraView.SIDE_RIGHT,
        "target_fps": 10.0,
    }
    base.update(overrides)
    return SessionTokenClaims(**base)


def test_token_validation_enforces_signature_expiry_claims_and_exercise_id() -> None:
    registry = ExerciseRegistry(load_builtin=True)
    claims = _make_claims()
    token = sign_session_token(claims, TEST_SECRET)

    verified = verify_session_token(token, secret=TEST_SECRET, registry=registry)
    assert verified.session_id == "sess-cv-001"
    assert verified.patient_id == "pat-123"
    assert verified.exercise_id == "seated_knee_extension"

    # Tampered signature fails
    bad_sig_token = token[:-4] + "AAAA"
    with pytest.raises(TokenValidationError) as exc_sig:
        verify_session_token(bad_sig_token, secret=TEST_SECRET, registry=registry)
    assert exc_sig.value.code == "INVALID_SIGNATURE"

    # Expired token fails
    expired = sign_session_token(_make_claims(iat=1000, exp=1100), TEST_SECRET)
    with pytest.raises(TokenValidationError) as exc_exp:
        verify_session_token(expired, secret=TEST_SECRET, registry=registry)
    assert exc_exp.value.code == "TOKEN_EXPIRED"

    # Unknown exercise_id fails
    bad_ex = sign_session_token(_make_claims(exercise_id="nonexistent_exercise"), TEST_SECRET)
    with pytest.raises(TokenValidationError) as exc_ex:
        verify_session_token(bad_ex, secret=TEST_SECRET, registry=registry)
    assert exc_ex.value.code == "UNKNOWN_EXERCISE_ID"

    # Missing / too-short secret fails closed
    with pytest.raises(TokenValidationError) as exc_sec:
        verify_session_token(token, secret="short", registry=registry)
    assert exc_sec.value.code == "SIGNING_SECRET_UNCONFIGURED"


def test_websocket_rejects_unauthenticated_and_invalid_tokens() -> None:
    app = create_app(signing_secret=TEST_SECRET, pose_detector_factory=_FakePoseDetector)
    client = TestClient(app)

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["exercise_count"] == 20
    assert health.json()["raw_video_stored"] is False

    # Missing token rejected before accept
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/cv/session"):
            pass

    # Wrong signature rejected
    wrong_secret_token = sign_session_token(_make_claims(), "another-completely-different-secret-key")
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(f"/ws/cv/session?token={wrong_secret_token}"):
            pass

    assert len(app.state.active_sessions) == 0


def test_websocket_frame_processing_ignores_untrusted_identity_and_finalizes_summary() -> None:
    detectors: list[_FakePoseDetector] = []

    def make_detector() -> _FakePoseDetector:
        det = _FakePoseDetector()
        detectors.append(det)
        return det

    app = create_app(signing_secret=TEST_SECRET, pose_detector_factory=make_detector)
    client = TestClient(app)
    token = sign_session_token(_make_claims(session_id="sess-live-1"), TEST_SECRET)
    jpeg_bytes = _make_valid_jpeg_bytes()
    jpeg_b64 = base64.b64encode(jpeg_bytes).decode("ascii")

    with client.websocket_connect(f"/ws/cv/session?token={token}") as ws:
        started = ws.receive_json()
        assert started["type"] == "session_started"
        assert started["session_id"] == "sess-live-1"
        assert started["exercise_id"] == "seated_knee_extension"
        assert "never recorded" in started["privacy_notice"].lower()

        # 1. Binary JPEG frame
        ws.send_bytes(jpeg_bytes)
        msg1 = ws.receive_json()
        assert msg1["type"] == "frame_update"
        assert msg1["update"]["session_id"] == "sess-live-1"
        assert msg1["update"]["exercise_id"] == "seated_knee_extension"
        assert msg1["update"]["pose_detected"] is True
        assert msg1["update"]["provenance"] == DataProvenance.ESTIMATED_2D_CV.value

        # 2. JSON base64 frame attempting to spoof patient_id and exercise_id
        ws.send_json(
            {
                "type": "frame",
                "jpeg_base64": jpeg_b64,
                "timestamp_sec": 0.25,
                "patient_id": "attacker-pat-999",
                "exercise_id": "shoulder_flexion",
            }
        )
        msg2 = ws.receive_json()
        assert msg2["type"] == "frame_update"
        assert msg2["update"]["exercise_id"] == "seated_knee_extension"

        # 3. Finalize session
        ws.send_json({"type": "finalize"})
        final_msg = ws.receive_json()
        assert final_msg["type"] == "session_summary"
        summary = final_msg["summary"]
        assert summary["session_id"] == "sess-live-1"
        assert summary["patient_id"] == "pat-123"
        assert summary["exercise_id"] == "seated_knee_extension"
        assert summary["frames_processed"] >= 1
        assert summary["provenance"] == DataProvenance.ESTIMATED_2D_CV.value
        assert summary["review_status"] == ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW.value
        assert isinstance(final_msg["summary_signature"], str) and len(final_msg["summary_signature"]) > 20

    # Cleanup verified after close
    assert len(app.state.active_sessions) == 0
    assert len(detectors) == 1 and detectors[0].closed is True


def test_websocket_handles_invalid_frames_safely_and_cleans_up_on_abrupt_disconnect() -> None:
    detectors: list[_FakePoseDetector] = []

    def make_detector() -> _FakePoseDetector:
        det = _FakePoseDetector()
        detectors.append(det)
        return det

    app = create_app(
        signing_secret=TEST_SECRET,
        pose_detector_factory=make_detector,
        max_frame_bytes=1024,
    )
    client = TestClient(app)
    token = sign_session_token(_make_claims(session_id="sess-err-1"), TEST_SECRET)

    with client.websocket_connect(f"/ws/cv/session?token={token}") as ws:
        assert ws.receive_json()["type"] == "session_started"

        # Non-JPEG binary payload
        ws.send_bytes(b"not-a-jpeg-image")
        err1 = ws.receive_json()
        assert err1["type"] == "error"
        assert err1["code"] == "INVALID_JPEG_HEADER"

        # Oversized binary payload
        ws.send_bytes(b"\xff\xd8\xff" + b"0" * 2000)
        err2 = ws.receive_json()
        assert err2["type"] == "error"
        assert err2["code"] == "FRAME_TOO_LARGE"

        # Invalid JSON text
        ws.send_text("{broken json")
        err3 = ws.receive_json()
        assert err3["type"] == "error"
        assert err3["code"] == "INVALID_JSON"

        # Unknown control message type
        ws.send_json({"type": "hack_session"})
        err4 = ws.receive_json()
        assert err4["type"] == "error"
        assert err4["code"] == "UNKNOWN_MESSAGE_TYPE"

        # Abrupt disconnect without calling finalize
        assert "sess-err-1" in app.state.active_sessions

    # Engine & detector must be cleaned up on abrupt disconnect
    assert len(app.state.active_sessions) == 0
    assert len(detectors) == 1 and detectors[0].closed is True
