"""Tests for /api/v1 plans, exercise swaps, workout logs, weights, and progress."""

from datetime import date, datetime, timedelta, timezone
import uuid

from fastapi.testclient import TestClient
from jose import jwt
import pytest

from app.config import Settings, get_settings
from app.db.models import DayKind
from app.engine.plan import ExerciseRecord, PlanExercise as EnginePlanExercise, ProfileInput, WeeklyPlan
from app.main import create_app
from app.repositories.profile import ProfileRepository
from app.repositories.workout import build_last_logged_weights
from app.routes.plans import get_workout_repo
from app.routes.profile import get_profile_repo
from app.schemas.profile import (
    PlanDayResponse,
    PlanExerciseResponse,
    PlanResponse,
)
from app.schemas.workout import (
    ExerciseLastWeightResponse,
    WeightCreateRequest,
    WeightEntryResponse,
    WorkoutLogCreateRequest,
    WorkoutLogResponse,
)
from app.services.workout_service import compute_training_streak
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


def _exercises_with_instructions() -> list[ExerciseRecord]:
    return [
        ExerciseRecord(str(uuid.uuid4()), "Barbell Bench Press", "chest", "barbell", "compound", "Lower bar to mid-chest and press."),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Bench Press", "chest", "dumbbell", "compound", "Press dumbbells up evenly."),
        ExerciseRecord(str(uuid.uuid4()), "Push-Up", "chest", "bodyweight", "compound", "Keep core tight and press."),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Fly", "chest", "dumbbell", "isolation", "Arc arms wide with soft elbows."),
        ExerciseRecord(str(uuid.uuid4()), "Pull-Up", "lats", "bodyweight", "compound", "Pull chest toward the bar."),
        ExerciseRecord(str(uuid.uuid4()), "Lat Pulldown", "lats", "cable", "compound", "Pull bar to upper chest."),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Row", "middle_back", "dumbbell", "compound", "Pull dumbbell to hip."),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Shoulder Press", "shoulders", "dumbbell", "compound", "Press overhead without arching."),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Lateral Raise", "shoulders", "dumbbell", "isolation", "Raise arms to shoulder height."),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Curl", "biceps", "dumbbell", "isolation", "Curl without swinging torso."),
        ExerciseRecord(str(uuid.uuid4()), "Cable Triceps Pushdown", "triceps", "cable", "isolation", "Extend elbows fully."),
        ExerciseRecord(str(uuid.uuid4()), "Barbell Back Squat", "quadriceps", "barbell", "compound", "Squat to parallel and drive up."),
        ExerciseRecord(str(uuid.uuid4()), "Goblet Squat", "quadriceps", "dumbbell", "compound", "Hold dumbbell at chest and squat."),
        ExerciseRecord(str(uuid.uuid4()), "Dumbbell Romanian Deadlift", "hamstrings", "dumbbell", "compound", "Hinge at hips with flat back."),
        ExerciseRecord(str(uuid.uuid4()), "Glute Bridge", "glutes", "bodyweight", "compound", "Drive hips up and squeeze glutes."),
        ExerciseRecord(str(uuid.uuid4()), "Standing Calf Raise", "calves", "bodyweight", "isolation", "Rise onto balls of feet."),
        ExerciseRecord(str(uuid.uuid4()), "Plank", "abdominals", "bodyweight", "isolation", "Hold straight line from head to heels."),
    ]


