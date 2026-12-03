"""Local Webcam Demo for the Raha Tech Computer Vision Engine.

Reuses `ExerciseRegistry`, `ExerciseSessionEngine`, and `normalized_to_pixel`
directly without duplicating CV logic.

Disclaimer:
    All angles and ROM figures displayed are 2D computer-vision estimates
    (`ESTIMATED_2D_CV`) for local demonstration only — NOT clinically validated
    goniometric measurements or medical diagnoses.
"""

from __future__ import annotations

import argparse
import time
from typing import Any, Callable

import cv2
import numpy as np

from raha_ai_engine.computer_vision import (
    ExerciseSessionEngine,
    ExerciseSessionSummary,
    PoseDetectorProtocol,
    SessionFrameUpdate,
    normalized_to_pixel,
)
from raha_ai_engine.exercises import ExerciseRegistry
from raha_ai_engine.schemas.exercise import ExerciseConfig, MovementMode
from raha_ai_engine.schemas.movement import CameraView, PoseFrameResult

# Standard body skeleton connections among the 33 MediaPipe Pose landmarks
_POSE_CONNECTIONS: tuple[tuple[str, str], ...] = (
    ("left_shoulder", "right_shoulder"),
    ("left_shoulder", "left_elbow"),
    ("left_elbow", "left_wrist"),
    ("right_shoulder", "right_elbow"),
    ("right_elbow", "right_wrist"),
    ("left_shoulder", "left_hip"),
    ("right_shoulder", "right_hip"),
    ("left_hip", "right_hip"),
    ("left_hip", "left_knee"),
    ("left_knee", "left_ankle"),
    ("left_ankle", "left_heel"),
    ("left_ankle", "left_foot_index"),
    ("right_hip", "right_knee"),
    ("right_knee", "right_ankle"),
    ("right_ankle", "right_heel"),
    ("right_ankle", "right_foot_index"),
)


def _select_exercise_interactively(registry: ExerciseRegistry) -> str:
    """Prompt the user in the terminal to pick one of the 20 exercises."""
    ids = registry.list_ids()
    print("\n=== Raha Tech CV Demo — Select an Exercise ===")
    for idx, ex_id in enumerate(ids, start=1):
        cfg = registry.get(ex_id)
        print(f"  {idx:2d}. {cfg.exercise_name} ({ex_id})")
    while True:
        raw = input("\nEnter exercise number (1-20) or ID [1]: ").strip()
        if not raw:
            return ids[0]
        if raw.isdigit():
            num = int(raw)
            if 1 <= num <= len(ids):
                return ids[num - 1]
        elif raw in registry:
            return raw
        print("Invalid selection. Please enter a number from 1 to 20 or a valid exercise ID.")


def _default_camera_view(cfg: ExerciseConfig, side: str) -> CameraView:
    """Choose a default supported CameraView aligned with the active side."""
    views = cfg.required_camera_views
    if side == "right" and (CameraView.SIDE_RIGHT in views or CameraView.SIDE_EITHER in views):
        return CameraView.SIDE_RIGHT
    if side == "left" and (CameraView.SIDE_LEFT in views or CameraView.SIDE_EITHER in views):
        return CameraView.SIDE_LEFT
    first = views[0]
    return CameraView.SIDE_RIGHT if first == CameraView.SIDE_EITHER else first


def resolve_side_and_camera_view(
    cfg: ExerciseConfig,
    *,
    side: str | None,
    camera_view: CameraView | None,
) -> tuple[str, CameraView]:
    """Align active anatomical side and camera view while preserving explicit side selection."""
    if side is not None:
        resolved_side = side
        resolved_view = camera_view or _default_camera_view(cfg, resolved_side)
        return resolved_side, resolved_view

    if camera_view == CameraView.SIDE_LEFT:
        return "left", CameraView.SIDE_LEFT
    if camera_view == CameraView.SIDE_RIGHT:
        return "right", CameraView.SIDE_RIGHT

    resolved_side = "right"
    resolved_view = camera_view or _default_camera_view(cfg, resolved_side)
    return resolved_side, resolved_view


