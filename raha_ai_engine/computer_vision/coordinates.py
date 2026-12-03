"""Coordinate conversion and 2D distance utilities for Computer Vision.

Coordinate System Conventions:
- Normalized coordinates follow MediaPipe image space: `x` in [0, 1] (left to right),
  `y` in [0, 1] (top to bottom). Values slightly outside [0, 1] indicate a landmark
  projected outside the visible frame.
- Pixel coordinates are image-space pixels: `x_px = x * image_width`,
  `y_px = y * image_height`.

Clinical & Physical Limitation:
- Monocular RGB images do NOT provide calibrated real-world physical distances
  (such as centimeters or meters). All distances returned here are strictly
  dimensionless normalized image distances or image-space pixel distances.
"""

from __future__ import annotations

import math

from pydantic import BaseModel, Field

from raha_ai_engine.schemas.movement import LandmarkPoint


class PixelPoint(BaseModel):
    """2D point expressed strictly in image pixel coordinates (NOT real-world units)."""

    x_px: float = Field(..., description="Horizontal pixel coordinate.")
    y_px: float = Field(..., description="Vertical pixel coordinate.")
    image_width: int = Field(..., gt=0)
    image_height: int = Field(..., gt=0)


def is_finite_point(x: float, y: float) -> bool:
    """Return True if both coordinates are finite real numbers (not NaN or Inf)."""
    return math.isfinite(x) and math.isfinite(y)


def is_landmark_usable(
    landmark: LandmarkPoint | None,
    *,
    min_visibility: float = 0.5,
) -> bool:
    """Validate that a landmark exists, has finite coordinates, and meets visibility."""
    if landmark is None:
        return False
    if not is_finite_point(landmark.x, landmark.y):
        return False
    if not math.isfinite(landmark.visibility):
        return False
    return landmark.visibility >= min_visibility


def normalized_to_pixel(
    landmark: LandmarkPoint,
    image_width: int,
    image_height: int,
    *,
    clamp: bool = False,
) -> PixelPoint:
    """Convert a normalized `LandmarkPoint` into image-space `PixelPoint`.

    Raises:
        ValueError: If image dimensions are non-positive or coordinates are non-finite.
    """
    if image_width <= 0 or image_height <= 0:
        raise ValueError(
            f"Image dimensions must be positive, got ({image_width}, {image_height})."
        )
    if not is_finite_point(landmark.x, landmark.y):
        raise ValueError(
            f"Landmark '{landmark.name}' has non-finite coordinates: ({landmark.x}, {landmark.y})."
        )

    x_px = landmark.x * image_width
    y_px = landmark.y * image_height
    if clamp:
        x_px = max(0.0, min(float(image_width - 1), x_px))
        y_px = max(0.0, min(float(image_height - 1), y_px))

    return PixelPoint(
        x_px=x_px,
        y_px=y_px,
        image_width=image_width,
        image_height=image_height,
    )


def pixel_to_normalized(
    x_px: float,
    y_px: float,
    image_width: int,
    image_height: int,
) -> tuple[float, float]:
    """Convert image-space pixel coordinates into normalized [0, 1] image coordinates."""
    if image_width <= 0 or image_height <= 0:
        raise ValueError(
            f"Image dimensions must be positive, got ({image_width}, {image_height})."
        )
    if not is_finite_point(x_px, y_px):
        raise ValueError(f"Pixel coordinates must be finite, got ({x_px}, {y_px}).")
    return (x_px / float(image_width), y_px / float(image_height))


def normalized_distance_2d(a: LandmarkPoint, b: LandmarkPoint) -> float:
    """Euclidean distance in dimensionless normalized image coordinates.

    NOTE: This is NOT a physical real-world distance and depends on aspect ratio
    and camera framing.
    """
    if not is_finite_point(a.x, a.y) or not is_finite_point(b.x, b.y):
        raise ValueError("Cannot compute normalized distance with non-finite coordinates.")
    return math.hypot(a.x - b.x, a.y - b.y)


def pixel_distance_2d(
    a: LandmarkPoint,
    b: LandmarkPoint,
    image_width: int,
    image_height: int,
) -> float:
    """Euclidean distance in image pixels between two normalized landmarks.

    NOTE: Pixel distance is strictly an image-plane heuristic and does NOT
    measure real-world distance (e.g., meters or centimeters) from a single RGB camera.
    """
    pa = normalized_to_pixel(a, image_width, image_height, clamp=False)
    pb = normalized_to_pixel(b, image_width, image_height, clamp=False)
    return math.hypot(pa.x_px - pb.x_px, pa.y_px - pb.y_px)
