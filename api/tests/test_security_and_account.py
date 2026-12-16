"""Security, cross-user isolation, private storage, and DELETE /account tests."""

from datetime import date, datetime, timedelta, timezone
import io
import uuid

from fastapi.testclient import TestClient
from jose import jwt
from PIL import Image

from app.clients.storage import FakeStorageClient
from app.clients.vision import FakeVisionClient
from app.config import Settings, get_settings
from app.main import create_app
from app.repositories.meal import FoodCatalogItem
from app.routes.account import get_account_repo
from app.routes.meals import get_meal_repo, get_storage_client, get_vision_client
from app.routes.plans import get_workout_repo
from app.routes.profile import get_profile_repo
from tests.test_meal_routes import FakeMealCrudRepository
from tests.test_plan_and_workout_routes import (
    FakeWorkoutRepository,
    _exercises_with_instructions,
)
from tests.test_profile_routes import FakeProfileRepository

TEST_JWT_SECRET = "test-supabase-jwt-secret-with-sufficient-length"


def _make_token(user_id: uuid.UUID) -> str:
    now = datetime.now(timezone.utc)
    return str(
        jwt.encode(
            {
                "sub": str(user_id),
                "aud": "authenticated",
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(hours=1)).timestamp()),
            },
            TEST_JWT_SECRET,
            algorithm="HS256",
        )
    )


def _sample_jpeg_bytes() -> bytes:
    img = Image.new("RGB", (300, 200), color=(180, 100, 50))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue()


class InMemoryMultiStoreAccountRepo:
    """In-memory AccountRepository spanning all user-owned test stores."""

    def __init__(
        self,
        profile_repo: FakeProfileRepository,
        workout_repo: FakeWorkoutRepository,
        meal_repo: FakeMealCrudRepository,
    ) -> None:
        self._profile_repo = profile_repo
        self._workout_repo = workout_repo
        self._meal_repo = meal_repo

    def list_user_photo_paths(self, user_id: uuid.UUID) -> list[str]:
        return [
            meal.photo_path
            for meal in self._meal_repo.meals
            if meal.user_id == user_id and meal.photo_path
        ]

    def delete_user_data(self, user_id: uuid.UUID) -> None:
        self._meal_repo.meals = [
            meal for meal in self._meal_repo.meals if meal.user_id != user_id
        ]
        self._meal_repo.targets_by_user.pop(user_id, None)
        self._meal_repo.diets_by_user.pop(user_id, None)
        self._workout_repo.workout_logs = [
            log for log in self._workout_repo.workout_logs if log.user_id != user_id
        ]
        self._workout_repo.weights = {
            k: v for k, v in self._workout_repo.weights.items() if k[0] != user_id
        }
        self._profile_repo._bundles.pop(user_id, None)  # type: ignore[attr-defined]


def _build_hardened_env(
    auth_rate_limit_per_minute: int = 60,
    json_max_bytes: int = 65_536,
    cors_origins: str = "http://localhost:5173",
) -> tuple[
    TestClient,
    FakeProfileRepository,
    FakeWorkoutRepository,
    FakeMealCrudRepository,
    FakeStorageClient,
]:
    settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_jwt_audience="authenticated",
        cors_origins=cors_origins,
        auth_rate_limit_per_minute=auth_rate_limit_per_minute,
        json_max_bytes=json_max_bytes,
    )
    app = create_app(settings)

    food = FoodCatalogItem(
        id=uuid.UUID("20000000-0000-0000-0000-000000000001"),
        name="Roti (Whole Wheat)",
        serving="1 medium (35 g)",
        kcal=105,
        protein_g=3.4,
        carbs_g=20.5,
        fat_g=1.2,
        diet_tags=("veg", "egg", "any"),
    )
    profile_repo = FakeProfileRepository(_exercises_with_instructions())
    workout_repo = FakeWorkoutRepository(profile_repo)
    meal_repo = FakeMealCrudRepository(foods=[food])
    storage = FakeStorageClient()
    account_repo = InMemoryMultiStoreAccountRepo(profile_repo, workout_repo, meal_repo)

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_profile_repo] = lambda: profile_repo
    app.dependency_overrides[get_workout_repo] = lambda: workout_repo
    app.dependency_overrides[get_meal_repo] = lambda: meal_repo
    app.dependency_overrides[get_storage_client] = lambda: storage
    app.dependency_overrides[get_vision_client] = lambda: FakeVisionClient()
    app.dependency_overrides[get_account_repo] = lambda: account_repo

    return TestClient(app), profile_repo, workout_repo, meal_repo, storage