def draw_pose_and_hud(
    frame: np.ndarray,
    *,
    cfg: ExerciseConfig,
    pose_result: PoseFrameResult | None,
    update: SessionFrameUpdate,
    live_rom: float | None,
) -> np.ndarray:
    """Draw 2D pose landmarks, skeleton connections, and live status HUD on a frame copy."""
    canvas = frame.copy()
    h, w = canvas.shape[:2]

    # 1. Draw pose connections and landmarks
    if pose_result is not None and pose_result.detected and pose_result.landmarks:
        pts: dict[str, tuple[int, int]] = {}
        for name, lm in pose_result.landmarks.items():
            if lm.visibility >= cfg.confidence_requirements:
                px = normalized_to_pixel(lm, w, h, clamp=True)
                pts[name] = (int(px.x_px), int(px.y_px))

        for start_name, end_name in _POSE_CONNECTIONS:
            if start_name in pts and end_name in pts:
                cv2.line(canvas, pts[start_name], pts[end_name], (0, 220, 120), 2)
        for coord in pts.values():
            cv2.circle(canvas, coord, 4, (0, 180, 255), -1)

    # 2. Translucent HUD panel
    overlay = canvas.copy()
    cv2.rectangle(overlay, (10, 10), (min(w - 10, 460), 215), (20, 20, 20), -1)
    cv2.addWeighted(overlay, 0.65, canvas, 0.35, 0, canvas)

    angle_text = (
        f"{update.primary_joint_angle.angle_degrees:.1f} deg (2D est.)"
        if update.primary_joint_angle and update.primary_joint_angle.angle_degrees is not None
        else "N/A"
    )
    rom_text = f"{live_rom:.1f} deg (2D est.)" if live_rom is not None else "N/A"
    conf = pose_result.overall_confidence if pose_result is not None else 0.0
    tracking_ok = update.pose_detected and update.is_frame_valid and conf >= cfg.confidence_requirements
    quality_status = "GOOD" if (tracking_ok and conf >= 0.75) else ("FAIR" if tracking_ok else "UNRELIABLE")
    rep_label = (
        f"Hold: {update.hold_duration_sec or 0.0:.1f}s"
        if cfg.movement_mode == MovementMode.STATIC_STRETCH_HOLD
        else f"Reps: {update.valid_repetitions} valid / {update.invalid_repetitions} invalid"
    )

    hud_lines = [
        f"Exercise: {cfg.exercise_name}",
        f"Joint Angle: {angle_text}",
        f"Estimated ROM: {rom_text}",
        f"{rep_label}",
        f"Phase: {update.phase.value.upper()}",
        f"Quality Status: {quality_status} | Conf: {conf:.2f}",
        "Press Q to stop | 2D CV estimate (not clinical)",
    ]
    y = 34
    for idx, text in enumerate(hud_lines):
        color = (240, 240, 240) if idx < 6 else (180, 200, 220)
        cv2.putText(canvas, text, (20, y), cv2.FONT_HERSHEY_SIMPLEX, 0.55, color, 1, cv2.LINE_AA)
        y += 26

    # 3. Clear warning banner when pose tracking is unreliable
    if not tracking_ok:
        warn_msg = "WARNING: Pose tracking unreliable - adjust camera/lighting"
        cv2.rectangle(canvas, (10, h - 46), (w - 10, h - 10), (0, 0, 180), -1)
        cv2.putText(
            canvas, warn_msg, (20, h - 22), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 2, cv2.LINE_AA
        )

    return canvas


def print_session_summary(summary: ExerciseSessionSummary) -> None:
    """Print a concise session summary to stdout when the demo ends."""
    print("\n================ Raha Tech CV Session Summary ================")
    print(f"Exercise:          {summary.exercise_name} ({summary.exercise_id})")
    print(f"Camera View:       {summary.camera_view.value} (supported={summary.camera_view_supported})")
    print(f"Duration:          {summary.duration_sec:.2f}s | Frames processed: {summary.frames_processed}")
    print(f"Valid Repetitions: {summary.repetition_summary.valid_repetitions}")
    print(f"Invalid Attempts:  {summary.repetition_summary.invalid_repetitions}")
    if summary.repetition_summary.hold_duration_sec is not None:
        print(f"Hold Duration:     {summary.repetition_summary.hold_duration_sec:.2f}s")
    print(
        f"Estimated 2D ROM:  {summary.rom_summary.estimated_rom} deg "
        f"(min={summary.rom_summary.minimum_angle}, max={summary.rom_summary.maximum_angle}) "
        f"[{summary.provenance.value}]"
    )
    print(f"Movement Quality:  {summary.movement_quality.overall_grade.value} (reliable={summary.evaluation_reliable})")
    if summary.movement_quality.detected_issues:
        print(f"Detected Issues:   {', '.join(summary.movement_quality.detected_issues)}")
    print(f"Disclaimer:        {summary.disclaimer}")
    print("==============================================================\n")