class FakeWorkoutRepository:
    """In-memory user-scoped repository backed by FakeProfileRepository state."""

    def __init__(self, profile_repo: FakeProfileRepository) -> None:
        self._profile_repo = profile_repo
        self.workout_logs: list[WorkoutLogResponse] = []
        self.weights: dict[tuple[uuid.UUID, date], WeightEntryResponse] = {}

    def get_user_profile_input(self, user_id: uuid.UUID) -> ProfileInput | None:
        bundle = self._profile_repo.get_bundle(user_id)
        if bundle is None:
            return None
        p = bundle.profile
        return ProfileInput(
            goal=p.goal.value,
            days_per_week=p.days_per_week,
            equipment=list(p.equipment),
            injuries=list(p.injuries),
            experience=p.experience.value,
        )

    def list_exercises(self) -> list[ExerciseRecord]:
        return self._profile_repo.list_exercises()

    def get_current_plan(self, user_id: uuid.UUID) -> PlanResponse | None:
        bundle = self._profile_repo.get_bundle(user_id)
        return bundle.plan if bundle is not None else None

    def replace_current_plan(
        self,
        user_id: uuid.UUID,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> PlanResponse:
        bundle = self._profile_repo.get_bundle(user_id)
        assert bundle is not None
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
        new_plan = PlanResponse(
            id=uuid.uuid4(),
            user_id=user_id,
            week_start=week_start,
            split=weekly_plan.split,
            status="active",
            days=days_resp,
        )
        bundle.plan = new_plan
        return new_plan

    def _find_plan_exercise(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
    ) -> PlanExerciseResponse | None:
        plan = self.get_current_plan(user_id)
        if plan is None:
            return None
        for day in plan.days:
            for item in day.exercises:
                if item.id == plan_exercise_id:
                    return item
        return None

    def get_plan_exercise_for_swap(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
    ) -> EnginePlanExercise | None:
        item = self._find_plan_exercise(user_id, plan_exercise_id)
        if item is None:
            return None
        return EnginePlanExercise(
            exercise=ExerciseRecord(
                id=str(item.exercise_id),
                name=item.name,
                muscle_group=item.muscle_group,
                equipment=item.equipment,
                movement_type=item.movement_type,
                instructions=item.instructions,
            ),
            sets=item.sets,
            rep_min=item.rep_min,
            rep_max=item.rep_max,
            rest_s=item.rest_s,
        )

    def update_plan_exercise(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
        new_exercise_id: uuid.UUID,
    ) -> PlanExerciseResponse:
        plan = self.get_current_plan(user_id)
        assert plan is not None
        ex_by_id = {uuid.UUID(ex.id): ex for ex in self.list_exercises()}
        new_ex = ex_by_id[new_exercise_id]

        for day in plan.days:
            for idx, item in enumerate(day.exercises):
                if item.id == plan_exercise_id:
                    updated = PlanExerciseResponse(
                        id=item.id,
                        exercise_id=new_exercise_id,
                        name=new_ex.name,
                        muscle_group=new_ex.muscle_group,
                        equipment=new_ex.equipment,
                        movement_type=new_ex.movement_type,
                        instructions=new_ex.instructions,
                        sets=item.sets,
                        rep_min=item.rep_min,
                        rep_max=item.rep_max,
                        rest_s=item.rest_s,
                        position=item.position,
                    )
                    day.exercises[idx] = updated
                    return updated
        raise LookupError("Plan exercise not found.")

    def plan_exercise_exists_for_user(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
    ) -> bool:
        return self._find_plan_exercise(user_id, plan_exercise_id) is not None

    def upsert_workout_log(
        self,
        user_id: uuid.UUID,
        payload: WorkoutLogCreateRequest,
    ) -> WorkoutLogResponse:
        for idx, existing in enumerate(self.workout_logs):
            if (
                existing.user_id == user_id
                and existing.plan_exercise_id == payload.plan_exercise_id
                and existing.date == payload.date
                and existing.set_no == payload.set_no
            ):
                updated = WorkoutLogResponse(
                    id=existing.id,
                    user_id=user_id,
                    plan_exercise_id=payload.plan_exercise_id,
                    date=payload.date,
                    set_no=payload.set_no,
                    reps=payload.reps,
                    weight_kg=payload.weight_kg,
                    created_at=existing.created_at,
                )
                self.workout_logs[idx] = updated
                return updated

        created = WorkoutLogResponse(
            id=uuid.uuid4(),
            user_id=user_id,
            plan_exercise_id=payload.plan_exercise_id,
            date=payload.date,
            set_no=payload.set_no,
            reps=payload.reps,
            weight_kg=payload.weight_kg,
            created_at=datetime.now(timezone.utc),
        )
        self.workout_logs.append(created)
        return created

    def remove_set(self, user_id: uuid.UUID, log_id: uuid.UUID) -> bool:
        for row in self.workout_logs:
            if row.id == log_id and row.user_id == user_id:
                self.workout_logs.remove(row)
                return True
        return False

    def list_workout_logs(
        self,
        user_id: uuid.UUID,
        date_from: date | None = None,
        date_to: date | None = None,
    ) -> list[WorkoutLogResponse]:
        return [
            log
            for log in self.workout_logs
            if log.user_id == user_id
            and (date_from is None or log.date >= date_from)
            and (date_to is None or log.date <= date_to)
        ]

    def upsert_weight(
        self,
        user_id: uuid.UUID,
        payload: WeightCreateRequest,
    ) -> WeightEntryResponse:
        entry = WeightEntryResponse(
            user_id=user_id,
            date=payload.date,
            weight_kg=payload.weight_kg,
        )
        self.weights[(user_id, payload.date)] = entry
        return entry

    def list_weights(self, user_id: uuid.UUID) -> list[WeightEntryResponse]:
        entries = [v for (uid, _), v in self.weights.items() if uid == user_id]
        return sorted(entries, key=lambda item: item.date)

    def list_completed_workout_dates(self, user_id: uuid.UUID) -> set[date]:
        return {log.date for log in self.workout_logs if log.user_id == user_id}

    def list_last_logged_weights(
        self,
        user_id: uuid.UUID,
    ) -> list[ExerciseLastWeightResponse]:
        user_logs = [log for log in self.workout_logs if log.user_id == user_id]
        user_logs.sort(key=lambda item: (item.date, item.created_at), reverse=True)
        rows: list[tuple[uuid.UUID, str, str, date, int, float, int, int]] = []
        for log in user_logs:
            item = self._find_plan_exercise(user_id, log.plan_exercise_id)
            if item is None:
                continue
            rows.append(
                (
                    item.exercise_id,
                    item.name,
                    item.muscle_group,
                    log.date,
                    log.reps,
                    float(log.weight_kg),
                    item.rep_min,
                    item.rep_max,
                )
            )
        rows.sort(key=lambda entry: entry[0])
        # Keep chronological descending per exercise_id as required by build_last_logged_weights
        rows.sort(key=lambda entry: entry[3], reverse=True)
        return build_last_logged_weights(rows)


@pytest.fixture()
def api_env() -> tuple[TestClient, FakeProfileRepository, FakeWorkoutRepository]:
    settings = Settings(
        supabase_jwt_secret=TEST_JWT_SECRET,
        supabase_jwt_audience="authenticated",
    )
    app = create_app(settings)
    profile_repo = FakeProfileRepository(_exercises_with_instructions())
    workout_repo = FakeWorkoutRepository(profile_repo)

    def _get_profile_repo() -> ProfileRepository:
        return profile_repo

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_profile_repo] = _get_profile_repo
    app.dependency_overrides[get_workout_repo] = lambda: workout_repo
    return TestClient(app), profile_repo, workout_repo


