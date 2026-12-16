"""Supabase JWT authentication dependency supporting HS256 secrets and ES256/RS256 JWKS."""

import threading
import time
from typing import Annotated, Any
import uuid

from fastapi import Depends, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import httpx
from jose import JWTError, jwk, jwt

from app.config import Settings, get_settings
from app.errors import AppError

_bearer_scheme = HTTPBearer(auto_error=False)
_JWKS_TTL_SECONDS = 600.0
_ASYMMETRIC_ALGS: dict[str, str] = {
    "ES256": "EC",
    "RS256": "RSA",
}

_jwks_lock = threading.Lock()
_jwks_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}


def clear_jwks_cache() -> None:
    """Clear cached Supabase JWKS entries (primarily for tests)."""
    with _jwks_lock:
        _jwks_cache.clear()


def fetch_supabase_jwks(supabase_url: str, force_refresh: bool = False) -> list[dict[str, Any]]:
    """Fetch and cache public JWKs from Supabase Auth's .well-known endpoint."""
    base = supabase_url.strip().rstrip("/")
    now = time.monotonic()

    with _jwks_lock:
        cached = _jwks_cache.get(base)
        if cached is not None and not force_refresh and (now - cached[0]) < _JWKS_TTL_SECONDS:
            return cached[1]

    url = f"{base}/auth/v1/.well-known/jwks.json"
    try:
        with httpx.Client(timeout=5.0) as client:
            resp = client.get(url)
            resp.raise_for_status()
            payload = resp.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            message="Could not fetch Supabase signing keys.",
        ) from exc

    raw_keys = payload.get("keys")
    if not isinstance(raw_keys, list):
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            message="Invalid Supabase JWKS response.",
        )

    keys: list[dict[str, Any]] = [k for k in raw_keys if isinstance(k, dict)]
    with _jwks_lock:
        _jwks_cache[base] = (time.monotonic(), keys)
    return keys


def _resolve_jwk_for_header(
    supabase_url: str,
    alg: str,
    kid: object,
) -> dict[str, Any]:
    expected_kty = _ASYMMETRIC_ALGS[alg]

    def _match(keys: list[dict[str, Any]]) -> dict[str, Any] | None:
        for entry in keys:
            if entry.get("kty") != expected_kty:
                continue
            entry_alg = entry.get("alg")
            if isinstance(entry_alg, str) and entry_alg != alg:
                continue
            if isinstance(kid, str) and kid:
                if entry.get("kid") == kid:
                    return entry
            else:
                return entry
        return None

    keys = fetch_supabase_jwks(supabase_url, force_refresh=False)
    matched = _match(keys)
    if matched is None:
        keys = fetch_supabase_jwks(supabase_url, force_refresh=True)
        matched = _match(keys)

    if matched is None:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            message="No matching signing key found for authorization token.",
        )
    return matched


def verify_supabase_token(token: str, settings: Settings) -> uuid.UUID:
    """Decode and validate a Supabase JWT (ES256/RS256 via JWKS or HS256 via secret)."""
    try:
        header = jwt.get_unverified_header(token)
    except JWTError as exc:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            message="Invalid or malformed authorization token header.",
        ) from exc

    alg = str(header.get("alg") or "").strip()
    key_obj: object

    if alg in _ASYMMETRIC_ALGS and settings.supabase_url.strip():
        jwk_dict = _resolve_jwk_for_header(settings.supabase_url, alg, header.get("kid"))
        try:
            key_obj = jwk.construct(jwk_dict, algorithm=alg)
        except Exception as exc:
            raise AppError(
                status_code=status.HTTP_401_UNAUTHORIZED,
                code="unauthorized",
                message="Invalid signing key for authorization token.",
            ) from exc
    elif alg == "HS256" and settings.supabase_jwt_secret.strip():
        key_obj = settings.supabase_jwt_secret.strip()
    else:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="unauthorized",
            message="Authentication is not configured for this token algorithm.",
        )

    try:
        decode_kwargs: dict[str, object] = {
            "algorithms": [alg],
            "options": {"verify_aud": bool(settings.supabase_jwt_audience)},
        }
        if settings.supabase_jwt_audience:
            decode_kwargs["audience"] = settings.supabase_jwt_audience

        payload = jwt.decode(
            token,
            key_obj,  # type: ignore[arg-type]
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