def run_webcam_demo(
    *,
    exercise_id: str,
    camera_index: int = 0,
    side: str | None = None,
    camera_view: CameraView | None = None,
    target_fps: float | None = 15.0,
    headless: bool = False,
    max_frames: int | None = None,
    capture_factory: Callable[[int], Any] | None = None,
    pose_detector: PoseDetectorProtocol | None = None,
) -> ExerciseSessionSummary:
    """Run the webcam demo loop and return the final `ExerciseSessionSummary`."""
    registry = ExerciseRegistry()
    cfg = registry.get(exercise_id)
    resolved_side, resolved_view = resolve_side_and_camera_view(
        cfg, side=side, camera_view=camera_view
    )

    print(f"\nStarting Raha Tech Webcam Demo: {cfg.exercise_name} (side={resolved_side}, view={resolved_view.value})")
    print(f"Camera setup: {cfg.camera_positioning_instructions}")
    print("Press 'Q' in the video window to stop.\n")

    factory = capture_factory or cv2.VideoCapture
    cap = factory(camera_index)
    if not cap.isOpened():
        cap.release()
        raise RuntimeError(f"Could not open webcam at camera index {camera_index}.")

    min_angle: float | None = None
    max_angle: float | None = None
    start_time = time.monotonic()
    frame_count = 0

    try:
        with ExerciseSessionEngine(
            cfg,
            side=resolved_side,  # type: ignore[arg-type]
            camera_view=resolved_view,
            target_fps=target_fps,
            pose_detector=pose_detector,
        ) as engine:
            while True:
                if max_frames is not None and frame_count >= max_frames:
                    break
                ok, frame = cap.read()
                if not ok or frame is None:
                    break
                frame_count += 1
                elapsed = round(time.monotonic() - start_time, 4)
                update = engine.process_frame(frame, timestamp_sec=elapsed, color_space="BGR")

                if (
                    update.primary_joint_angle is not None
                    and update.primary_joint_angle.is_valid
                    and update.primary_joint_angle.angle_degrees is not None
                ):
                    ang = update.primary_joint_angle.angle_degrees
                    min_angle = ang if min_angle is None else min(min_angle, ang)
                    max_angle = ang if max_angle is None else max(max_angle, ang)

                live_rom = (
                    round(max_angle - min_angle, 2)
                    if min_angle is not None and max_angle is not None
                    else None
                )

                annotated = draw_pose_and_hud(
                    frame,
                    cfg=cfg,
                    pose_result=engine.last_pose_result,
                    update=update,
                    live_rom=live_rom,
                )
                if not headless:
                    cv2.imshow(f"Raha Tech CV Demo - {cfg.exercise_name}", annotated)
                    if (cv2.waitKey(1) & 0xFF) in (ord("q"), ord("Q")):
                        break

            summary = engine.finalize()
    finally:
        cap.release()
        if not headless:
            cv2.destroyAllWindows()

    print_session_summary(summary)
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Raha Tech Local Webcam CV Demo")
    parser.add_argument("--exercise", type=str, default=None, help="Exercise ID from the 20 built-in configs.")
    parser.add_argument("--camera-index", type=int, default=0, help="OpenCV webcam index (default: 0).")
    parser.add_argument(
        "--side",
        choices=["left", "right"],
        default=None,
        help="Active anatomical side (defaults to align with camera view).",
    )
    parser.add_argument("--view", type=str, default=None, help="Override CameraView (e.g., side_right, front).")
    parser.add_argument("--fps", type=float, default=15.0, help="Target processing FPS (default: 15).")
    parser.add_argument("--list-exercises", action="store_true", help="List all 20 exercise IDs and exit.")
    args = parser.parse_args()

    registry = ExerciseRegistry()
    if args.list_exercises:
        for idx, ex_id in enumerate(registry.list_ids(), start=1):
            print(f"{idx:2d}. {ex_id} — {registry.get(ex_id).exercise_name}")
        return 0

    exercise_id = args.exercise or _select_exercise_interactively(registry)
    view = CameraView(args.view) if args.view else None
    run_webcam_demo(
        exercise_id=exercise_id,
        camera_index=args.camera_index,
        side=args.side,
        camera_view=view,
        target_fps=args.fps,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