def _create_user_profile(client: TestClient, user_id: uuid.UUID, days_per_week: int = 3) -> dict[str, str]:
    headers = {"Authorization": f"Bearer {_make_token(user_id)}"}
    res = client.post(
        "/api/v1/profile",
        json={
            "height_cm": 176.0,
            "weight_kg": 75.0,
            "age": 28,
            "sex": "male",
            "goal": "ripped",
            "days_per_week": days_per_week,
            "equipment": ["bodyweight", "dumbbell", "barbell", "cable"],
            "injuries": [],
            "diet": "any",
            "experience": "intermediate",
        },
        headers=headers,
    )
    assert res.status_code == 201
    return headers


def test_plans_current_and_regenerate_require_auth_and_include_instructions(
    api_env: tuple[TestClient, FakeProfileRepository, FakeWorkoutRepository],
) -> None:
    """GET /plans/current joins exercise instructions and POST /plans/regenerate builds a new plan."""
    client, _, _ = api_env
    assert client.get("/api/v1/plans/current").status_code == 401

    user_id = uuid.uuid4()
    headers = _create_user_profile(client, user_id, days_per_week=3)

    current_res = client.get("/api/v1/plans/current", headers=headers)
    assert current_res.status_code == 200
    plan = current_res.json()
    assert plan["split"] == "full_body"
    first_ex = plan["days"][0]["exercises"][0]
    assert first_ex["name"]
    assert first_ex["muscle_group"]
    assert first_ex["instructions"]

    regen_res = client.post("/api/v1/plans/regenerate", headers=headers)
    assert regen_res.status_code == 200
    regenerated = regen_res.json()
    assert regenerated["id"] != plan["id"]
    assert len(regenerated["days"]) == 7


