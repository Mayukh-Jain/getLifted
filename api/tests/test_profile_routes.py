"""Tests for authenticated /api/v1/profile endpoints, JWT auth, validation, and OpenAPI docs."""

from datetime import date, datetime, timedelta, timezone
import uuid

from fastapi.testclient import TestClient
from jose import jwt
import pytest

from app.config import Settings, get_settings
from app.db.models import DayKind
from app.engine.nutrition import Targets as EngineTargets
from app.engine.plan import ExerciseRecord, WeeklyPlan
from app.main import create_app
from app.routes.profile import get_profile_repo
from app.schemas.profile import (
    ExperienceLevel,
    PlanDayResponse,
    PlanExerciseResponse,
    PlanResponse,
    ProfileBundleResponse,
    ProfileCreateRequest,
    ProfileResponse,
    TargetsResponse,
)

TEST_JWT_SECRET = "test-supabase-jwt-secret-with-sufficient-length"


def _make_token(
    user_id: uuid.UUID | str,
    secret: str = TEST_JWT_SECRET,
    exp_delta: timedelta = timedelta(hours=1),
    audience: str = "authenticated",
) -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, object] = {
        "sub": str(user_id),
        "aud": audience,
        "iat": int(now.timestamp()),
        "exp": int((now + exp_delta).timestamp()),
    }
    return str(jwt.encode(payload, secret, algorithm="HS256"))


def _sample_exercises() -> list[ExerciseRecord]:
    return [
        ExerciseRecord(str(uuid.uuid4()), "Barbell Bench Press", "chest", "barbell", "compound", injury_tags=("shoulder",)),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Bench Press", "chest", "dumbbell", "compound"),
        ExerciseRecord(str(uuid.uuid4()), "Push-Up", "chest", "bodyweight", "compound"),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Fly", "chest", "dumbbell", "isolation"),
        ExerciseRecord(str(uuid.uuid4()), "Pull-Up", "lats", "bodyweight", "compound"),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Row", "middle_back", "dumbbell", "compound"),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Shoulder Press", "shoulders", "dumbbell", "compound"),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Lateral Raise", "shoulders", "dumbbell", "isolation"),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Curl", "biceps", "dumbbell", "isolation"),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Overhead Extension", "triceps", "dumbbell", "isolation"),
        ExerciseRecord(str(uuid.uuid4()), "Barbell Back Squat", "quadriceps", "barbell", "compound", injury_tags=("knee",)),
        ExerciseRecord(str(uuid.uuid4()), "Goblet Squat", "quadriceps", "dumbbell", "compound"),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Romanian Deadlift", "hamstrings", "dumbbell", "compound"),
        ExerciseRecord(str(uuid.uuid4()), "Glute Bridge", "glutes", "bodyweight", "compound"),
        ExerciseRecord(str(uuid.uuid4()), "Standing Calf Raise", "calves", "bodyweight", "isolation"),
        ExerciseRecord(str(uuid.uuid4()), "Plank", "abdominals", "bodyweight", "isolation"),
    ]


