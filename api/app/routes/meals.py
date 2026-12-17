"""Authenticated /api/v1 routes for targets, meal recommendations, alternatives, analysis, and logs."""

from datetime import date
from typing import Annotated, cast
import uuid

from fastapi import APIRouter, Depends, File, Form, Query, Request, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.auth import get_current_user_id
from app.clients.storage import FakeStorageClient, StorageClient, SupabaseStorageClient
from app.clients.vision import FakeVisionClient, GeminiVisionClient, VisionClient
from app.config import Settings, get_settings
from app.db.models import DietType
from app.errors import ErrorResponse
from app.repositories.meal import MealRepository, SqlAlchemyMealRepository
from app.routes.profile import get_db_session
from app.schemas.meal import (
    FoodAlternativeResponse,
    FoodEstimate,
    FoodQuery,
    MealAnalyzeResponse,
    MealLogCreateRequest,
    MealLogResponse,
    MealSlot,
    RecommendedMealSlotResponse,
    SignedPhotoUrlResponse,
)
from app.schemas.profile import TargetsResponse
from app.services.image_processing import MAX_IMAGE_BYTES
from app.services.food_match import suggest_foods
from app.services.meal_analyze_service import analyze_meal_photo
from app.services.meal_service import (
    create_user_meal,
    delete_user_meal,
    erase_photo,
    get_meal_alternatives,
    get_meal_recommendations,
    get_signed_meal_photo_url,
    get_targets,
    list_user_meals,
    search_food_catalog,
)
from app.services.rate_limit import DailyRateLimiter, SlidingWindowRateLimiter

router = APIRouter(prefix="/api/v1", tags=["meals"])

_AUTH_RESPONSES: dict[int | str, dict[str, object]] = {
    401: {"model": ErrorResponse, "description": "Missing or invalid bearer token."},
    422: {"model": ErrorResponse, "description": "Validation error."},
}


def get_vision_client(
    settings: Annotated[Settings, Depends(get_settings)],
) -> VisionClient:
    """Return configured GeminiVisionClient or FakeVisionClient when no key is set."""
    if settings.gemini_api_key:
        return GeminiVisionClient(
            api_key=settings.gemini_api_key,
            model=settings.gemini_vision_model,
        )
    return FakeVisionClient()


def get_storage_client(
    settings: Annotated[Settings, Depends(get_settings)],
) -> StorageClient:
    """Return SupabaseStorageClient when configured or FakeStorageClient locally."""
    if settings.supabase_url:
        return SupabaseStorageClient(
            supabase_url=settings.supabase_url,
            bucket=settings.supabase_meal_bucket,
            anon_key=settings.supabase_anon_key,
        )
    return FakeStorageClient()


def get_meal_repo(
    session: Annotated[Session, Depends(get_db_session)],
) -> MealRepository:
    """Construct the meal repository bound to the current RLS session."""
    return SqlAlchemyMealRepository(session)


def get_rate_limiter(request: Request) -> DailyRateLimiter:
    """Return the app-scoped daily rate limiter for meal analysis."""
    return cast(DailyRateLimiter, request.app.state.meal_rate_limiter)


def enforce_auth_rate_limit(
    request: Request,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
) -> None:
    """Enforce per-user sliding-window rate limits on sensitive/auth-adjacent endpoints."""
    limiter = cast(SlidingWindowRateLimiter, request.app.state.auth_rate_limiter)
    limiter.check_and_consume(str(user_id))


async def _read_upload_bounded(upload: UploadFile, max_bytes: int) -> bytes:
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(64 * 1024)
        if not chunk:
            break
        chunks.append(chunk)
        total += len(chunk)
        if total > max_bytes:
            break
    return b"".join(chunks)


def _extract_bearer_token(request: Request) -> str:
    auth_header = request.headers.get("authorization", "")
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return ""


@router.get(
    "/targets",
    response_model=TargetsResponse,
    status_code=status.HTTP_200_OK,
    summary="Get daily calorie and macro targets",
    responses={
        401: _AUTH_RESPONSES[401],
        404: {"model": ErrorResponse, "description": "Targets not found."},
    },
)
def read_targets(
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    meal_repo: Annotated[MealRepository, Depends(get_meal_repo)],
) -> TargetsResponse:
    """Return the authenticated user's daily calorie and macro targets."""
    return get_targets(meal_repo, user_id)