def test_swap_exercise_persists_differs_and_enforces_ownership(
    api_env: tuple[TestClient, FakeProfileRepository, FakeWorkoutRepository],
) -> None:
    """POST /plan-exercises/{id}/swap persists a different exercise and blocks other users."""
    client, _, _ = api_env
    user_a = uuid.uuid4()
    user_b = uuid.uuid4()
    headers_a = _create_user_profile(client, user_a, days_per_week=3)
    headers_b = _create_user_profile(client, user_b, days_per_week=3)

    plan_a = client.get("/api/v1/plans/current", headers=headers_a).json()
    target = plan_a["days"][0]["exercises"][0]
    plan_ex_id = target["id"]

    # User B cannot swap User A's exercise
    forbidden = client.post(f"/api/v1/plan-exercises/{plan_ex_id}/swap", headers=headers_b)
    assert forbidden.status_code == 404

    swap_res = client.post(f"/api/v1/plan-exercises/{plan_ex_id}/swap", headers=headers_a)
    assert swap_res.status_code == 200
    swapped = swap_res.json()
    assert swapped["id"] == plan_ex_id
    assert swapped["exercise_id"] != target["exercise_id"]
    assert swapped["name"] != target["name"]
    assert swapped["muscle_group"] == target["muscle_group"]

    # Persisted on subsequent GET /plans/current
    refetched = client.get("/api/v1/plans/current", headers=headers_a).json()
    assert refetched["days"][0]["exercises"][0]["exercise_id"] == swapped["exercise_id"]


def test_logging_same_exercise_twice_on_day_is_idempotent(
    api_env: tuple[TestClient, FakeProfileRepository, FakeWorkoutRepository],
) -> None:
    """Logging the same plan_exercise_id twice on the same date updates instead of duplicating."""
    client, _, workout_repo = api_env
    user_id = uuid.uuid4()
    headers = _create_user_profile(client, user_id, days_per_week=3)

    plan = client.get("/api/v1/plans/current", headers=headers).json()
    plan_ex_id = plan["days"][0]["exercises"][0]["id"]
    log_date = "2026-12-16"

    first = client.post(
        "/api/v1/workout-logs",
        json={"plan_exercise_id": plan_ex_id, "date": log_date, "set_no": 1, "reps": 8, "weight_kg": 60.0},
        headers=headers,
    )
    assert first.status_code == 200

    second = client.post(
        "/api/v1/workout-logs",
        json={"plan_exercise_id": plan_ex_id, "date": log_date, "set_no": 1, "reps": 10, "weight_kg": 65.0},
        headers=headers,
    )
    assert second.status_code == 200
    assert second.json()["id"] == first.json()["id"]
    assert second.json()["reps"] == 10
    assert second.json()["weight_kg"] == 65.0
    assert len(workout_repo.workout_logs) == 1

    logs_res = client.get(
        f"/api/v1/workout-logs?date_from={log_date}&date_to={log_date}",
        headers=headers,
    )
    assert logs_res.status_code == 200
    assert len(logs_res.json()) == 1
    assert logs_res.json()[0]["plan_exercise_id"] == plan_ex_id

    extra = client.post(
        "/api/v1/workout-logs",
        json={"plan_exercise_id": plan_ex_id, "date": log_date, "set_no": 2, "reps": 6, "weight_kg": 70},
        headers=headers,
    )
    assert extra.status_code == 200
    assert extra.json()["id"] != first.json()["id"]
    assert len(workout_repo.workout_logs) == 2
    path = f"/api/v1/workout-logs/{extra.json()['id']}"
    other = _create_user_profile(client, uuid.uuid4(), days_per_week=3)
    assert client.delete(path, headers=other).status_code == 404
    assert client.delete(path, headers=headers).status_code == 204
    assert [str(row.id) for row in workout_repo.workout_logs] == [first.json()["id"]]