class FakeProfileRepository:
    """In-memory user-scoped repository enforcing per-user isolation."""

    def __init__(self, exercises: list[ExerciseRecord]) -> None:
        self._exercises = exercises
        self._bundles: dict[uuid.UUID, ProfileBundleResponse] = {}

    def list_exercises(self) -> list[ExerciseRecord]:
        return list(self._exercises)

    def get_bundle(self, user_id: uuid.UUID) -> ProfileBundleResponse | None:
        return self._bundles.get(user_id)

    def create_bundle(
        self,
        user_id: uuid.UUID,
        payload: ProfileCreateRequest,
        targets: EngineTargets,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> ProfileBundleResponse:
        now = datetime.now(timezone.utc)
        profile = ProfileResponse(
            user_id=user_id,
            height_cm=payload.height_cm,
            weight_kg=payload.weight_kg,
            age=payload.age,
            sex=payload.sex,
            goal=payload.goal,
            days_per_week=payload.days_per_week,
            equipment=list(payload.equipment),
            injuries=list(payload.injuries),
            diet=payload.diet,
            experience=ExperienceLevel(payload.experience),
            created_at=now,
            updated_at=now,
        )
        return self._save_bundle(user_id, profile, targets, weekly_plan, week_start, now)

    def update_bundle(
        self,
        user_id: uuid.UUID,
        updated: ProfileCreateRequest,
        targets: EngineTargets,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> ProfileBundleResponse:
        existing = self._bundles[user_id]
        now = datetime.now(timezone.utc)
        profile = ProfileResponse(
            user_id=user_id,
            height_cm=updated.height_cm,
            weight_kg=updated.weight_kg,
            age=updated.age,
            sex=updated.sex,
            goal=updated.goal,
            days_per_week=updated.days_per_week,
            equipment=list(updated.equipment),
            injuries=list(updated.injuries),
            diet=updated.diet,
            experience=ExperienceLevel(updated.experience),
            created_at=existing.profile.created_at,
            updated_at=now,
        )
        return self._save_bundle(user_id, profile, targets, weekly_plan, week_start, now)

    def _save_bundle(
        self,
        user_id: uuid.UUID,
        profile: ProfileResponse,
        targets: EngineTargets,
        weekly_plan: WeeklyPlan,
        week_start: date,
        now: datetime,
    ) -> ProfileBundleResponse:
        targets_resp = TargetsResponse(
            user_id=user_id,
            kcal=targets.kcal,
            protein_g=targets.protein_g,
            carbs_g=targets.carbs_g,
            fat_g=targets.fat_g,
            updated_at=now,
        )
        days_resp = [
            PlanDayResponse(
                id=uuid.uuid4(),
                weekday=day.weekday,
                kind=DayKind(day.kind),
                exercises=[
                    PlanExerciseResponse(
                        id=uuid.uuid4(),
                        exercise_id=uuid.UUID(ex.exercise.id),
                        name=ex.exercise.name,
                        muscle_group=ex.exercise.muscle_group,
                        equipment=ex.exercise.equipment,
                        movement_type=ex.exercise.movement_type,
                        instructions=ex.exercise.instructions,
                        sets=ex.sets,
                        rep_min=ex.rep_min,
                        rep_max=ex.rep_max,
                        rest_s=ex.rest_s,
                        position=pos,
                    )
                    for pos, ex in enumerate(day.exercises)
                ],
            )
            for day in weekly_plan.days
        ]
        plan_resp = PlanResponse(
            id=uuid.uuid4(),
            user_id=user_id,
            week_start=week_start,
            split=weekly_plan.split,
            status="active",
            days=days_resp,
        )
        bundle = ProfileBundleResponse(
            profile=profile,
            targets=targets_resp,
            plan=plan_resp,
        )
        self._bundles[user_id] = bundle
        return bundle


@pytest.fixture()
def client_and_repo() -> tuple[TestClient, FakeProfileRepository]:
    settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_jwt_audience="authenticated",
    )
    app = create_app(settings)
    repo = FakeProfileRepository(_sample_exercises())
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_profile_repo] = lambda: repo
    return TestClient(app), repo


def _valid_payload() -> dict[str, object]:
    return {
        "height_cm": 176.0,
        "weight_kg": 74.5,
        "age": 27,
        "sex": "male",
        "goal": "ripped",
        "days_per_week": 4,
        "equipment": ["bodyweight", "dumbbell", "barbell"],
        "injuries": ["knee"],
        "diet": "veg",
        "experience": "intermediate",
    }


def test_missing_and_invalid_tokens_return_401(
    client_and_repo: tuple[TestClient, FakeProfileRepository],
) -> None:
    """Missing, malformed, expired, or bad-secret tokens return 401 with consistent error shape."""
    client, _ = client_and_repo
    user_id = uuid.uuid4()

    for method, path in [
        ("GET", "/api/v1/profile"),
        ("POST", "/api/v1/profile"),
        ("PATCH", "/api/v1/profile"),
    ]:
        res = client.request(method, path)
        assert res.status_code == 401
        assert res.json()["error"]["code"] == "unauthorized"
        assert isinstance(res.json()["error"]["message"], str)

    bad_sig = _make_token(user_id, secret="wrong-secret")
    assert client.get("/api/v1/profile", headers={"Authorization": f"Bearer {bad_sig}"}).status_code == 401

    expired = _make_token(user_id, exp_delta=timedelta(minutes=-5))
    assert client.get("/api/v1/profile", headers={"Authorization": f"Bearer {expired}"}).status_code == 401

    bad_sub = _make_token("not-a-uuid")
    assert client.get("/api/v1/profile", headers={"Authorization": f"Bearer {bad_sub}"}).status_code == 401


