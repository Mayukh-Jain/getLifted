"""Unit tests covering untested branches across /api/app/services."""

import io
from datetime import date
import uuid

from PIL import Image
import pytest

from app.clients.storage import (
    FakeStorageClient,
    StorageUploadError,
)
from app.clients.vision import FakeVisionClient, VisionUpstreamError
from app.errors import AppError
from app.repositories.meal import FoodCatalogItem
from app.schemas.meal import MealItemInput, MealLogCreateRequest, MealSlot
from app.schemas.workout import WorkoutLogCreateRequest
from app.services.account_service import delete_account_data
from app.services.image_processing import sanitize_and_resize_image
from app.services.meal_analyze_service import (
    analyze_meal_photo,
    match_dish_to_food,
)
from app.services.meal_service import (
    create_user_meal,
    get_meal_alternatives,
    get_meal_recommendations,
    get_signed_meal_photo_url,
    get_targets,
    list_user_meals,
)
from app.services.rate_limit import DailyRateLimiter, SlidingWindowRateLimiter
from app.services.workout_service import (
    compute_training_streak,
    compute_weekly_completion,
    get_current_plan,
    log_workout_set,
    regenerate_current_plan,
    swap_plan_exercise,
)
from tests.test_meal_routes import FakeMealCrudRepository
from tests.test_plan_and_workout_routes import (
    FakeWorkoutRepository,
    _exercises_with_instructions,
)
from tests.test_profile_routes import FakeProfileRepository


class _FailingStorageClient(FakeStorageClient):
    def __init__(self, fail_sign: bool = False, fail_delete: bool = False, fail_upload: bool = False) -> None:
        super().__init__()
        self._fail_sign = fail_sign
        self._fail_delete = fail_delete
        self._fail_upload = fail_upload

    def upload(self, object_path: str, data: bytes, content_type: str, bearer_token: str) -> str:
        if self._fail_upload:
            raise StorageUploadError("upload boom")
        return super().upload(object_path, data, content_type, bearer_token)

    def create_signed_url(
        self,
        object_path: str,
        bearer_token: str,
        user_id: uuid.UUID,
        expires_in: int = 60,
    ) -> str:
        if self._fail_sign:
            raise StorageUploadError("sign failed")
        return super().create_signed_url(object_path, bearer_token, user_id, expires_in)

    def delete_user_objects(
        self,
        user_id: uuid.UUID,
        object_paths: list[str],
        bearer_token: str,
    ) -> int:
        if self._fail_delete:
            raise StorageUploadError("delete boom")
        return super().delete_user_objects(user_id, object_paths, bearer_token)


class _UpstreamFailingVisionClient:
    def analyze(self, image_bytes: bytes, description: str):  # type: ignore[no-untyped-def]
        _ = (image_bytes, description)
        raise VisionUpstreamError("Gemini unavailable")


class _PassRateLimiter(DailyRateLimiter):
    def check_and_consume(self, user_id: uuid.UUID, day: date | None = None) -> None:
        _ = (user_id, day)


class _FakeAccountRepo:
    def __init__(self, paths: list[str]) -> None:
        self._paths = paths
        self.deleted_users: list[uuid.UUID] = []

    def list_user_photo_paths(self, user_id: uuid.UUID) -> list[str]:
        _ = user_id
        return self._paths

    def delete_user_data(self, user_id: uuid.UUID) -> None:
        self.deleted_users.append(user_id)


def _sample_jpeg_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (40, 40), color=(20, 120, 200)).save(buf, format="JPEG")
    return buf.getvalue()


