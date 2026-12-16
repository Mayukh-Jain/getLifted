"""Supabase JWT authentication dependency."""

from typing import Annotated
import uuid

from fastapi import Depends, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt

from app.config import Settings, get_settings
from app.errors import AppError

_bearer_scheme = HTTPBearer(auto_error=False)


def verify_supabase_token(token: str, settings: Settings) -> uuid.UUID:
    """Decode and validate a Supabase JWT, returning the authenticated user's UUID."""
    secret = settings.supabase_jwt_secret.strip()
    if not secret:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            message="Authentication is not configured.",
        )

    try:
        decode_kwargs: dict[str, object] = {
            "algorithms": ["HS256"],
            "options": {"verify_aud": bool(settings.supabase_jwt_audience)},
        }
        if settings.supabase_jwt_audience:
            decode_kwargs["audience"] = settings.supabase_jwt_audience

        payload = jwt.decode(
            token,
            secret,
            **decode_kwargs,  # type: ignore[arg-type]
        )
    except JWTError as exc:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            message="Invalid or expired authorization token.",
        ) from exc

    sub = payload.get("sub")
    if not isinstance(sub, str) or not sub:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            message="Token is missing a valid subject.",
        )

    try:
        return uuid.UUID(sub)
    except ValueError as exc:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            message="Token subject must be a valid UUID.",
        ) from exc


def get_current_user_id(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_scheme)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> uuid.UUID:
    """FastAPI dependency returning the authenticated user's UUID or raising 401."""
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            message="Missing or invalid Authorization header.",
        )

    return verify_supabase_token(credentials.credentials, settings)
