"""Unit tests for grounded Rehabilitation Knowledge RAG."""

from raha_ai_engine.rag.rehab_knowledge_rag import RehabKnowledgeRAG
from raha_ai_engine.schemas.common import ReviewStatus


def test_rag_retrieves_exercise_protocol_with_citations():
    rag = RehabKnowledgeRAG()
    res = rag.query("How should I position the camera for seated knee extension?")
    assert res.grounded is True
    assert len(res.citations) >= 1
    assert any("seated_knee_extension" in c.source_id for c in res.citations)
    assert res.review_status == ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW


def test_rag_retrieves_safety_guideline_in_arabic():
    rag = RehabKnowledgeRAG()
    res = rag.query("ما هو حد الألم الآمن وهل أتوقف عند التنميل؟")
    assert res.grounded is True
    assert any(c.source_id == "guide-pain-threshold" for c in res.citations)


def test_rag_does_not_hallucinate_for_unrelated_query():
    rag = RehabKnowledgeRAG()
    res = rag.query("quantum superconducting astrophysics orbital mechanics")
    assert res.grounded is False
    assert res.citations == []
