"""Authenticated /api/v1/profile routes."""

from collections.abc import Iterator
from typing import Annotated, cast
import uuid

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app.auth import get_current_user_id
from app.db.session import get_rls_session
from app.errors import ErrorResponse
from app.repositories.profile import ProfileRepository, SqlAlchemyProfileRepository
from app.schemas.profile import (
    ProfileBundleResponse,
    ProfileCreateRequest,
    ProfileUpdateRequest,
)
from app.services.profile_service import (
    create_profile_bundle,
    get_profile_bundle,
    update_profile_bundle,
)
from app.services.rate_limit import SlidingWindowRateLimiter

router = APIRouter(prefix="/api/v1", tags=["profile"])

_COMMON_ERROR_RESPONSES: dict[int | str, dict[str, object]] = {
    401: {"model": ErrorResponse, "description": "Missing or invalid bearer token."},
    422: {"model": ErrorResponse, "description": "Validation error."},
    429: {"model": ErrorResponse, "description": "Rate limit exceeded."},
}


def enforce_profile_rate_limit(
    request: Request,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
) -> None:
    """Apply per-user rate limit on profile/auth-adjacent endpoints."""
    limiter = cast(SlidingWindowRateLimiter, request.app.state.auth_rate_limiter)
    limiter.check_and_consume(str(user_id))


def get_db_session(
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
) -> Iterator[Session]:
    """Yield an RLS-scoped database session for the authenticated user."""
    yield from get_rls_session(user_id)


def get_profile_repo(
    session: Annotated[Session, Depends(get_db_session)],
) -> ProfileRepository:
    """Construct the profile repository bound to the current RLS session."""
    return SqlAlchemyProfileRepository(session)


@router.post(
    "/profile",
    response_model=ProfileBundleResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create profile, targets, and initial weekly plan",
    dependencies=[Depends(enforce_profile_rate_limit)],
    responses={
        **_COMMON_ERROR_RESPONSES,
        409: {"model": ErrorResponse, "description": "Profile already exists."},
    },
)
def create_profile(
    payload: ProfileCreateRequest,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[ProfileRepository, Depends(get_profile_repo)],
) -> ProfileBundleResponse:
    """Save a user's profile, compute daily nutrition targets, and generate their first plan."""
    return create_profile_bundle(repo, user_id, payload)


@router.get(
    "/profile",
    response_model=ProfileBundleResponse,
    status_code=status.HTTP_200_OK,
    summary="Fetch current profile, targets, and active plan",
    dependencies=[Depends(enforce_profile_rate_limit)],
    responses={
        **_COMMON_ERROR_RESPONSES,
        404: {"model": ErrorResponse, "description": "Profile not found."},
    },
)
def read_profile(
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[ProfileRepository, Depends(get_profile_repo)],
) -> ProfileBundleResponse:
    """Return the authenticated user's profile, targets, and active weekly plan."""
    return get_profile_bundle(repo, user_id)


@router.patch(
    "/profile",
    response_model=ProfileBundleResponse,
    status_code=status.HTTP_200_OK,
    summary="Update profile and recompute targets and current week's plan",
    dependencies=[Depends(enforce_profile_rate_limit)],
    responses={
        **_COMMON_ERROR_RESPONSES,
        404: {"model": ErrorResponse, "description": "Profile not found."},
    },
)
def patch_profile(
    payload: ProfileUpdateRequest,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[ProfileRepository, Depends(get_profile_repo)],
) -> ProfileBundleResponse:
    """Update profile attributes, recompute nutrition targets, and regenerate the weekly plan."""
    return update_profile_bundle(repo, user_id, payload)