@router.get(
    "/recommendations/meals",
    response_model=list[RecommendedMealSlotResponse],
    status_code=status.HTTP_200_OK,
    summary="Get four recommended daily meals",
    responses={
        **_AUTH_RESPONSES,
        404: {"model": ErrorResponse, "description": "Targets not found."},
    },
)
def read_meal_recommendations(
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    meal_repo: Annotated[MealRepository, Depends(get_meal_repo)],
    diet: Annotated[DietType | None, Query()] = None,
) -> list[RecommendedMealSlotResponse]:
    """Return breakfast, lunch, snack, and dinner matched to user targets and diet."""
    return get_meal_recommendations(meal_repo, user_id, diet=diet)


@router.get(
    "/recommendations/meals/alternatives",
    response_model=list[FoodAlternativeResponse],
    status_code=status.HTTP_200_OK,
    summary="Get alternative foods for swapping a meal slot",
    responses=_AUTH_RESPONSES,
)
def read_meal_alternatives(
    slot: Annotated[MealSlot, Query()],
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    meal_repo: Annotated[MealRepository, Depends(get_meal_repo)],
    diet: Annotated[DietType | None, Query()] = None,
    exclude: Annotated[list[str], Query()] = [],
) -> list[FoodAlternativeResponse]:
    """Return diet-compatible food swap options for the given meal slot."""
    return get_meal_alternatives(
        meal_repo,
        user_id,
        slot=slot,
        diet=diet,
        exclude_names=exclude,
    )


@router.post("/foods/estimate", responses=_AUTH_RESPONSES)
def estimate_foods(
    payload: FoodQuery,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    settings: Annotated[Settings, Depends(get_settings)],
    limiter: Annotated[DailyRateLimiter, Depends(get_rate_limiter)],
) -> list[FoodEstimate]:
    """Estimate a food and serving directly from text before user review."""
    return suggest_foods(payload.query, settings, limiter, user_id)


@router.get(
    "/foods",
    response_model=list[FoodAlternativeResponse],
    status_code=status.HTTP_200_OK,
    summary="Search foods catalog",
    responses=_AUTH_RESPONSES,
)
def search_foods_route(
    _user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    meal_repo: Annotated[MealRepository, Depends(get_meal_repo)],
    q: Annotated[str, Query(max_length=100)] = "",
) -> list[FoodAlternativeResponse]:
    return search_food_catalog(meal_repo, query=q)