@pytest.mark.parametrize(
    "overrides",
    [
        {"height_cm": 99},
        {"height_cm": 251},
        {"weight_kg": 29},
        {"weight_kg": 301},
        {"age": 12},
        {"age": 101},
        {"days_per_week": 1},
        {"days_per_week": 7},
        {"goal": "bulk"},
        {"sex": "invalid"},
        {"diet": "keto"},
    ],
)
def test_invalid_profile_ranges_return_422_error_envelope(
    client_and_repo: tuple[TestClient, FakeProfileRepository],
    overrides: dict[str, object],
) -> None:
    """Out-of-range or invalid enum fields return 422 with {"error": {"code", "message"}}."""
    client, _ = client_and_repo
    token = _make_token(uuid.uuid4())
    payload = {**_valid_payload(), **overrides}

    res = client.post(
        "/api/v1/profile",
        json=payload,
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 422
    body = res.json()
    assert body["error"]["code"] == "validation_error"
    assert isinstance(body["error"]["message"], str)


def test_post_get_and_patch_profile_create_and_recompute_targets_and_plan(
    client_and_repo: tuple[TestClient, FakeProfileRepository],
) -> None:
    """POST creates profile/targets/plan; GET reads them; PATCH recomputes targets and plan."""
    client, _ = client_and_repo
    user_id = uuid.uuid4()
    headers = {"Authorization": f"Bearer {_make_token(user_id)}"}

    create_res = client.post("/api/v1/profile", json=_valid_payload(), headers=headers)
    assert create_res.status_code == 201
    created = create_res.json()

    assert created["profile"]["user_id"] == str(user_id)
    assert created["targets"]["kcal"] > 0
    assert created["targets"]["protein_g"] == pytest.approx(74.5 * 2.0, abs=0.2)
    assert created["plan"]["split"] == "upper_lower"
    assert len(created["plan"]["days"]) == 7

    # Knee-tagged exercise excluded
    plan_ex_names = {
        ex["name"]
        for day in created["plan"]["days"]
        for ex in day["exercises"]
    }
    assert "Barbell Back Squat" not in plan_ex_names

    # Duplicate POST returns 409 conflict
    dup_res = client.post("/api/v1/profile", json=_valid_payload(), headers=headers)
    assert dup_res.status_code == 409
    assert dup_res.json()["error"]["code"] == "profile_exists"

    get_res = client.get("/api/v1/profile", headers=headers)
    assert get_res.status_code == 200
    assert get_res.json()["plan"]["id"] == created["plan"]["id"]

    # Empty PATCH rejected with 422
    empty_patch = client.patch("/api/v1/profile", json={}, headers=headers)
    assert empty_patch.status_code == 422
    assert empty_patch.json()["error"]["code"] == "validation_error"

    # PATCH changes goal and days_per_week -> recomputes targets and regenerates plan
    patch_res = client.patch(
        "/api/v1/profile",
        json={"goal": "strength", "days_per_week": 3, "weight_kg": 80.0},
        headers=headers,
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["profile"]["goal"] == "strength"
    assert updated["profile"]["days_per_week"] == 3
    assert updated["targets"]["kcal"] != created["targets"]["kcal"]
    assert updated["targets"]["protein_g"] == pytest.approx(80.0 * 1.8, abs=0.2)
    assert updated["plan"]["id"] != created["plan"]["id"]
    assert updated["plan"]["split"] == "full_body"


def test_user_a_cannot_read_user_b_profile(
    client_and_repo: tuple[TestClient, FakeProfileRepository],
) -> None:
    """User A only sees User A's data and cannot read User B's profile."""
    client, _ = client_and_repo
    user_a = uuid.uuid4()
    user_b = uuid.uuid4()
    headers_a = {"Authorization": f"Bearer {_make_token(user_a)}"}
    headers_b = {"Authorization": f"Bearer {_make_token(user_b)}"}

    assert client.post("/api/v1/profile", json=_valid_payload(), headers=headers_b).status_code == 201

    # User A has no profile -> 404, never leaks User B's profile
    res_a = client.get("/api/v1/profile", headers=headers_a)
    assert res_a.status_code == 404
    assert res_a.json()["error"]["code"] == "profile_not_found"


def test_openapi_docs_expose_routes_and_example_payloads(
    client_and_repo: tuple[TestClient, FakeProfileRepository],
) -> None:
    """Swagger /docs renders and OpenAPI schema lists /api/v1/profile methods with examples."""
    client, _ = client_and_repo

    docs_res = client.get("/docs")
    assert docs_res.status_code == 200

    schema = client.get("/openapi.json").json()
    profile_path = schema["paths"]["/api/v1/profile"]
    assert {"post", "get", "patch"}.issubset(set(profile_path.keys()))

    schemas = schema["components"]["schemas"]
    assert "example" in schemas["ProfileCreateRequest"]
    assert "example" in schemas["ProfileUpdateRequest"]
    assert "example" in schemas["ProfileBundleResponse"]
    assert "example" in schemas["ErrorResponse"]


def test_es256_jwks_token_verification_and_rejection(monkeypatch: pytest.MonkeyPatch) -> None:
    """Supabase ES256 tokens signed with ECC P-256 verify via JWKS; forged/HS256 mismatch fail 401."""
    import base64
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.serialization import (
        Encoding,
        NoEncryption,
        PrivateFormat,
    )
    from app.auth import clear_jwks_cache, verify_supabase_token
    from app.errors import AppError

    def _b64u(num: int) -> str:
        raw = num.to_bytes(32, "big")
        return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")

    private_key = ec.generate_private_key(ec.SECP256R1())
    pub_numbers = private_key.public_key().public_numbers()
    pem_private = private_key.private_bytes(
        Encoding.PEM,
        PrivateFormat.PKCS8,
        NoEncryption(),
    )
    kid = "6017d058-92ef-4cfb-86b3-85aba4abca3b"
    jwks_payload = [
        {
            "alg": "ES256",
            "crv": "P-256",
            "kty": "EC",
            "use": "sig",
            "kid": kid,
            "x": _b64u(pub_numbers.x),
            "y": _b64u(pub_numbers.y),
        }
    ]

    clear_jwks_cache()
    monkeypatch.setattr("app.auth.fetch_supabase_jwks", lambda _url, force_refresh=False: jwks_payload)

    settings = Settings(
        supabase_url="https://example.supabase.co",
        supabase_jwt_secret="",
        supabase_jwt_audience="authenticated",
    )
    uid = uuid.uuid4()
    now = datetime.now(timezone.utc)
    es_token = str(
        jwt.encode(
            {
                "sub": str(uid),
                "aud": "authenticated",
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(hours=1)).timestamp()),
            },
            pem_private,
            algorithm="ES256",
            headers={"kid": kid},
        )
    )

    assert verify_supabase_token(es_token, settings) == uid

    # Unknown kid triggers refresh & fails 401 when not in JWKS
    unknown_kid_token = str(
        jwt.encode(
            {"sub": str(uid), "aud": "authenticated"},
            pem_private,
            algorithm="ES256",
            headers={"kid": "unknown-kid"},
        )
    )
    with pytest.raises(AppError) as kid_exc:
        verify_supabase_token(unknown_kid_token, settings)
    assert kid_exc.value.status_code == 401

    # HS256 token rejected cleanly when no shared JWT secret matches
    hs_token = _make_token(uid)
    with pytest.raises(AppError) as hs_exc:
        verify_supabase_token(hs_token, settings)
    assert hs_exc.value.status_code == 401

