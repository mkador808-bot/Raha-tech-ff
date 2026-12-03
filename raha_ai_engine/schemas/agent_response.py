"""RAG retrieval and multi-agent response schemas."""

from __future__ import annotations

from enum import Enum
from typing import Any

from pydantic import BaseModel, Field

from raha_ai_engine.schemas.common import BaseContract, CLINICAL_DISCLAIMER, WarningItem


class AgentType(str, Enum):
    PHYSIOTHERAPY_KNOWLEDGE = "physiotherapy_knowledge_agent"
    REHABILITATION_SESSION = "rehabilitation_session_agent"
    PROGRESS_ANALYSIS = "progress_analysis_agent"
    MEDICAL_DOCUMENT = "medical_document_agent"
    PHYSIOTHERAPIST_ASSISTANT = "physiotherapist_assistant"
    MEDICATION_REMINDER = "medication_reminder_agent"
    DOMAIN_REFUSAL = "domain_refusal"


class SourceCitation(BaseModel):
    """Source attribution for retrieved RAG knowledge chunks."""

    document_id: str
    source_title: str
    source_path: str
    category: str
    chunk_index: int
    similarity_score: float = Field(..., ge=0.0, le=1.0)
    excerpt: str


class RAGResponse(BaseContract):
    """Structured source-grounded RAG answer."""

    query: str
    answer: str
    has_sufficient_context: bool
    citations: list[SourceCitation] = Field(default_factory=list)
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    provider_used: str
    warnings: list[WarningItem] = Field(default_factory=list)
    disclaimer: str = CLINICAL_DISCLAIMER


class AgentRequest(BaseModel):
    """Normalized request sent to the multi-agent router."""

    user_message: str
    user_role: str = Field(default="patient", description="'patient' or 'physiotherapist'")
    requested_agent: AgentType | None = None
    patient_id: str | None = None
    context_payload: dict[str, Any] = Field(default_factory=dict)
    specialty_filter: str | None = None


class AgentResponse(BaseContract):
    """Structured, safety-validated response returned by any Raha agent."""

    agent_used: AgentType
    domain_allowed: bool = True
    safety_passed: bool = True
    answer: str
    structured_data: dict[str, Any] = Field(default_factory=dict)
    citations: list[SourceCitation] = Field(default_factory=list)
    warnings: list[WarningItem] = Field(default_factory=list)
    escalation_recommended: bool = False
    escalation_reason: str | None = None
    provider_used: str = "deterministic"
    disclaimer: str = CLINICAL_DISCLAIMER
