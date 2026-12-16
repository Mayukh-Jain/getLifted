"""Service logic for meal photo analysis, food matching, and retry handling."""

from collections.abc import Sequence
from difflib import SequenceMatcher
import uuid

from fastapi import status

from app.clients.storage import (
    StorageAccessDeniedError,
    StorageClient,
    StorageObjectNotFoundError,
    StorageUploadError,
)
from app.clients.vision import (
    VisionClient,
    VisionDishEstimate,
    VisionInvalidOutputError,
    VisionUpstreamError,
)
from app.errors import AppError
from app.repositories.meal import FoodCatalogItem, MealRepository
from app.schemas.meal import AnalyzedMealItem, MealAnalyzeResponse
from app.services.image_processing import sanitize_and_resize_image
from app.services.rate_limit import DailyRateLimiter

DEFAULT_FUZZY_THRESHOLD = 0.65


def _normalize_dish_name(value: str) -> str:
    return " ".join(value.strip().casefold().replace("-", " ").split())


def _base_food_name(food_name: str) -> str:
    return _normalize_dish_name(food_name.split("(")[0])


def match_dish_to_food(
    dish_name: str,
    foods: Sequence[FoodCatalogItem],
    threshold: float = DEFAULT_FUZZY_THRESHOLD,
) -> FoodCatalogItem | None:
    """Match a vision dish name to a food row (exact first, then fuzzy)."""
    query = _normalize_dish_name(dish_name)
    if not query or not foods:
        return None

    # 1) Exact match on full name or base name before parentheses.
    for food in foods:
        full_norm = _normalize_dish_name(food.name)
        base_norm = _base_food_name(food.name)
        if query == full_norm or query == base_norm:
            return food

    # 2) Fuzzy match using SequenceMatcher + token containment score.
    query_tokens = set(query.split())
    best_food: FoodCatalogItem | None = None
    best_score = 0.0

    for food in foods:
        full_norm = _normalize_dish_name(food.name)
        base_norm = _base_food_name(food.name)
        ratio = max(
            SequenceMatcher(None, query, full_norm).ratio(),
            SequenceMatcher(None, query, base_norm).ratio(),
        )
        food_tokens = set(full_norm.split())
        if query_tokens and query_tokens.issubset(food_tokens):
            ratio = max(ratio, 0.85)

        if ratio > best_score:
            best_score = ratio
            best_food = food

    if best_score >= threshold:
        return best_food
    return None


def _call_vision_with_single_retry(
    vision_client: VisionClient,
    image_bytes: bytes,
    description: str,
) -> list[VisionDishEstimate]:
    last_error: Exception | None = None
    for _attempt in range(2):
        try:
            return vision_client.analyze(image_bytes, description)
        except VisionInvalidOutputError as exc:
            last_error = exc
        except VisionUpstreamError as exc:
            raise AppError(
                status_code=status.HTTP_502_BAD_GATEWAY,
                code="vision_upstream_error",
                message="Could not reach the meal photo analyzer right now. Please try again shortly.",
            ) from exc

    raise AppError(
        status_code=status.HTTP_502_BAD_GATEWAY,
        code="vision_invalid_output",
        message="Could not understand the foods in that photo. Please try a clearer photo or pick foods manually.",
    ) from last_error


def analyze_meal_photo(
    user_id: uuid.UUID,
    bearer_token: str,
    raw_image_bytes: bytes,
    content_type: str | None,
    description: str,
    vision_client: VisionClient,
    storage_client: StorageClient,
    meal_repo: MealRepository,
    rate_limiter: DailyRateLimiter,
    signed_url_ttl_seconds: int = 60,
    store_photo: bool = False,
) -> MealAnalyzeResponse:
    """Validate/strip image, rate-limit, run vision estimate, match foods, and upload photo."""
    clean_description = description.strip()
    if len(clean_description) > 300:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="validation_error",
            message="Description must be 300 characters or fewer.",
        )

    clean_bytes = sanitize_and_resize_image(raw_image_bytes, content_type=content_type)
    rate_limiter.check_and_consume(user_id)

    estimates = _call_vision_with_single_retry(vision_client, clean_bytes, clean_description)

    stored_path: str | None = None
    if store_photo:
        object_path = f"{user_id}/{uuid.uuid4()}.jpg"
        try:
            stored_path = storage_client.upload(
                object_path=object_path,
                data=clean_bytes,
                content_type="image/jpeg",
                bearer_token=bearer_token,
            )
        except StorageUploadError as exc:
            raise AppError(
                status_code=status.HTTP_502_BAD_GATEWAY,
                code="storage_upload_failed",
                message="Could not save the meal photo to storage. Please try again.",
            ) from exc

    catalog = meal_repo.list_foods()
    items: list[AnalyzedMealItem] = []
    total_kcal = 0
    total_protein = 0.0
    total_carbs = 0.0
    total_fat = 0.0

    for est in estimates:
        matched_food = match_dish_to_food(est.name, catalog)
        if matched_food is None:
            items.append(
                AnalyzedMealItem(
                    dish_name=est.name,
                    matched=False,
                    servings=est.estimated_servings,
                )
            )
            continue

        kcal = round(matched_food.kcal * est.estimated_servings)
        protein = round(matched_food.protein_g * est.estimated_servings, 1)
        carbs = round(matched_food.carbs_g * est.estimated_servings, 1)
        fat = round(matched_food.fat_g * est.estimated_servings, 1)

        total_kcal += kcal
        total_protein += protein
        total_carbs += carbs
        total_fat += fat

        items.append(
            AnalyzedMealItem(
                dish_name=est.name,
                matched=True,
                food_id=matched_food.id,
                matched_food_name=matched_food.name,
                serving=matched_food.serving,
                servings=est.estimated_servings,
                kcal=kcal,
                protein_g=protein,
                carbs_g=carbs,
                fat_g=fat,
            )
        )

    signed_url: str | None = None
    if stored_path:
        try:
            signed_url = storage_client.create_signed_url(
                object_path=stored_path,
                bearer_token=bearer_token,
                user_id=user_id,
                expires_in=signed_url_ttl_seconds,
            )
        except (StorageAccessDeniedError, StorageObjectNotFoundError, StorageUploadError):
            signed_url = None

    return MealAnalyzeResponse(
        estimate=True,
        photo_path=stored_path,
        photo_url=signed_url,
        description=clean_description,
        items=items,
        total_kcal=total_kcal,
        total_protein_g=round(total_protein, 1),
        total_carbs_g=round(total_carbs, 1),
        total_fat_g=round(total_fat, 1),
    )