def test_workout_service_error_and_empty_branches() -> None:
    """Cover 404/409 error paths and empty streak/completion helpers in workout_service."""
    profile_repo = FakeProfileRepository(_exercises_with_instructions())
    workout_repo = FakeWorkoutRepository(profile_repo)
    uid = uuid.uuid4()

    with pytest.raises(AppError) as plan_exc:
        get_current_plan(workout_repo, uid)
    assert plan_exc.value.status_code == 404

    with pytest.raises(AppError) as regen_exc:
        regenerate_current_plan(workout_repo, uid)
    assert regen_exc.value.status_code == 404

    with pytest.raises(AppError) as swap_prof_exc:
        swap_plan_exercise(workout_repo, uid, uuid.uuid4())
    assert swap_prof_exc.value.status_code == 404

    with pytest.raises(AppError) as log_exc:
        log_workout_set(
            workout_repo,
            uid,
            WorkoutLogCreateRequest(plan_exercise_id=uuid.uuid4(), reps=8, weight_kg=40),
        )
    assert log_exc.value.status_code == 404

    # No-alternative swap branch -> 409 conflict
    from app.schemas.profile import DietType, GoalType, ProfileCreateRequest, SexType
    from app.services.profile_service import create_profile_bundle

    unique_exercises = [
        next(ex for ex in _exercises_with_instructions() if ex.muscle_group == "chest"),
        next(ex for ex in _exercises_with_instructions() if ex.muscle_group == "quadriceps"),
        next(ex for ex in _exercises_with_instructions() if ex.muscle_group == "lats"),
    ]
    unique_repo = FakeProfileRepository(unique_exercises)
    bundle = create_profile_bundle(
        unique_repo,
        uid,
        ProfileCreateRequest(
            height_cm=175,
            weight_kg=75,
            age=26,
            sex=SexType.MALE,
            goal=GoalType.FIT,
            days_per_week=2,
            equipment=["barbell", "dumbbell", "bodyweight", "cable"],
            injuries=[],
            diet=DietType.ANY,
        ),
    )
    unique_workout_repo = FakeWorkoutRepository(unique_repo)
    only_chest_pe = bundle.plan.days[0].exercises[0].id
    with pytest.raises(AppError) as conflict_exc:
        swap_plan_exercise(unique_workout_repo, uid, only_chest_pe)
    assert conflict_exc.value.status_code == 409
    assert conflict_exc.value.code == "no_swap_available"

    assert compute_training_streak(None, {date(2026, 12, 16)}) == 0
    assert compute_training_streak(bundle.plan, set()) == 0
    assert compute_weekly_completion(None, {date(2026, 12, 16)}) == (0, 0)


def test_meal_service_and_signed_url_branches() -> None:
    """Cover missing targets, empty food catalog, unknown food, and storage errors."""
    repo = FakeMealCrudRepository(foods=[])
    uid = uuid.uuid4()

    with pytest.raises(AppError) as t_exc:
        get_targets(repo, uid)
    assert t_exc.value.status_code == 404

    from app.schemas.profile import TargetsResponse
    from datetime import datetime, timezone

    repo.targets_by_user[uid] = TargetsResponse(
        user_id=uid,
        kcal=2000,
        protein_g=140,
        carbs_g=220,
        fat_g=60,
        updated_at=datetime.now(timezone.utc),
    )
    assert get_meal_recommendations(repo, uid) == []
    assert get_meal_alternatives(repo, uid, MealSlot.LUNCH) == []

    # Unknown food ID raises 404
    with pytest.raises(AppError) as food_exc:
        create_user_meal(
            repo,
            uid,
            MealLogCreateRequest(
                slot=MealSlot.LUNCH,
                items=[MealItemInput(food_id=uuid.uuid4(), servings=1)],
            ),
        )
    assert food_exc.value.status_code == 404

    # Signed URL error mapping: 404 and 502, plus list_meals graceful fallback when storage fails
    failing_storage = _FailingStorageClient(fail_sign=True)
    with pytest.raises(AppError) as not_found_exc:
        get_signed_meal_photo_url(
            FakeStorageClient(),
            uid,
            f"{uid}/missing.jpg",
            "tok",
        )
    assert not_found_exc.value.status_code == 404

    with pytest.raises(AppError) as sign_err_exc:
        get_signed_meal_photo_url(failing_storage, uid, f"{uid}/missing.jpg", "tok")
    assert sign_err_exc.value.status_code == 502

    food = FoodCatalogItem(uuid.uuid4(), "Oats", "40 g", 150, 5.0, 27.0, 3.0)
    repo_with_food = FakeMealCrudRepository(foods=[food])
    saved = create_user_meal(
        repo_with_food,
        uid,
        MealLogCreateRequest(
            slot=MealSlot.BREAKFAST,
            items=[MealItemInput(food_id=food.id, servings=1)],
            photo_path=f"{uid}/photo.jpg",
        ),
        storage_client=failing_storage,
        bearer_token="tok",
    )
    assert saved.photo_url is None
    listed = list_user_meals(
        repo_with_food,
        uid,
        target_date=saved.date,
        storage_client=failing_storage,
        bearer_token="tok",
    )
    assert len(listed) == 1
    assert listed[0].photo_url is None