def test_weights_and_progress_streak_across_rest_days(
    api_env: tuple[TestClient, FakeProfileRepository, FakeWorkoutRepository],
) -> None:
    """Streak counts consecutive planned training days completed across a rest day."""
    client, _, _ = api_env
    user_id = uuid.uuid4()
    headers = _create_user_profile(client, user_id, days_per_week=3)

    plan = client.get("/api/v1/plans/current", headers=headers).json()
    # 3-day full body: weekday 0 (Mon), 2 (Wed), 4 (Fri) are training; Tue/Thu/Sat/Sun are rest.
    today = datetime.now(timezone.utc).date()
    monday = today - timedelta(days=today.weekday())
    wednesday = monday + timedelta(days=2)

    mon_ex_id = plan["days"][0]["exercises"][0]["id"]
    wed_ex_id = plan["days"][2]["exercises"][0]["id"]

    # Log Monday and Wednesday (skipping Tuesday rest day)
    assert client.post(
        "/api/v1/workout-logs",
        json={"plan_exercise_id": mon_ex_id, "date": monday.isoformat(), "set_no": 3, "reps": 8, "weight_kg": 50.0},
        headers=headers,
    ).status_code == 200
    assert client.post(
        "/api/v1/workout-logs",
        json={"plan_exercise_id": wed_ex_id, "date": wednesday.isoformat(), "set_no": 3, "reps": 10, "weight_kg": 55.0},
        headers=headers,
    ).status_code == 200

    # Add bodyweight entries
    assert client.post(
        "/api/v1/weights",
        json={"date": monday.isoformat(), "weight_kg": 75.4},
        headers=headers,
    ).status_code == 201
    assert client.post(
        "/api/v1/weights",
        json={"date": wednesday.isoformat(), "weight_kg": 75.0},
        headers=headers,
    ).status_code == 201

    progress = client.get("/api/v1/progress", headers=headers)
    assert progress.status_code == 200
    data = progress.json()
    assert data["weekly_days_trained"] == 2
    assert data["weekly_days_planned"] == 3
    assert len(data["weights"]) == 2
    assert data["weights"][0]["weight_kg"] == 75.4
    assert data["weights"][1]["weight_kg"] == 75.0
    assert len(data["last_logged_weights"]) >= 1

    # Verify streak function directly across rest day and missed training day
    parsed_plan = PlanResponse.model_validate(plan)
    assert compute_training_streak(parsed_plan, {monday, wednesday}, today=wednesday) == 2
    # On Thursday (rest day), streak from Mon + Wed remains 2
    assert compute_training_streak(parsed_plan, {monday, wednesday}, today=wednesday + timedelta(days=1)) == 2
    # If Wednesday was missed and Friday was logged, streak resets to 1
    friday = monday + timedelta(days=4)
    assert compute_training_streak(parsed_plan, {monday, friday}, today=friday) == 1


