"""Service functions for targets, meal recommendations, alternatives, and meal logs."""

from datetime import date, datetime, timezone
import uuid

from fastapi import status

from app.clients.storage import (
    StorageAccessDeniedError,
    StorageClient,
    StorageObjectNotFoundError,
    StorageUploadError,
    validate_user_object_path,
)
from app.db.models import DietType
from app.engine.nutrition import (
    FoodRecord,
    Targets as EngineTargets,
    alternatives as engine_alternatives,
    recommend_meals as engine_recommend_meals,
)
from app.errors import AppError
from app.repositories.meal import MealRepository
from app.schemas.meal import (
    FoodAlternativeResponse,
    MealLogCreateRequest,
    MealLogResponse,
    MealLogSavedItem,
    MealSlot,
    RecommendedFoodItem,
    RecommendedMealSlotResponse,
    SignedPhotoUrlResponse,
)
from app.schemas.profile import TargetsResponse


def get_targets(repo: MealRepository, user_id: uuid.UUID) -> TargetsResponse:
    """Return the user's computed daily targets or raise 404."""
    targets = repo.get_user_targets(user_id)
    if targets is None:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="targets_not_found",
            message="Nutrition targets not found. Complete profile setup first.",
        )
    return targets


def _to_engine_food_records(repo: MealRepository) -> tuple[list[FoodRecord], dict[str, uuid.UUID]]:
    catalog = repo.list_foods()
    id_by_name: dict[str, uuid.UUID] = {}
    records: list[FoodRecord] = []
    for item in catalog:
        id_by_name[item.name.casefold()] = item.id
        records.append(
            FoodRecord(
                name=item.name,
                serving=item.serving,
                kcal=item.kcal,
                protein_g=item.protein_g,
                carbs_g=item.carbs_g,
                fat_g=item.fat_g,
                diet_tags=item.diet_tags,
            )
        )
    return records, id_by_name


def get_meal_recommendations(
    repo: MealRepository,
    user_id: uuid.UUID,
    diet: DietType | None = None,
) -> list[RecommendedMealSlotResponse]:
    """Recommend 4 daily meals using the deterministic nutrition engine."""
    targets = get_targets(repo, user_id)
    active_diet = diet or repo.get_user_diet(user_id) or DietType.ANY
    records, id_by_name = _to_engine_food_records(repo)
    if not records:
        return []

    day_plan = engine_recommend_meals(
        targets=EngineTargets(
            kcal=targets.kcal,
            protein_g=targets.protein_g,
            carbs_g=targets.carbs_g,
            fat_g=targets.fat_g,
        ),
        eaten_so_far=None,
        diet=active_diet.value,
        foods=records,
    )

    responses: list[RecommendedMealSlotResponse] = []
    for meal in day_plan.meals:
        items = [
            RecommendedFoodItem(
                food_id=id_by_name[item.food.name.casefold()],
                name=item.food.name,
                serving=item.food.serving,
                servings=item.servings,
                kcal=round(item.kcal),
                protein_g=round(item.protein_g, 1),
                carbs_g=round(item.carbs_g, 1),
                fat_g=round(item.fat_g, 1),
            )
            for item in meal.items
        ]
        meal_name = " + ".join(item.name for item in items) if items else meal.slot.title()
        responses.append(
            RecommendedMealSlotResponse(
                slot=MealSlot(meal.slot),
                meal_name=meal_name,
                kcal=meal.kcal,
                protein_g=meal.protein_g,
                carbs_g=meal.carbs_g,
                fat_g=meal.fat_g,
                items=items,
            )
        )
    return responses