@router.get(
    "/meals/photo-url",
    response_model=SignedPhotoUrlResponse,
    status_code=status.HTTP_200_OK,
    summary="Get a short-lived signed URL for a user-owned meal photo",
    dependencies=[Depends(enforce_auth_rate_limit)],
    responses={
        401: _AUTH_RESPONSES[401],
        403: {"model": ErrorResponse, "description": "Forbidden photo path."},
        404: {"model": ErrorResponse, "description": "Meal photo not found."},
        429: {"model": ErrorResponse, "description": "Rate limit exceeded."},
    },
)
def read_meal_photo_url(
    request: Request,
    path: Annotated[str, Query(min_length=1, max_length=256)],
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    storage_client: Annotated[StorageClient, Depends(get_storage_client)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> SignedPhotoUrlResponse:
    """Issue a short-lived signed URL for a user-owned photo in private storage."""
    return get_signed_meal_photo_url(
        storage_client=storage_client,
        user_id=user_id,
        photo_path=path,
        bearer_token=_extract_bearer_token(request),
        expires_in=settings.signed_url_ttl_seconds,
    )


@router.get(
    "/meals",
    response_model=list[MealLogResponse],
    status_code=status.HTTP_200_OK,
    summary="List logged meals for a date",
    responses=_AUTH_RESPONSES,
)
def read_meals(
    request: Request,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    meal_repo: Annotated[MealRepository, Depends(get_meal_repo)],
    storage_client: Annotated[StorageClient, Depends(get_storage_client)],
    settings: Annotated[Settings, Depends(get_settings)],
    date_param: Annotated[date | None, Query(alias="date")] = None,
) -> list[MealLogResponse]:
    """Return the authenticated user's logged meals for the requested date."""
    return list_user_meals(
        meal_repo,
        user_id,
        target_date=date_param,
        storage_client=storage_client,
        bearer_token=_extract_bearer_token(request),
        signed_url_ttl_seconds=settings.signed_url_ttl_seconds,
    )


@router.post(
    "/meals",
    response_model=MealLogResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Save a confirmed meal log",
    responses={
        **_AUTH_RESPONSES,
        403: {"model": ErrorResponse, "description": "Forbidden photo path."},
        404: {"model": ErrorResponse, "description": "Referenced food not found."},
    },
)
def create_meal(
    request: Request,
    payload: MealLogCreateRequest,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    meal_repo: Annotated[MealRepository, Depends(get_meal_repo)],
    storage_client: Annotated[StorageClient, Depends(get_storage_client)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> MealLogResponse:
    """Save confirmed catalog items and reviewed nutrition estimates."""
    return create_user_meal(
        meal_repo,
        user_id,
        payload,
        storage_client=storage_client,
        bearer_token=_extract_bearer_token(request),
        signed_url_ttl_seconds=settings.signed_url_ttl_seconds,
    )


@router.put("/meals/{meal_id}", response_model=MealLogResponse, summary="Update a confirmed meal")
def update_meal(
    meal_id: uuid.UUID,
    request: Request,
    payload: MealLogCreateRequest,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    meal_repo: Annotated[MealRepository, Depends(get_meal_repo)],
    storage_client: Annotated[StorageClient, Depends(get_storage_client)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> MealLogResponse:
    """Save confirmed catalog items and reviewed nutrition estimates."""
    return create_user_meal(
        meal_repo,
        user_id,
        payload,
        replace_id=meal_id,
        storage_client=storage_client,
        bearer_token=_extract_bearer_token(request),
        signed_url_ttl_seconds=settings.signed_url_ttl_seconds,
    )


@router.delete("/meals/photo", status_code=204, dependencies=[Depends(enforce_auth_rate_limit)])
def delete_photo(
    request: Request,
    path: Annotated[str, Query(min_length=1, max_length=256)],
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    meal_repo: Annotated[MealRepository, Depends(get_meal_repo)],
    storage_client: Annotated[StorageClient, Depends(get_storage_client)],
) -> Response:
    """Erase one private photo without removing nutrition logs."""
    erase_photo(meal_repo, storage_client, user_id, path, _extract_bearer_token(request))
    return Response(status_code=204)


@router.delete(
    "/meals/{meal_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a logged meal",
    responses={
        401: _AUTH_RESPONSES[401],
        404: {"model": ErrorResponse, "description": "Meal log not found."},
    },
)
def delete_meal(
    meal_id: uuid.UUID,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    meal_repo: Annotated[MealRepository, Depends(get_meal_repo)],
) -> Response:
    """Delete a user-owned meal log (undo)."""
    delete_user_meal(meal_repo, user_id, meal_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/meals/analyze",
    response_model=MealAnalyzeResponse,
    status_code=status.HTTP_200_OK,
    summary="Analyze a meal photo and description into food estimates",
    responses={
        401: {"model": ErrorResponse, "description": "Missing or invalid bearer token."},
        413: {"model": ErrorResponse, "description": "Image exceeds 6 MB."},
        422: {"model": ErrorResponse, "description": "Invalid image type or description."},
        429: {"model": ErrorResponse, "description": "Daily analysis limit exceeded."},
        502: {"model": ErrorResponse, "description": "Vision model failed or returned invalid JSON."},
    },
)
async def analyze_meal(
    request: Request,
    image: Annotated[UploadFile, File(description="Meal photo (JPEG, PNG, or WebP, max 6 MB).")],
    description: Annotated[str, Form(max_length=300)] = "",
    store_photo: Annotated[bool, Form()] = False,
    user_id: uuid.UUID = Depends(get_current_user_id),
    vision_client: VisionClient = Depends(get_vision_client),
    storage_client: StorageClient = Depends(get_storage_client),
    meal_repo: MealRepository = Depends(get_meal_repo),
    rate_limiter: DailyRateLimiter = Depends(get_rate_limiter),
    settings: Settings = Depends(get_settings),
) -> MealAnalyzeResponse:
    """Estimate meal items from a photo without saving a meal log."""
    raw_bytes = await _read_upload_bounded(image, MAX_IMAGE_BYTES)
    return analyze_meal_photo(
        user_id=user_id,
        bearer_token=_extract_bearer_token(request),
        raw_image_bytes=raw_bytes,
        store_photo=store_photo,
        content_type=image.content_type,
        description=description,
        vision_client=vision_client,
        storage_client=storage_client,
        meal_repo=meal_repo,
        rate_limiter=rate_limiter,
        signed_url_ttl_seconds=settings.signed_url_ttl_seconds,
    )