def test_meal_analyze_and_image_processing_branches() -> None:
    """Cover image format/mode conversions and analyze_meal_photo error paths."""
    # Empty bytes
    with pytest.raises(AppError) as empty_exc:
        sanitize_and_resize_image(b"")
    assert empty_exc.value.status_code == 422

    # BMP disguised with image/jpeg content-type fails PIL allowed format check
    bmp_buf = io.BytesIO()
    Image.new("RGB", (20, 20), color=(0, 255, 0)).save(bmp_buf, format="BMP")
    with pytest.raises(AppError) as bmp_exc:
        sanitize_and_resize_image(bmp_buf.getvalue(), content_type="image/jpeg")
    assert bmp_exc.value.code == "unsupported_media_type"

    # RGBA and L grayscale convert cleanly to EXIF-free RGB JPEG
    rgba_buf = io.BytesIO()
    Image.new("RGBA", (30, 30), color=(10, 20, 30, 128)).save(rgba_buf, format="PNG")
    out_rgba = sanitize_and_resize_image(rgba_buf.getvalue(), content_type="image/png")
    with Image.open(io.BytesIO(out_rgba)) as img_rgba:
        assert img_rgba.mode == "RGB"

    gray_buf = io.BytesIO()
    Image.new("L", (30, 30), color=128).save(gray_buf, format="PNG")
    out_gray = sanitize_and_resize_image(gray_buf.getvalue(), content_type="image/png")
    with Image.open(io.BytesIO(out_gray)) as img_gray:
        assert img_gray.mode == "RGB"

    # match_dish_to_food blank/empty inputs + best-score candidate replacement
    foods = [
        FoodCatalogItem(uuid.uuid4(), "Rice Pudding", "100 g", 120, 3.0, 20.0, 2.0),
        FoodCatalogItem(uuid.uuid4(), "Roti (Whole Wheat)", "35 g", 105, 3.4, 20.5, 1.2),
    ]
    assert match_dish_to_food("   ", foods) is None
    assert match_dish_to_food("Roti", []) is None
    assert match_dish_to_food("Roti Whole Wheat", foods) == foods[1]

    uid = uuid.uuid4()
    meal_repo = FakeMealCrudRepository(foods=foods)
    valid_jpeg = _sample_jpeg_bytes()

    # Over-300 char description rejected in service layer
    with pytest.raises(AppError) as desc_exc:
        analyze_meal_photo(
            user_id=uid,
            bearer_token="tok",
            raw_image_bytes=valid_jpeg,
            content_type="image/jpeg",
            description="a" * 301,
            vision_client=FakeVisionClient(),
            storage_client=FakeStorageClient(),
            meal_repo=meal_repo,
            rate_limiter=_PassRateLimiter(),
        )
    assert desc_exc.value.status_code == 422

    # VisionUpstreamError -> 502
    with pytest.raises(AppError) as upstream_exc:
        analyze_meal_photo(
            user_id=uid,
            bearer_token="tok",
            raw_image_bytes=valid_jpeg,
            content_type="image/jpeg",
            description="lunch",
            vision_client=_UpstreamFailingVisionClient(),
            storage_client=FakeStorageClient(),
            meal_repo=meal_repo,
            rate_limiter=_PassRateLimiter(),
        )
    assert upstream_exc.value.code == "vision_upstream_error"

    # StorageUploadError -> 502
    with pytest.raises(AppError) as up_exc:
        analyze_meal_photo(
            user_id=uid,
            bearer_token="tok",
            raw_image_bytes=valid_jpeg,
            content_type="image/jpeg",
            description="lunch",
            vision_client=FakeVisionClient(),
            store_photo=True,
            storage_client=_FailingStorageClient(fail_upload=True),
            meal_repo=meal_repo,
            rate_limiter=_PassRateLimiter(),
        )
    assert up_exc.value.code == "storage_upload_failed"

    # Signing failure after upload still succeeds with photo_url=None
    res = analyze_meal_photo(
        user_id=uid,
        bearer_token="tok",
        raw_image_bytes=valid_jpeg,
        content_type="image/jpeg",
        description="roti",
        vision_client=FakeVisionClient(),
        store_photo=True,
        storage_client=_FailingStorageClient(fail_sign=True),
        meal_repo=meal_repo,
        rate_limiter=_PassRateLimiter(),
    )
    assert res.photo_path is not None
    assert res.photo_url is None


def test_account_service_and_sliding_rate_limiter_eviction() -> None:
    """Cover account deletion storage failure and rate-limiter window expiration."""
    uid = uuid.uuid4()
    acc_repo = _FakeAccountRepo([f"{uid}/meal.jpg"])
    with pytest.raises(AppError) as del_exc:
        delete_account_data(
            acc_repo,
            _FailingStorageClient(fail_delete=True),
            uid,
            "tok",
        )
    assert del_exc.value.code == "storage_delete_failed"
    assert acc_repo.deleted_users == []

    # Sliding window evicts timestamps older than window_seconds
    limiter = SlidingWindowRateLimiter(max_requests=2, window_seconds=10)
    limiter.check_and_consume("u1", now=0.0)
    limiter.check_and_consume("u1", now=1.0)
    with pytest.raises(AppError) as limit_exc:
        limiter.check_and_consume("u1", now=5.0)
    assert limit_exc.value.status_code == 429

    # After 10s elapse from 0.0 (now=12.0), prior events expire and requests succeed again
    limiter.check_and_consume("u1", now=12.0)
    limiter.check_and_consume("u1", now=13.0)