def get_meal_alternatives(
    repo: MealRepository,
    user_id: uuid.UUID,
    slot: MealSlot,
    diet: DietType | None = None,
    exclude_names: list[str] | None = None,
) -> list[FoodAlternativeResponse]:
    """Return diet-compatible food swap options for a meal slot."""
    active_diet = diet or repo.get_user_diet(user_id) or DietType.ANY
    records, id_by_name = _to_engine_food_records(repo)
    if not records:
        return []

    candidates = engine_alternatives(
        slot=slot.value,
        diet=active_diet.value,
        foods=records,
        exclude_names=exclude_names or [],
        limit=6,
    )
    return [
        FoodAlternativeResponse(
            food_id=id_by_name[food.name.casefold()],
            name=food.name,
            serving=food.serving,
            kcal=food.kcal,
            protein_g=food.protein_g,
            carbs_g=food.carbs_g,
            fat_g=food.fat_g,
            diet_tags=list(food.diet_tags),
        )
        for food in candidates
    ]


def _with_signed_photo_url(
    meal: MealLogResponse,
    user_id: uuid.UUID,
    storage_client: StorageClient | None,
    bearer_token: str,
    expires_in: int,
) -> MealLogResponse:
    if not meal.photo_path or storage_client is None:
        return meal
    try:
        signed = storage_client.create_signed_url(
            object_path=meal.photo_path,
            bearer_token=bearer_token,
            user_id=user_id,
            expires_in=expires_in,
        )
    except (StorageAccessDeniedError, StorageObjectNotFoundError, StorageUploadError):
        return meal
    return meal.model_copy(update={"photo_url": signed})


def get_signed_meal_photo_url(
    storage_client: StorageClient,
    user_id: uuid.UUID,
    photo_path: str,
    bearer_token: str,
    expires_in: int = 60,
) -> SignedPhotoUrlResponse:
    """Validate ownership and return a short-lived signed URL for a private meal photo."""
    try:
        clean_path = validate_user_object_path(user_id, photo_path)
        signed = storage_client.create_signed_url(
            object_path=clean_path,
            bearer_token=bearer_token,
            user_id=user_id,
            expires_in=expires_in,
        )
    except StorageAccessDeniedError as exc:
        raise AppError(
            status_code=status.HTTP_403_FORBIDDEN,
            code="forbidden",
            message="You do not have access to that photo.",
        ) from exc
    except StorageObjectNotFoundError as exc:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="photo_not_found",
            message="Meal photo not found.",
        ) from exc
    except StorageUploadError as exc:
        raise AppError(
            status_code=status.HTTP_502_BAD_GATEWAY,
            code="storage_signed_url_failed",
            message="Could not generate a signed photo URL right now.",
        ) from exc

    return SignedPhotoUrlResponse(
        photo_path=clean_path,
        signed_url=signed,
        expires_in_s=expires_in,
    )


def list_user_meals(
    repo: MealRepository,
    user_id: uuid.UUID,
    target_date: date | None = None,
    storage_client: StorageClient | None = None,
    bearer_token: str = "",
    signed_url_ttl_seconds: int = 60,
) -> list[MealLogResponse]:
    """Return logged meals for user_id on target_date (defaults to today UTC)."""
    resolved_date = target_date or datetime.now(timezone.utc).date()
    meals = repo.list_meals(user_id, resolved_date)
    return [
        _with_signed_photo_url(m, user_id, storage_client, bearer_token, signed_url_ttl_seconds)
        for m in meals
    ]


def search_food_catalog(
    repo: MealRepository,
    query: str,
    limit: int = 20,
) -> list[FoodAlternativeResponse]:
    """Search foods from the foods table by substring."""
    matches = repo.search_foods(query=query, limit=limit)
    return [
        FoodAlternativeResponse(
            food_id=food.id,
            name=food.name,
            serving=food.serving,
            kcal=food.kcal,
            protein_g=food.protein_g,
            carbs_g=food.carbs_g,
            fat_g=food.fat_g,
            diet_tags=list(food.diet_tags),
        )
        for food in matches
    ]