def test_last_logged_weights_suggests_increase_only_when_every_set_hits_rep_max(
    api_env: tuple[TestClient, FakeProfileRepository, FakeWorkoutRepository],
) -> None:
    """Every logged set on the latest date must reach rep_max for hit_top_rep_range."""
    client, _, workout_repo = api_env
    user_id = uuid.uuid4()
    headers = _create_user_profile(client, user_id, days_per_week=3)
    plan = client.get("/api/v1/plans/current", headers=headers).json()

    ex_hit = plan["days"][0]["exercises"][0]
    ex_missed = plan["days"][0]["exercises"][1]
    today = datetime.now(timezone.utc).date()

    # Single summary log reaching rep_max -> hit_top_rep_range = True
    assert client.post(
        "/api/v1/workout-logs",
        json={
            "plan_exercise_id": ex_hit["id"],
            "date": today.isoformat(),
            "set_no": 1,
            "reps": ex_hit["rep_max"],
            "weight_kg": 60.0,
        },
        headers=headers,
    ).status_code == 200

    # Multiple set logs where one set hits rep_max and another falls short -> False
    workout_repo.workout_logs.append(
        WorkoutLogResponse(
            id=uuid.uuid4(),
            user_id=user_id,
            plan_exercise_id=uuid.UUID(ex_missed["id"]),
            date=today,
            set_no=1,
            reps=ex_missed["rep_max"],
            weight_kg=40.0,
            created_at=datetime.now(timezone.utc),
        )
    )
    workout_repo.workout_logs.append(
        WorkoutLogResponse(
            id=uuid.uuid4(),
            user_id=user_id,
            plan_exercise_id=uuid.UUID(ex_missed["id"]),
            date=today,
            set_no=2,
            reps=ex_missed["rep_max"] - 2,
            weight_kg=40.0,
            created_at=datetime.now(timezone.utc) + timedelta(seconds=1),
        )
    )

    progress = client.get("/api/v1/progress", headers=headers).json()
    by_id = {entry["exercise_id"]: entry for entry in progress["last_logged_weights"]}

    assert by_id[ex_hit["exercise_id"]]["hit_top_rep_range"] is True
    assert by_id[ex_hit["exercise_id"]]["rep_max"] == ex_hit["rep_max"]
    assert by_id[ex_missed["exercise_id"]]["hit_top_rep_range"] is False


def test_partial_exercise_does_not_trigger_progression() -> None:
    from app.repositories.workout import build_last_logged_weights

    exercise = uuid.uuid4()
    day = date(2026, 12, 14)
    row = (exercise, "Row", "back", day, 10, 40.0, 8, 10)
    expected = {(exercise, day): 3}
    assert not build_last_logged_weights([row], expected)[0].hit_top_rep_range
    assert build_last_logged_weights([row] * 3, expected)[0].hit_top_rep_range


def test_flex_preview_ownership_and_history(
    api_env: tuple[TestClient, FakeProfileRepository, FakeWorkoutRepository],
) -> None:
    client, _, _ = api_env
    owner = _create_user_profile(client, uuid.uuid4())
    other = _create_user_profile(client, uuid.uuid4())
    day = client.get("/api/v1/plans/current", headers=owner).json()["days"][0]
    request = {"day_id": day["id"], "action": "short"}
    assert client.post("/api/v1/plans/flex", headers=other, json=request).status_code == 404
    preview = client.post("/api/v1/plans/flex", headers=owner, json=request)
    assert preview.status_code == 200 and preview.json()["plan"] is None
    assert client.get("/api/v1/exercises").status_code == 401
    item = day["exercises"][0]["id"]
    path = f"/api/v1/plan-exercises/{item}/target?before=2026-12-20&effort=steady"
    assert client.get(path, headers=other).status_code == 404
    assert client.get(path, headers=owner).json() is None
    assert client.post("/api/v1/workout-logs", headers=owner, json={
        "date":"2026-12-14","plan_exercise_id":item,"reps":8,"weight_kg":50,"set_no":1
    }).status_code == 200
    assert client.post(f"/api/v1/plan-exercises/{item}/swap",headers=owner).status_code == 409
    for day_date in ("2026-12-14", "2026-12-17"):
        for n in range(1, day["exercises"][0]["sets"]+1):
            assert client.post("/api/v1/workout-logs", headers=owner, json={
                "date":day_date,"plan_exercise_id":item,"reps":12,"weight_kg":50,"set_no":n
            }).status_code == 200
    assert client.get(path, headers=owner).json()["kg"] == 52.5
    assert client.get(path.replace("steady","hard"), headers=owner).json()["kg"] == 45
