"""Authenticated /api/v1/account routes for self-service data erasure."""

from typing import Annotated, cast
import uuid

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.auth import get_current_user_id
from app.clients.storage import StorageClient
from app.errors import ErrorResponse
from app.repositories.account import AccountRepository, SqlAlchemyAccountRepository
from app.routes.meals import _extract_bearer_token, enforce_auth_rate_limit, get_storage_client
from app.routes.profile import get_db_session
from app.services.account_service import delete_account_data
from app.services.rate_limit import SlidingWindowRateLimiter

router = APIRouter(prefix="/api/v1", tags=["account"])


def get_account_repo(
    session: Annotated[Session, Depends(get_db_session)],
) -> AccountRepository:
    """Construct the account deletion repository bound to the user's RLS session."""
    return SqlAlchemyAccountRepository(session)


@router.delete(
    "/account",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete all user data and stored photos",
    dependencies=[Depends(enforce_auth_rate_limit)],
    responses={
        401: {"model": ErrorResponse, "description": "Missing or invalid bearer token."},
        429: {"model": ErrorResponse, "description": "Rate limit exceeded."},
        502: {"model": ErrorResponse, "description": "Storage deletion failed."},
    },
)
def delete_account(
    request: Request,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[AccountRepository, Depends(get_account_repo)],
    storage_client: Annotated[StorageClient, Depends(get_storage_client)],
) -> Response:
    """Delete profile, plans, logs, meals, weights, targets, and all private photos."""
    delete_account_data(
        repo=repo,
        storage_client=storage_client,
        user_id=user_id,
        bearer_token=_extract_bearer_token(request),
    )
    limiter = cast(SlidingWindowRateLimiter, request.app.state.auth_rate_limiter)
    limiter.clear_key(str(user_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/account/export", dependencies=[Depends(enforce_auth_rate_limit)])
def export_account(
    response: Response,
    user_id: Annotated[uuid.UUID, Depends(get_current_user_id)],
    repo: Annotated[AccountRepository, Depends(get_account_repo)],
) -> dict[str, list[dict[str, object]]]:
    """Export the authenticated user's fitness records."""
    response.headers["Cache-Control"] = "private, no-store"
    return repo.export_records(user_id)
