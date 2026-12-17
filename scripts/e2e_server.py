"""Dedicated E2E API + GoTrue-compatible Auth server backed by a seeded test DB."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import sys
import uuid

from fastapi import Depends, HTTPException, Request, Response, status
from jose import jwt
from pydantic import BaseModel
from sqlalchemy import create_engine, text
import uvicorn

REPO_ROOT = Path(__file__).resolve().parents[1]
API_DIR = REPO_ROOT / "api"
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))
if str(REPO_ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "scripts"))

from app.auth import get_current_user_id  # noqa: E402
from app.clients.storage import FakeStorageClient  # noqa: E402
from app.clients.vision import FakeVisionClient  # noqa: E402
from app.config import Settings, get_settings  # noqa: E402
from app.main import create_app  # noqa: E402
from app.routes.account import get_account_repo  # noqa: E402
from app.routes.meals import get_meal_repo, get_storage_client, get_vision_client  # noqa: E402
from app.routes.plans import get_workout_repo  # noqa: E402
from app.routes.profile import get_profile_repo  # noqa: E402
from e2e_sqlite_store import (  # noqa: E402
    SEED_EXERCISES,
    SqliteAccountRepository,
    SqliteE2EDatabase,
    SqliteMealRepository,
    SqliteProfileRepository,
    SqliteWorkoutRepository,
)

E2E_JWT_SECRET = os.getenv(
    "SUPABASE_JWT_SECRET",
    "e2e-test-supabase-jwt-secret-minimum-32-chars",
)
E2E_PORT = int(os.getenv("E2E_API_PORT", "8100"))
SQLITE_DB_PATH = REPO_ROOT / "scripts" / ".e2e_test.db"


class AuthCredentialsPayload(BaseModel):
    email: str
    password: str


def _make_session_response(user_id: uuid.UUID, email: str) -> dict[str, object]:
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=2)
    token = str(
        jwt.encode(
            {
                "sub": str(user_id),
                "aud": "authenticated",
                "role": "authenticated",
                "email": email,
                "iat": int(now.timestamp()),
                "exp": int(expires_at.timestamp()),
            },
            E2E_JWT_SECRET,
            algorithm="HS256",
        )
    )
    user_obj = {
        "id": str(user_id),
        "aud": "authenticated",
        "role": "authenticated",
        "email": email,
        "email_confirmed_at": now.isoformat(),
        "app_metadata": {"provider": "email", "providers": ["email"]},
        "user_metadata": {},
        "created_at": now.isoformat(),
    }
    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_in": 7200,
        "expires_at": int(expires_at.timestamp()),
        "refresh_token": f"refresh-{user_id}",
        "user": user_obj,
    }


def _seed_postgres_exercises(database_url: str) -> None:
    """Ensure CI PostgreSQL database has exercises seeded before E2E tests run."""
    engine = create_engine(database_url)
    with engine.begin() as conn:
        for name, muscle, equip, move_type, instr, tags in SEED_EXERCISES:
            conn.execute(
                text(
                    """
                    INSERT INTO exercises (name, muscle_group, equipment, movement_type, instructions, injury_tags)
                    VALUES (:name, :muscle, :equip, :move_type, :instr, :tags)
                    ON CONFLICT (name) DO NOTHING
                    """
                ),
                {
                    "name": name,
                    "muscle": muscle,
                    "equip": equip,
                    "move_type": move_type,
                    "instr": instr,
                    "tags": list(tags),
                },
            )
    engine.dispose()


def build_e2e_app():
    """Construct the E2E FastAPI server with seeded DB and local GoTrue mock endpoints."""
    database_url = os.getenv("DATABASE_URL", "")
    use_postgres = os.getenv("E2E_USE_POSTGRES", "0") == "1" and bool(database_url)

    settings = Settings(
        app_name="getLifted E2E API",
        environment="development",
        cors_origins="http://127.0.0.1:4173,http://localhost:4173,http://127.0.0.1:5173,http://localhost:5173",
        database_url=database_url or f"sqlite:///{SQLITE_DB_PATH}",
        supabase_jwt_secret=E2E_JWT_SECRET,
        supabase_jwt_audience="authenticated",
        gemini_api_key="",
    )

    app = create_app(settings)
    for mw in app.user_middleware:
        if mw.cls.__name__ == "CORSMiddleware":
            mw.kwargs["allow_headers"] = [
                "Authorization",
                "Content-Type",
                "apikey",
                "x-client-info",
                "x-supabase-api-version",
            ]
    storage = FakeStorageClient()
    vision = FakeVisionClient()

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_storage_client] = lambda: storage
    app.dependency_overrides[get_vision_client] = lambda: vision

    sqlite_db: SqliteE2EDatabase | None = None
    pg_users: dict[str, tuple[uuid.UUID, str]] = {}

    if use_postgres:
        _seed_postgres_exercises(database_url)
    else:
        sqlite_db = SqliteE2EDatabase(SQLITE_DB_PATH)
        profile_repo = SqliteProfileRepository(sqlite_db)
        workout_repo = SqliteWorkoutRepository(sqlite_db)
        meal_repo = SqliteMealRepository(sqlite_db)
        account_repo = SqliteAccountRepository(sqlite_db)
        app.dependency_overrides[get_profile_repo] = lambda: profile_repo
        app.dependency_overrides[get_workout_repo] = lambda: workout_repo
        app.dependency_overrides[get_meal_repo] = lambda: meal_repo
        app.dependency_overrides[get_account_repo] = lambda: account_repo

    @app.post("/auth/v1/signup")
    def e2e_signup(payload: AuthCredentialsPayload) -> dict[str, object]:
        email = payload.email.strip().lower()
        user_id = uuid.uuid4()
        now_iso = datetime.now(timezone.utc).isoformat()
        if use_postgres:
            engine = create_engine(database_url)
            with engine.begin() as conn:
                conn.execute(
                    text("INSERT INTO auth.users (id, email) VALUES (:id, :email) ON CONFLICT (id) DO NOTHING"),
                    {"id": user_id, "email": email},
                )
            engine.dispose()
            pg_users[email] = (user_id, payload.password)
        else:
            assert sqlite_db is not None
            with sqlite_db.connect() as conn:
                existing = conn.execute(
                    "SELECT id FROM users WHERE email = ?",
                    (email,),
                ).fetchone()
                if existing is not None:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail={"message": "User already registered"},
                    )
                conn.execute(
                    "INSERT INTO users (id, email, password, created_at) VALUES (?, ?, ?, ?)",
                    (str(user_id), email, payload.password, now_iso),
                )
        return _make_session_response(user_id, email)

    @app.post("/auth/v1/token")
    def e2e_token(request: Request, payload: AuthCredentialsPayload) -> dict[str, object]:
        _ = request.query_params.get("grant_type")
        email = payload.email.strip().lower()
        if use_postgres:
            found = pg_users.get(email)
            if not found or found[1] != payload.password:
                raise HTTPException(status_code=400, detail={"message": "Invalid login credentials"})
            return _make_session_response(found[0], email)

        assert sqlite_db is not None
        with sqlite_db.connect() as conn:
            row = conn.execute(
                "SELECT id, password FROM users WHERE email = ?",
                (email,),
            ).fetchone()
        if row is None or row["password"] != payload.password:
            raise HTTPException(status_code=400, detail={"message": "Invalid login credentials"})
        return _make_session_response(uuid.UUID(row["id"]), email)

    @app.get("/auth/v1/user")
    def e2e_get_user(user_id: uuid.UUID = Depends(get_current_user_id)) -> dict[str, object]:
        return {
            "id": str(user_id),
            "aud": "authenticated",
            "role": "authenticated",
        }

    @app.post("/auth/v1/logout")
    def e2e_logout() -> Response:
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    return app


if __name__ == "__main__":
    e2e_app = build_e2e_app()
    uvicorn.run(e2e_app, host="127.0.0.1", port=E2E_PORT, log_level="warning")
