"""Grounded Rehabilitation Knowledge RAG (Retrieval-Augmented Generation).

Provides deterministic, local, provenance-tracked retrieval over:
1. All 20 validated physiotherapy exercises in `ExerciseRegistry`.
2. Curated safe home-rehabilitation & clinical-escalation guidelines (Arabic & English).

Governance:
- Zero external API keys required; zero fabricated clinical claims.
- Every response includes explicit source citations and `ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW`.
- Explicitly states when no matching knowledge chunk exists rather than hallucinating.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from typing import Optional

from pydantic import BaseModel, Field

from raha_ai_engine.exercises.exercise_registry import ExerciseRegistry
from raha_ai_engine.schemas.common import CLINICAL_DISCLAIMER, DataProvenance, ReviewStatus

_TOKEN_RE = re.compile(r"[a-zA-Z0-9\u0600-\u06FF]+")


def _tokenize(text: str) -> list[str]:
    return [tok.lower() for tok in _TOKEN_RE.findall(text) if len(tok) >= 2]


class KnowledgeDocument(BaseModel):
    source_id: str
    category: str
    title: str
    content: str
    tags: list[str] = Field(default_factory=list)


class RetrievedChunk(BaseModel):
    source_id: str
    category: str
    title: str
    excerpt: str
    score: float


class RagQueryResponse(BaseModel):
    query: str
    grounded: bool
    answer_en: str
    answer_ar: str
    citations: list[RetrievedChunk] = Field(default_factory=list)
    provenance: list[DataProvenance] = Field(
        default_factory=lambda: [DataProvenance.AI_GENERATED_SUMMARY]
    )
    review_status: ReviewStatus = ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW
    clinical_disclaimer: str = CLINICAL_DISCLAIMER


_CURATED_GUIDELINES: list[KnowledgeDocument] = [
    KnowledgeDocument(
        source_id="guide-pain-threshold",
        category="safety_guideline",
        title="Safe Pain Monitoring During Home Rehabilitation (Traffic Light Rule)",
        content=(
            "Mild discomfort up to 3/10 that settles quickly after exercise is generally acceptable "
            "during supervised rehabilitation. Pain of 4-6/10 warrants reducing range of motion or "
            "repetitions. Sharp pain, pain >= 7/10, numbness, tingling, swelling, or joint buckling "
            "requires stopping the exercise immediately and contacting the treating physiotherapist. "
            "الألم البسيط حتى 3 من 10 مقبول مؤقتاً، أما الألم الحاد أو التنميل أو التورم فيتطلب إيقاف التمرين فوراً."
        ),
        tags=["pain", "safety", "stop", "numbness", "swelling", "ألم", "تنميل", "تورم", "أمان"],
    ),
    KnowledgeDocument(
        source_id="guide-rom-progression",
        category="clinical_guideline",
        title="Range of Motion (ROM) Progression & 2D Camera Measurement Limits",
        content=(
            "2D webcam pose estimation provides estimated joint angles for home adherence and trend "
            "tracking, not diagnostic goniometry. Keep camera perpendicular to the movement plane, "
            "ensure full body visibility and good lighting, and perform repetitions slowly with a brief "
            "hold at peak range of motion. قياس المدى الحركي بالكاميرا تقديري لمتابعة التقدم ويحتاج إضاءة جيدة وزاوية تصوير جانبية واضحة."
        ),
        tags=["rom", "angle", "camera", "goniometry", "progress", "المدى الحركي", "كاميرا", "زاوية"],
    ),
    KnowledgeDocument(
        source_id="guide-clinician-review",
        category="governance_policy",
        title="Mandatory Clinician Review for Medical Reports & Exercise Changes",
        content=(
            "All AI OCR extractions of X-ray, MRI, lab, or prescription documents are preliminary "
            "drafts pending clinician verification. Patients should never alter prescribed sets, "
            "repetitions, or medications without their physiotherapist or physician approval. "
            "جميع تحليلات الذكاء الاصطناعي للتقارير الطبية أولية وتحتاج اعتماد الطبيب المعالج."
        ),
        tags=["ocr", "mri", "xray", "report", "clinician", "approval", "تقرير", "أشعة", "اعتماد الطبيب"],
    ),
    KnowledgeDocument(
        source_id="guide-warmup-breathing",
        category="rehab_basics",
        title="Breathing, Tempo, and Rest Intervals in Physiotherapy",
        content=(
            "Avoid holding your breath during strengthening or stretching exercises. Exhale smoothly "
            "during exertion and inhale during the return phase. Take 30-60 seconds of rest between "
            "sets and stop if compensatory trunk leaning or shoulder shrugging appears. "
            "حافظ على التنفس المنتظم والراحة بين المجموعات وتجنب حبس النفس أثناء التمرين."
        ),
        tags=["breathing", "rest", "sets", "tempo", "warmup", "تنفس", "راحة", "مجموعات"],
    ),
]


class RehabKnowledgeRAG:
    """TF-IDF cosine-similarity retriever grounded in Raha Tech's verified exercise & safety corpus."""

    def __init__(self, registry: Optional[ExerciseRegistry] = None) -> None:
        self._registry = registry or ExerciseRegistry(load_builtin=True)
        self._documents: list[KnowledgeDocument] = []
        self._doc_term_freqs: list[Counter[str]] = []
        self._idf: dict[str, float] = {}
        self._build_index()

    def _build_index(self) -> None:
        docs: list[KnowledgeDocument] = list(_CURATED_GUIDELINES)
        for ex in self._registry.list_all():
            views = ", ".join(v.value for v in ex.required_camera_views)
            joints = ", ".join(ex.relevant_joints)
            primary_rule = ex.joint_angle_rules[0]
            safety_note = " ".join(ex.safety_limitations[:2])
            cue_text = (
                f"{ex.exercise_name} ({ex.exercise_id}). "
                f"Category: {ex.exercise_category.value}. Body region: {ex.target_body_region}. "
                f"Joints: {joints}. Camera views: {views}. "
                f"Camera setup: {ex.camera_positioning_instructions} "
                f"Start phase: {ex.start_phase.min_value}-{ex.start_phase.max_value} deg; "
                f"Peak phase: {ex.peak_phase.min_value}-{ex.peak_phase.max_value} deg "
                f"(min valid ROM {primary_rule.min_valid_rom} deg). "
                f"Safety limitations: {safety_note}"
            )
            docs.append(
                KnowledgeDocument(
                    source_id=f"exercise:{ex.exercise_id}",
                    category="exercise_protocol",
                    title=ex.exercise_name,
                    content=cue_text,
                    tags=[
                        ex.exercise_id,
                        ex.exercise_category.value,
                        ex.target_body_region,
                        *ex.relevant_joints,
                    ],
                )
            )

        self._documents = docs
        self._doc_term_freqs = []
        df: Counter[str] = Counter()

        for doc in docs:
            tokens = _tokenize(f"{doc.title} {doc.content} {' '.join(doc.tags)}")
            tf = Counter(tokens)
            self._doc_term_freqs.append(tf)
            for term in tf:
                df[term] += 1

        n_docs = max(1, len(docs))
        self._idf = {
            term: math.log((1 + n_docs) / (1 + count)) + 1.0
            for term, count in df.items()
        }

    def _tfidf_vector(self, tf: Counter[str]) -> dict[str, float]:
        return {term: freq * self._idf.get(term, 1.0) for term, freq in tf.items()}

    @staticmethod
    def _cosine(a: dict[str, float], b: dict[str, float]) -> float:
        if not a or not b:
            return 0.0
        dot = sum(val * b.get(term, 0.0) for term, val in a.items())
        if dot <= 0.0:
            return 0.0
        norm_a = math.sqrt(sum(v * v for v in a.values()))
        norm_b = math.sqrt(sum(v * v for v in b.values()))
        if norm_a == 0.0 or norm_b == 0.0:
            return 0.0
        return dot / (norm_a * norm_b)

    def query(self, question: str, *, top_k: int = 3) -> RagQueryResponse:
        clean_q = question.strip()
        q_tokens = _tokenize(clean_q)
        if not q_tokens:
            return RagQueryResponse(
                query=clean_q,
                grounded=False,
                answer_en="Please enter a specific physiotherapy exercise or rehabilitation safety question.",
                answer_ar="يرجى إدخال سؤال محدد حول تمارين العلاج الطبيعي أو إرشادات السلامة التأهيلية.",
                citations=[],
            )

        q_vec = self._tfidf_vector(Counter(q_tokens))
        scored: list[tuple[float, KnowledgeDocument]] = []
        for doc, tf in zip(self._documents, self._doc_term_freqs):
            score = self._cosine(q_vec, self._tfidf_vector(tf))
            if score > 0.05:
                scored.append((score, doc))

        scored.sort(key=lambda item: item[0], reverse=True)
        top_matches = scored[: max(1, min(top_k, 5))]

        if not top_matches:
            return RagQueryResponse(
                query=clean_q,
                grounded=False,
                answer_en=(
                    "No verified protocol in the Raha Tech knowledge base matched your question. "
                    "Please consult your treating physiotherapist for individualized clinical advice."
                ),
                answer_ar=(
                    "لم يتم العثور على بروتوكول مطابق في قاعدة معرفة راحة تك لهذا السؤال. "
                    "يرجى استشارة أخصائي العلاج الطبيعي المعالج للحصول على توجيه طبي مخصص."
                ),
                citations=[],
            )

        citations = [
            RetrievedChunk(
                source_id=doc.source_id,
                category=doc.category,
                title=doc.title,
                excerpt=doc.content[:280],
                score=round(score, 4),
            )
            for score, doc in top_matches
        ]

        top_summary = " ".join(c.excerpt for c in citations[:2])
        titles_joined = ", ".join(c.title for c in citations)

        return RagQueryResponse(
            query=clean_q,
            grounded=True,
            answer_en=(
                f"Based on Raha Tech's rehabilitation knowledge base ({titles_joined}): "
                f"{top_summary}"
            ),
            answer_ar=(
                f"بناءً على قاعدة المعرفة التأهيلية في راحة تك ({titles_joined}): "
                f"{top_summary}"
            ),
            citations=citations,
        )
