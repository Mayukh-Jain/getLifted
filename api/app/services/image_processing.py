"""Image validation, EXIF/location stripping, downscaling, and JPEG re-encoding."""

import io

from fastapi import status
from PIL import Image, ImageOps, UnidentifiedImageError

from app.errors import AppError

MAX_IMAGE_BYTES = 6 * 1024 * 1024
MAX_LONG_SIDE_PX = 1280
Image.MAX_IMAGE_PIXELS = 40_000_000

ALLOWED_MIME_TYPES: frozenset[str] = frozenset(
    {"image/jpeg", "image/jpg", "image/png", "image/webp"}
)
ALLOWED_PIL_FORMATS: frozenset[str] = frozenset({"JPEG", "PNG", "WEBP"})


def sanitize_and_resize_image(
    raw_bytes: bytes,
    content_type: str | None = None,
) -> bytes:
    """Validate image bytes, strip EXIF/metadata, downscale to <=1280px, and encode JPEG."""
    if not raw_bytes:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="invalid_image",
            message="Uploaded image file is empty.",
        )

    if len(raw_bytes) > MAX_IMAGE_BYTES:
        raise AppError(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            code="file_too_large",
            message="Image must be 6 MB or smaller.",
        )

    if content_type is not None:
        normalized_ct = content_type.split(";")[0].strip().lower()
        if normalized_ct and normalized_ct not in ALLOWED_MIME_TYPES:
            raise AppError(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                code="unsupported_media_type",
                message="Only JPEG, PNG, and WebP images are supported.",
            )

    try:
        with Image.open(io.BytesIO(raw_bytes)) as opened:
            if opened.format not in ALLOWED_PIL_FORMATS:
                raise AppError(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    code="unsupported_media_type",
                    message="Only JPEG, PNG, and WebP images are supported.",
                )
            transposed = ImageOps.exif_transpose(opened)
            rgb_image = _to_rgb(transposed)
    except (UnidentifiedImageError, OSError) as exc:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="invalid_image",
            message="Could not decode the uploaded image.",
        ) from exc

    if max(rgb_image.size) > MAX_LONG_SIDE_PX:
        rgb_image.thumbnail((MAX_LONG_SIDE_PX, MAX_LONG_SIDE_PX), Image.Resampling.LANCZOS)

    # Copy pixels into a fresh Image instance so no EXIF, GPS, or ancillary metadata carries over.
    clean_image = Image.new("RGB", rgb_image.size)
    clean_image.paste(rgb_image)

    output = io.BytesIO()
    clean_image.save(output, format="JPEG", quality=85, optimize=True)
    return output.getvalue()


def _to_rgb(image: Image.Image) -> Image.Image:
    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.getchannel("A"))
        return background
    if image.mode != "RGB":
        return image.convert("RGB")
    return image.copy()