def _seed_full_user(
    client: TestClient,
    user_id: uuid.UUID,
    storage: FakeStorageClient,
) -> tuple[dict[str, str], str, str, str]:
    headers = {"Authorization": f"Bearer {_make_token(user_id)}"}
    prof_res = client.post(
        "/api/v1/profile",
        json={
            "height_cm": 175,
            "weight_kg": 72,
            "age": 26,
            "sex": "male",
            "goal": "ripped",
            "days_per_week": 3,
            "equipment": ["bodyweight", "dumbbell", "barbell"],
            "injuries": [],
            "diet": "any",
        },
        headers=headers,
    )
    assert prof_res.status_code == 201
    bundle = prof_res.json()
    pe_id = bundle["plan"]["days"][0]["exercises"][0]["id"]

    # Log workout + weight
    assert (
        client.post(
            "/api/v1/workout-logs",
            json={
                "plan_exercise_id": pe_id,
                "date": date.today().isoformat(),
                "set_no": 1,
                "reps": 10,
                "weight_kg": 60.0,
            },
            headers=headers,
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/weights",
            json={"date": date.today().isoformat(), "weight_kg": 72.4},
            headers=headers,
        ).status_code
        == 201
    )

    # Analyze photo -> upload to private bucket -> confirm save meal
    analyze = client.post(
        "/api/v1/meals/analyze",
        files={"image": ("meal.jpg", _sample_jpeg_bytes(), "image/jpeg")},
        data={"description": "roti", "store_photo": "true"},
        headers=headers,
    )
    assert analyze.status_code == 200
    photo_path = analyze.json()["photo_path"]
    assert analyze.json()["photo_url"] is not None

    meal_res = client.post(
        "/api/v1/meals",
        json={
            "date": date.today().isoformat(),
            "slot": "lunch",
            "items": [{"food_id": "20000000-0000-0000-0000-000000000001", "servings": 2}],
            "description": "roti",
            "photo_path": photo_path,
            "confirmed": True,
        },
        headers=headers,
    )
    assert meal_res.status_code == 201
    meal_id = meal_res.json()["id"]

    # Also leave an analyzed-but-unsaved orphan photo in user's folder
    orphan_path = f"{user_id}/orphan-preview.jpg"
    storage.upload(orphan_path, b"orphan-jpg", "image/jpeg", _make_token(user_id))

    return headers, pe_id, meal_id, photo_path


def test_cross_user_access_fails_for_all_routes_and_private_photo_bucket() -> None:
    """User B cannot access any of User A's rows, exercises, or private bucket photos."""
    client, _, _, _, storage = _build_hardened_env()
    user_a = uuid.uuid4()
    user_b = uuid.uuid4()

    headers_a, pe_a, meal_a, photo_a = _seed_full_user(client, user_a, storage)
    headers_b, _, _, _ = _seed_full_user(client, user_b, storage)

    # User A gets a short-lived signed URL for own photo
    signed_ok = client.get(
        "/api/v1/meals/photo-url",
        params={"path": photo_a},
        headers=headers_a,
    )
    assert signed_ok.status_code == 200
    assert signed_ok.json()["expires_in_s"] == 60
    assert photo_a in signed_ok.json()["signed_url"]

    # User B cannot request User A's photo signed URL
    signed_forbidden = client.get(
        "/api/v1/meals/photo-url",
        params={"path": photo_a},
        headers=headers_b,
    )
    assert signed_forbidden.status_code == 403
    assert signed_forbidden.json()["error"]["code"] == "forbidden"

    # Path traversal is rejected with 403
    traversal = client.get(
        "/api/v1/meals/photo-url",
        params={"path": f"{user_b}/../{user_a}/evil.jpg"},
        headers=headers_b,
    )
    assert traversal.status_code == 403

    # User B cannot attach User A's photo_path when saving a meal
    stolen_meal = client.post(
        "/api/v1/meals",
        json={
            "date": date.today().isoformat(),
            "slot": "dinner",
            "items": [{"food_id": "20000000-0000-0000-0000-000000000001", "servings": 1}],
            "photo_path": photo_a,
        },
        headers=headers_b,
    )
    assert stolen_meal.status_code == 403

    # Cross-user route isolation on workout_logs, swap, delete meal
    assert (
        client.post(
            "/api/v1/workout-logs",
            json={"plan_exercise_id": pe_a, "reps": 10, "weight_kg": 50},
            headers=headers_b,
        ).status_code
        == 404
    )
    assert (
        client.post(f"/api/v1/plan-exercises/{pe_a}/swap", headers=headers_b).status_code
        == 404
    )
    assert client.delete(f"/api/v1/meals/{meal_a}", headers=headers_b).status_code == 404

    # User B's list endpoints never expose User A's records
    b_meals = client.get(
        "/api/v1/meals",
        params={"date": date.today().isoformat()},
        headers=headers_b,
    ).json()
    assert all(m["user_id"] == str(user_b) for m in b_meals)
    assert all(m["id"] != meal_a for m in b_meals)


