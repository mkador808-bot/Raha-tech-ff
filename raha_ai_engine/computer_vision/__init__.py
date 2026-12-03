"""Foundational Computer Vision modules for Raha Tech AI Engine (Phase 2B)."""

from raha_ai_engine.computer_vision.coordinates import (
    PixelPoint,
    is_finite_point,
    is_landmark_usable,
    normalized_distance_2d,
    normalized_to_pixel,
    pixel_distance_2d,
    pixel_to_normalized,
)
from raha_ai_engine.computer_vision.joint_angle_calculator import (
    JOINT_LANDMARK_TRIPLETS,
    JointAngleCalculator,
    JointSide,
    SupportedJointName,
    compute_three_point_angle_2d,
)
from raha_ai_engine.computer_vision.landmark_detector import (
    CORE_REHAB_LANDMARKS,
    POSE_LANDMARK_NAMES,
    MediaPipePoseDetector,
    PoseDetectorProtocol,
    build_pose_frame_result,
)
from raha_ai_engine.computer_vision.movement_quality import (
    UNSUPPORTED_CAMERA_MESSAGE,
    MovementQualityAnalyzer,
    MovementQualityReport,
    QualityMetricScore,
)
from raha_ai_engine.computer_vision.repetition_counter import (
    PhaseUpdateResult,
    RepetitionCounter,
)
from raha_ai_engine.computer_vision.rom_analyzer import ROMAnalyzer
from raha_ai_engine.computer_vision.session_engine import (
    ExerciseSessionEngine,
    ExerciseSessionSummary,
    SessionFrameUpdate,
)
from raha_ai_engine.computer_vision.smoother import CausalEMASmoother

__all__ = [
    "PixelPoint",
    "is_finite_point",
    "is_landmark_usable",
    "normalized_to_pixel",
    "pixel_to_normalized",
    "normalized_distance_2d",
    "pixel_distance_2d",
    "CausalEMASmoother",
    "POSE_LANDMARK_NAMES",
    "CORE_REHAB_LANDMARKS",
    "PoseDetectorProtocol",
    "MediaPipePoseDetector",
    "build_pose_frame_result",
    "JOINT_LANDMARK_TRIPLETS",
    "JointSide",
    "SupportedJointName",
    "compute_three_point_angle_2d",
    "JointAngleCalculator",
    "PhaseUpdateResult",
    "RepetitionCounter",
    "ROMAnalyzer",
    "UNSUPPORTED_CAMERA_MESSAGE",
    "QualityMetricScore",
    "MovementQualityReport",
    "MovementQualityAnalyzer",
    "SessionFrameUpdate",
    "ExerciseSessionSummary",
    "ExerciseSessionEngine",
]
