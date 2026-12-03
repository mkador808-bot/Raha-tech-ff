"""Unit tests for the Next.js -> Python AI Engine CLI bridge."""

from raha_ai_engine.bridge.cli_bridge import handle_command


def test_bridge_health_and_list_exercises():
    health = handle_command({"command": "health"})
    assert health["ok"] is True
    assert health["data"]["exercise_count"] == 20

    listing = handle_command({"command": "list_exercises"})
    assert listing["ok"] is True
    assert listing["data"]["count"] == 20
    assert any(e["exercise_id"] == "seated_knee_extension" for e in listing["data"]["exercises"])


def test_bridge_pain_guard_and_rag_and_report():
    pg = handle_command(
        {
            "command": "pain_guard",
            "payload": {"pain_level": 8, "symptoms_text": "sharp pain"},
        }
    )
    assert pg["ok"] is True
    assert pg["data"]["should_stop_session"] is True

    rag = handle_command(
        {
            "command": "rag_query",
            "payload": {"question": "shoulder abduction camera setup"},
        }
    )
    assert rag["ok"] is True
    assert rag["data"]["grounded"] is True

    rep = handle_command(
        {
            "command": "generate_report",
            "payload": {
                "patient_id": "pat-123",
                "exercise_id": "seated_knee_extension",
                "total_reps": 10,
                "valid_reps": 9,
                "average_rom": 72.5,
                "max_rom": 80.0,
                "movement_quality_grade": "good",
            },
        }
    )
    assert rep["ok"] is True
    assert rep["data"]["review_status"] == "draft_pending_clinician_review"


def test_bridge_rejects_unknown_command():
    res = handle_command({"command": "nonexistent_cmd"})
    assert res["ok"] is False