def test_delete_account_removes_all_user_rows_and_photos_without_affecting_other_users() -> None:
    """DELETE /account removes profile, plans, logs, meals, weights, and all stored photos."""
    client, profile_repo, workout_repo, meal_repo, storage = _build_hardened_env()
    user_a = uuid.uuid4()
    user_b = uuid.uuid4()

    headers_a, _, _, _ = _seed_full_user(client, user_a, storage)
    headers_b, _, _, _ = _seed_full_user(client, user_b, storage)

    assert len([k for k in storage.objects if k.startswith(f"{user_a}/")]) == 2

    delete_res = client.delete("/api/v1/account", headers=headers_a)
    assert delete_res.status_code == 204

    # No rows or files left for User A
    assert user_a not in profile_repo._bundles  # type: ignore[attr-defined]
    assert [log for log in workout_repo.workout_logs if log.user_id == user_a] == []
    assert [k for k in workout_repo.weights if k[0] == user_a] == []
    assert [meal for meal in meal_repo.meals if meal.user_id == user_a] == []
    assert [k for k in storage.objects if k.startswith(f"{user_a}/")] == []
    assert client.get("/api/v1/profile", headers=headers_a).status_code == 404

    # User B's rows and photos remain intact
    assert user_b in profile_repo._bundles  # type: ignore[attr-defined]
    assert len([k for k in storage.objects if k.startswith(f"{user_b}/")]) == 2
    assert client.get("/api/v1/profile", headers=headers_b).status_code == 200


def test_security_headers_strict_cors_request_size_limit_and_auth_rate_limit() -> None:
    """App emits security headers, rejects wildcards/evil CORS, large bodies, and bursts."""
    # Wildcard '*' is stripped from strict CORS allowlist
    strict = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        cors_origins="*, http://localhost:5173, https://app.getlifted.app/",
    )
    assert strict.cors_origin_list == [
        "http://localhost:5173",
        "https://app.getlifted.app",
    ]

    client, _, _, _, _ = _build_hardened_env(
        auth_rate_limit_per_minute=2,
        json_max_bytes=256,
        cors_origins="http://localhost:5173",
    )

    # Security headers & strict CORS check
    health = client.get("/health", headers={"Origin": "https://evil.example"})
    assert health.status_code == 200
    assert health.headers["X-Content-Type-Options"] == "nosniff"
    assert health.headers["X-Frame-Options"] == "DENY"
    assert health.headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
    assert "camera=()" in health.headers["Permissions-Policy"]
    assert "access-control-allow-origin" not in {k.lower() for k in health.headers}

    allowed = client.get("/api/v1/profile", headers={"Origin": "http://localhost:5173"})
    assert allowed.headers.get("access-control-allow-origin") == "http://localhost:5173"
    assert allowed.headers.get("Cache-Control") == "no-store"

    # Global request size limit blocks >256-byte JSON payloads with 413
    user_id = uuid.uuid4()
    headers = {"Authorization": f"Bearer {_make_token(user_id)}"}
    oversize_json = client.post(
        "/api/v1/weights",
        content=(b'{"date":"2026-12-16","weight_kg":72,"pad":"' + b"x" * 300 + b'"}'),
        headers={**headers, "Content-Type": "application/json"},
    )
    assert oversize_json.status_code == 413
    assert oversize_json.json()["error"]["code"] == "request_too_large"

    # Rate limit on auth-adjacent /profile endpoint
    assert client.get("/api/v1/profile", headers=headers).status_code == 404
    assert client.get("/api/v1/profile", headers=headers).status_code == 404
    limited = client.get("/api/v1/profile", headers=headers)
    assert limited.status_code == 429
    assert limited.json()["error"]["code"] == "rate_limit_exceeded"