def create_user_meal(
    repo: MealRepository,
    user_id: uuid.UUID,
    payload: MealLogCreateRequest,
    storage_client: StorageClient | None = None,
    bearer_token: str = "",
    signed_url_ttl_seconds: int = 60,
    replace_id: uuid.UUID | None = None,
) -> MealLogResponse:
    """Scale catalog values and reviewed estimates and persist a meal log."""
    validated_photo_path: str | None = None
    if payload.photo_path:
        try:
            validated_photo_path = validate_user_object_path(user_id, payload.photo_path)
        except StorageAccessDeniedError as exc:
            raise AppError(
                status_code=status.HTTP_403_FORBIDDEN,
                code="forbidden",
                message="You cannot attach another user's photo path.",
            ) from exc

    if any(item.estimate is not None for item in payload.items) and (
        not payload.confirmed or "confirmed" not in payload.model_fields_set
    ):
        raise AppError(422, "confirmation_required", "Review and confirm your food estimates.")
    food_ids = [item.food_id for item in payload.items if item.food_id is not None]
    foods_map = repo.get_foods_by_ids(food_ids) if food_ids else {}

    missing = [str(fid) for fid in food_ids if fid not in foods_map]
    if missing:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="food_not_found",
            message=f"Unknown food id(s): {', '.join(missing)}",
        )

    saved_items: list[MealLogSavedItem] = []
    total_kcal = 0
    total_protein = 0.0
    total_carbs = 0.0
    total_fat = 0.0

    for item in payload.items:
        food = foods_map[item.food_id] if item.food_id is not None else item.estimate
        assert food is not None  # MealItemInput requires exactly one source.
        kcal = round(food.kcal * item.servings)
        protein = round(food.protein_g * item.servings, 1)
        carbs = round(food.carbs_g * item.servings, 1)
        fat = round(food.fat_g * item.servings, 1)

        total_kcal += kcal
        total_protein += protein
        total_carbs += carbs
        total_fat += fat

        saved_items.append(
            MealLogSavedItem(
                food_id=str(item.food_id) if item.food_id is not None else None,
                estimate=item.estimate,
                name=food.name,
                serving=food.serving,
                servings=item.servings,
                kcal=kcal,
                protein_g=protein,
                carbs_g=carbs,
                fat_g=fat,
            )
        )

    saved = repo.create_meal(
        user_id=user_id,
        target_date=payload.date,
        slot=payload.slot,
        photo_path=validated_photo_path,
        description=payload.description.strip(),
        items=saved_items,
        kcal=total_kcal,
        protein_g=round(total_protein, 1),
        carbs_g=round(total_carbs, 1),
        fat_g=round(total_fat, 1),
        confirmed=payload.confirmed,
        **({"replace_id": replace_id} if replace_id else {}),
    )
    if saved is None:
        raise AppError(status_code=404, code="meal_not_found", message="Meal not found.")
    return _with_signed_photo_url(
        saved,
        user_id,
        storage_client,
        bearer_token,
        signed_url_ttl_seconds,
    )


def delete_user_meal(
    repo: MealRepository,
    user_id: uuid.UUID,
    meal_id: uuid.UUID,
) -> None:
    """Delete a user-owned meal log or raise 404."""
    deleted = repo.delete_meal(user_id, meal_id)
    if not deleted:
        raise AppError(
            status_code=status.HTTP_404_NOT_FOUND,
            code="meal_not_found",
            message="Meal log not found.",
        )


def erase_photo(
    repo: MealRepository,
    client: StorageClient,
    user_id: uuid.UUID,
    path: str,
    token: str,
) -> None:
    """Validate ownership before erasing a single image and removing its references."""
    try:
        target = validate_user_object_path(user_id, path)
        client.delete_photo(user_id, target, token)
    except StorageAccessDeniedError as exc:
        raise AppError(status_code=403, code="forbidden", message="Invalid photo path.") from exc
    except StorageUploadError as exc:
        raise AppError(status_code=502, code="photo_delete_failed", message="Could not erase photo.") from exc
    repo.clear_photo(user_id, target)
