"""Medical OCR and physiotherapist credential pre-verification schemas."""

from __future__ import annotations

from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, Field

from raha_ai_engine.schemas.common import (
    BaseContract,
    CLINICAL_DISCLAIMER,
    DataProvenance,
    QualityGrade,
    ReviewStatus,
    WarningItem,
)


class MedicalDocumentType(str, Enum):
    MEDICAL_REPORT = "medical_report"
    XRAY_REPORT = "xray_report"
    MRI_REPORT = "mri_report"
    LAB_REPORT = "lab_report"
    PRESCRIPTION = "prescription"
    PHYSIOTHERAPY_DOCUMENT = "physiotherapy_document"
    UNKNOWN = "unknown"


class ExtractedField(BaseModel):
    """Single OCR-extracted field with source provenance and confidence."""

    field_name: str
    value: Any = None
    source_text: str | None = None
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    status: Literal["extracted", "uncertain", "missing"] = "missing"
    provenance: DataProvenance = Field(default=DataProvenance.OCR_EXTRACTED)


class ImageQualityMetrics(BaseModel):
    """Objective OpenCV image quality diagnostics."""

    width: int
    height: int
    blur_score: float = Field(..., description="Variance of Laplacian; higher is sharper.")
    brightness_mean: float
    contrast_std: float
    skew_angle_deg: float = 0.0
    quality_grade: QualityGrade
    issues: list[str] = Field(default_factory=list)


class MedicalDocumentExtractionResult(BaseContract):
    """Unapproved clinician-review draft produced from medical document OCR."""

    document_id: str | None = None
    source_filename: str
    document_type: MedicalDocumentType = MedicalDocumentType.UNKNOWN
    document_type_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    languages_detected: list[str] = Field(default_factory=list)
    ocr_engine_used: str
    image_quality: ImageQualityMetrics | None = None
    raw_text: str = ""
    average_ocr_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    extracted_fields: dict[str, ExtractedField] = Field(default_factory=dict)
    missing_fields: list[str] = Field(default_factory=list)
    uncertain_fields: list[str] = Field(default_factory=list)
    radiology_safety_notice: str | None = Field(
        default=None,
        description="Explicit notice that OCR extracts text only and does not diagnose raw imaging.",
    )
    ai_draft_summary: str = ""
    warnings: list[WarningItem] = Field(default_factory=list)
    review_status: ReviewStatus = ReviewStatus.DRAFT_PENDING_CLINICIAN_REVIEW
    clinician_approved: bool = Field(
        default=False,
        description="Always False from AI engine; only authorized clinicians can approve.",
    )
    disclaimer: str = CLINICAL_DISCLAIMER


class CredentialDocumentType(str, Enum):
    UNIVERSITY_GRADUATION_CERTIFICATE = "university_graduation_certificate"
    PROFESSIONAL_PRACTICE_CARD = "professional_practice_card"
    QUALIFICATION_CERTIFICATE = "qualification_certificate"
    UNKNOWN = "unknown"


class CredentialPreVerificationResult(BaseContract):
    """Preliminary pre-verification analysis for physiotherapist registration documents."""

    applicant_id: str | None = None
    source_filename: str
    document_type: CredentialDocumentType = CredentialDocumentType.UNKNOWN
    document_quality: ImageQualityMetrics | None = None
    extracted_fields: dict[str, ExtractedField] = Field(default_factory=dict)
    stamp_region_detected: bool = False
    signature_region_detected: bool = False
    authenticity_disclaimer: str = (
        "Visual detection of a stamp or signature region does NOT prove document "
        "authenticity. AI cannot definitively authenticate professional credentials "
        "without verification against an authoritative registry. Manual administrator "
        "approval is mandatory."
    )
    missing_fields: list[str] = Field(default_factory=list)
    suspicious_indicators: list[str] = Field(default_factory=list)
    duplicate_detected: bool = False
    duplicate_reference_id: str | None = None
    document_hash_sha256: str | None = None
    verification_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    manual_review_required: bool = True
    review_status: ReviewStatus = ReviewStatus.PRELIMINARY_PENDING_ADMIN_REVIEW
