# Local Real-Time CV Service (`cv_api.py`) — Start & Stop Guide

This FastAPI + WebSocket service wraps `ExerciseSessionEngine` for **local development only** (bound to `127.0.0.1:8001`). Camera frames are decoded transiently in memory and are **never recorded or written to disk**.

---

## 1. Prerequisites
- Main Python 3.12 virtual environment (`.venv`) with `raha_ai_engine/requirements.txt` installed (`fastapi`, `uvicorn[standard]`, `mediapipe`, `opencv-contrib-python`).
- A local random signing secret (`CV_SESSION_SIGNING_SECRET`, at least 16 characters — 32+ recommended). Never commit real secrets.

## 2. Configure Environment Variable (Local Shell)

### PowerShell (Windows)
```powershell
$env:PYTHONPATH = "D:\AASTitems\Raha-tech"
$env:CV_SESSION_SIGNING_SECRET = "replace-with-a-local-random-secret-at-least-32-chars"
```

### Command Prompt (CMD)
```cmd
set PYTHONPATH=D:\AASTitems\Raha-tech
set CV_SESSION_SIGNING_SECRET=replace-with-a-local-random-secret-at-least-32-chars
```

*(You can also copy `raha_ai_engine/.env.example` to a local git-ignored `.env` file.)*

## 3. Start the Service (`127.0.0.1:8001`)

```powershell
cd D:\AASTitems\Raha-tech
.venv\Scripts\python.exe -m raha_ai_engine.server.cv_api
```

Verify health:
```powershell
curl http://127.0.0.1:8001/health
```
Expected response:
```json
{
  "status": "ok",
  "engine": "raha_ai_engine",
  "exercise_count": 20,
  "active_sessions": 0,
  "signing_configured": true,
  "raw_video_stored": false
}
```

## 4. Stop the Service
- Press **`Ctrl + C`** in the terminal running `cv_api.py`.
- Uvicorn shuts down cleanly and releases any active `ExerciseSessionEngine` / MediaPipe resources.

## 5. WebSocket Protocol Summary (`ws://127.0.0.1:8001/ws/cv/session?token=<HMAC_TOKEN>`)
- **Authentication:** Short-lived HMAC-SHA256 signed token (`<base64url_payload>.<base64url_sig>`) validated for signature, expiry, TTL, required claims (`session_id`, `patient_id`, `booking_id`, `prescription_id`, `exercise_id`, `iat`, `exp`), and canonical `exercise_id`.
- **Client → Server:**
  - Binary JPEG frame bytes, **or** JSON `{"type": "frame", "jpeg_base64": "...", "timestamp_sec": 0.25}`
  - JSON `{"type": "finalize"}` (or `"stop"`) to end the session and receive `ExerciseSessionSummary`
  - JSON `{"type": "ping"}` → `{"type": "pong"}`
- **Server → Client:**
  - `{"type": "session_started", ...}`
  - `{"type": "frame_update", "update": <SessionFrameUpdate>}`
  - `{"type": "session_summary", "summary": <ExerciseSessionSummary>, "summary_signature": "..."}`
  - `{"type": "error", "code": "...", "message": "..."}`
