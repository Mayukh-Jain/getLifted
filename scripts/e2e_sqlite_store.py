"""Seeded SQLite persistence backing local E2E runs when Postgres is unavailable."""

from __future__ import annotations

import csv
from datetime import date, datetime, timezone
import json
from pathlib import Path
import sqlite3
import uuid

from app.db.models import DayKind, DietType, GoalType, SexType
from app.engine.nutrition import Targets as EngineTargets
from app.engine.plan import (
    ExerciseRecord,
    PlanExercise as EnginePlanExercise,
    ProfileInput,
    WeeklyPlan,
)
from app.repositories.meal import FoodCatalogItem
from app.repositories.workout import build_last_logged_weights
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
from app.schemas.meal import MealLogResponse, MealLogSavedItem, MealSlot
from app.schemas.workout import (
    ExerciseLastWeightResponse,
    WeightCreateRequest,
    WeightEntryResponse,
    WorkoutLogCreateRequest,
    WorkoutLogResponse,
)

REPO_ROOT = Path(__file__).resolve().parents[1]
FOODS_CSV = REPO_ROOT / "db" / "seed" / "foods.csv"

SEED_EXERCISES: tuple[tuple[str, str, str, str, str, tuple[str, ...]], ...] = (
    ("Barbell Bench Press", "chest", "barbell", "compound", "Lower bar to mid-chest and press.", ("shoulder",)),
    ("Dumbbell Bench Press", "chest", "dumbbell", "compound", "Press dumbbells up with steady control.", ()),
    ("Push-Up", "chest", "bodyweight", "compound", "Keep torso rigid and lower chest to the floor.", ()),
    ("Dumbbell Fly", "chest", "dumbbell", "isolation", "Open arms wide with slight elbow bend.", ()),
    ("Cable Chest Fly", "chest", "cable", "isolation", "Bring handles together in front of chest.", ()),
    ("Pull-Up", "lats", "bodyweight", "compound", "Pull chest toward the bar.", ()),
    ("Lat Pulldown", "lats", "cable", "compound", "Pull bar to upper chest and control up.", ()),
    ("Dumbbell Row", "middle_back", "dumbbell", "compound", "Pull dumbbell toward your hip.", ()),
    ("Barbell Row", "middle_back", "barbell", "compound", "Hinge at hips and row bar to lower ribs.", ("lower_back",)),
    ("Cable Row", "middle_back", "cable", "compound", "Row handle to torso and squeeze shoulder blades.", ()),
    ("Dumbbell Shoulder Press", "shoulders", "dumbbell", "compound", "Press overhead without arching your back.", ("shoulder",)),
    ("Dumbbell Lateral Raise", "shoulders", "dumbbell", "isolation", "Raise dumbbells to shoulder height.", ()),
    ("Dumbbell Curl", "biceps", "dumbbell", "isolation", "Curl weights without swinging shoulders.", ()),
    ("Cable Triceps Pushdown", "triceps", "cable", "isolation", "Extend elbows fully while keeping elbows tucked.", ()),
    ("Dumbbell Overhead Extension", "triceps", "dumbbell", "isolation", "Extend arms overhead cleanly.", ()),
    ("Barbell Back Squat", "quadriceps", "barbell", "compound", "Sit back and down, then drive through mid-foot.", ("knee",)),
    ("Goblet Squat", "quadriceps", "dumbbell", "compound", "Hold dumbbell at chest and squat smoothly.", ()),
    ("Leg Press", "quadriceps", "machine", "compound", "Press sled steadily without locking knees.", ()),
    ("Bodyweight Squat", "quadriceps", "bodyweight", "compound", "Squat under control keeping knees tracking toes.", ()),
    ("Dumbbell Romanian Deadlift", "hamstrings", "dumbbell", "compound", "Hinge at hips with a flat back.", ("lower_back",)),
    ("Leg Curl Machine", "hamstrings", "machine", "isolation", "Curl heels smoothly toward glutes.", ()),
    ("Glute Bridge", "glutes", "bodyweight", "compound", "Drive through heels and squeeze glutes at top.", ()),
    ("Standing Calf Raise", "calves", "bodyweight", "isolation", "Pause briefly at the top of each calf raise.", ()),
    ("Plank", "abdominals", "bodyweight", "isolation", "Brace abs and glutes in a straight line.", ()),
)


class SqliteE2EDatabase:
    """Thread-safe SQLite test database initialized with exercises and foods seed data."""

    def __init__(self, db_path: Path) -> None:
        if db_path.exists():
            db_path.unlink()
        self.db_path = db_path
        self._init_schema()
        self._seed_catalogs()

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def _init_schema(self) -> None:
        with self.connect() as conn:
            conn.executescript(
                """
                CREATE TABLE users (
                    id TEXT PRIMARY KEY,
                    email TEXT UNIQUE NOT NULL,
                    password TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE profiles (
                    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                    height_cm REAL NOT NULL,
                    weight_kg REAL NOT NULL,
                    age INTEGER NOT NULL,
                    sex TEXT NOT NULL,
                    goal TEXT NOT NULL,
                    days_per_week INTEGER NOT NULL,
                    equipment TEXT NOT NULL,
                    injuries TEXT NOT NULL,
                    diet TEXT NOT NULL,
                    experience TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE targets (
                    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                    kcal INTEGER NOT NULL,
                    protein_g REAL NOT NULL,
                    carbs_g REAL NOT NULL,
                    fat_g REAL NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE exercises (
                    id TEXT PRIMARY KEY,
                    name TEXT UNIQUE NOT NULL,
                    muscle_group TEXT NOT NULL,
                    equipment TEXT NOT NULL,
                    movement_type TEXT NOT NULL,
                    instructions TEXT NOT NULL,
                    injury_tags TEXT NOT NULL
                );
                CREATE TABLE plans (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    week_start TEXT NOT NULL,
                    split TEXT NOT NULL,
                    status TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE plan_days (
                    id TEXT PRIMARY KEY,
                    plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
                    weekday INTEGER NOT NULL,
                    kind TEXT NOT NULL
                );
                CREATE TABLE plan_exercises (
                    id TEXT PRIMARY KEY,
                    plan_day_id TEXT NOT NULL REFERENCES plan_days(id) ON DELETE CASCADE,
                    exercise_id TEXT NOT NULL REFERENCES exercises(id),
                    sets INTEGER NOT NULL,
                    rep_min INTEGER NOT NULL,
                    rep_max INTEGER NOT NULL,
                    rest_s INTEGER NOT NULL,
                    position INTEGER NOT NULL
                );
                CREATE TABLE workout_logs (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    plan_exercise_id TEXT NOT NULL REFERENCES plan_exercises(id) ON DELETE CASCADE,
                    date TEXT NOT NULL,
                    set_no INTEGER NOT NULL,
                    reps INTEGER NOT NULL,
                    weight_kg REAL NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE weights (
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    date TEXT NOT NULL,
                    weight_kg REAL NOT NULL,
                    PRIMARY KEY (user_id, date)
                );
                CREATE TABLE foods (
                    id TEXT PRIMARY KEY,
                    name TEXT UNIQUE NOT NULL,
                    serving TEXT NOT NULL,
                    kcal INTEGER NOT NULL,
                    protein_g REAL NOT NULL,
                    carbs_g REAL NOT NULL,
                    fat_g REAL NOT NULL,
                    diet_tags TEXT NOT NULL
                );
                CREATE TABLE meal_logs (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    date TEXT NOT NULL,
                    slot TEXT NOT NULL,
                    photo_path TEXT,
                    description TEXT NOT NULL,
                    items TEXT NOT NULL,
                    kcal INTEGER NOT NULL,
                    protein_g REAL NOT NULL,
                    carbs_g REAL NOT NULL,
                    fat_g REAL NOT NULL,
                    confirmed INTEGER NOT NULL,
                    created_at TEXT NOT NULL
                );
                """
            )

    def _seed_catalogs(self) -> None:
        with self.connect() as conn:
            for name, muscle, equip, move_type, instr, injury_tags in SEED_EXERCISES:
                conn.execute(
                    """
                    INSERT INTO exercises (id, name, muscle_group, equipment, movement_type, instructions, injury_tags)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(uuid.uuid5(uuid.NAMESPACE_URL, f"exercise:{name}")),
                        name,
                        muscle,
                        equip,
                        move_type,
                        instr,
                        json.dumps(list(injury_tags)),
                    ),
                )

            with FOODS_CSV.open("r", encoding="utf-8") as fh:
                lines = [line for line in fh if line.strip() and not line.lstrip().startswith("#")]
            reader = csv.DictReader(lines)
            for row in reader:
                tags = [t.strip() for t in row["diet_tags"].split("|") if t.strip()]
                conn.execute(
                    """
                    INSERT INTO foods (id, name, serving, kcal, protein_g, carbs_g, fat_g, diet_tags)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(uuid.uuid5(uuid.NAMESPACE_URL, f"food:{row['name']}")),
                        row["name"],
                        row["serving"],
                        int(row["kcal"]),
                        float(row["protein_g"]),
                        float(row["carbs_g"]),
                        float(row["fat_g"]),
                        json.dumps(tags),
                    ),
                )


def _list_exercises(conn: sqlite3.Connection) -> list[ExerciseRecord]:
    rows = conn.execute("SELECT * FROM exercises ORDER BY name").fetchall()
    return [
        ExerciseRecord(
            id=row["id"],
            name=row["name"],
            muscle_group=row["muscle_group"],
            equipment=row["equipment"],
            movement_type=row["movement_type"],
            instructions=row["instructions"],
            injury_tags=tuple(json.loads(row["injury_tags"])),
        )
        for row in rows
    ]


def _load_plan(conn: sqlite3.Connection, plan_id: str) -> PlanResponse:
    p_row = conn.execute("SELECT * FROM plans WHERE id = ?", (plan_id,)).fetchone()
    d_rows = conn.execute(
        "SELECT * FROM plan_days WHERE plan_id = ? ORDER BY weekday",
        (plan_id,),
    ).fetchall()
    days: list[PlanDayResponse] = []
    for d in d_rows:
        ex_rows = conn.execute(
            """
            SELECT pe.*, e.name, e.muscle_group, e.equipment, e.movement_type, e.instructions
            FROM plan_exercises pe
            JOIN exercises e ON e.id = pe.exercise_id
            WHERE pe.plan_day_id = ?
            ORDER BY pe.position
            """,
            (d["id"],),
        ).fetchall()
        exercises = [
            PlanExerciseResponse(
                id=uuid.UUID(ex["id"]),
                exercise_id=uuid.UUID(ex["exercise_id"]),
                name=ex["name"],
                muscle_group=ex["muscle_group"],
                equipment=ex["equipment"],
                movement_type=ex["movement_type"],
                instructions=ex["instructions"],
                sets=ex["sets"],
                rep_min=ex["rep_min"],
                rep_max=ex["rep_max"],
                rest_s=ex["rest_s"],
                position=ex["position"],
            )
            for ex in ex_rows
        ]
        days.append(
            PlanDayResponse(
                id=uuid.UUID(d["id"]),
                weekday=d["weekday"],
                kind=DayKind(d["kind"]),
                exercises=exercises,
            )
        )
    return PlanResponse(
        id=uuid.UUID(p_row["id"]),
        user_id=uuid.UUID(p_row["user_id"]),
        week_start=date.fromisoformat(p_row["week_start"]),
        split=p_row["split"],
        status=p_row["status"],
        days=days,
    )


def _persist_weekly_plan(
    conn: sqlite3.Connection,
    user_id: str,
    weekly_plan: WeeklyPlan,
    week_start: date,
) -> PlanResponse:
    plan_id = str(uuid.uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()
    conn.execute(
        """
        INSERT INTO plans (id, user_id, week_start, split, status, created_at)
        VALUES (?, ?, ?, ?, 'active', ?)
        """,
        (plan_id, user_id, week_start.isoformat(), weekly_plan.split, now_iso),
    )
    for day in weekly_plan.days:
        day_id = str(uuid.uuid4())
        conn.execute(
            "INSERT INTO plan_days (id, plan_id, weekday, kind) VALUES (?, ?, ?, ?)",
            (day_id, plan_id, day.weekday, day.kind),
        )
        for idx, item in enumerate(day.exercises):
            conn.execute(
                """
                INSERT INTO plan_exercises (id, plan_day_id, exercise_id, sets, rep_min, rep_max, rest_s, position)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid.uuid4()),
                    day_id,
                    item.exercise.id,
                    item.sets,
                    item.rep_min,
                    item.rep_max,
                    item.rest_s,
                    idx,
                ),
            )
    return _load_plan(conn, plan_id)


class SqliteProfileRepository:
    """SQLite-backed ProfileRepository for local E2E tests."""

    def __init__(self, db: SqliteE2EDatabase) -> None:
        self._db = db

    def list_exercises(self) -> list[ExerciseRecord]:
        with self._db.connect() as conn:
            return _list_exercises(conn)

    def get_bundle(self, user_id: uuid.UUID) -> ProfileBundleResponse | None:
        uid = str(user_id)
        with self._db.connect() as conn:
            prof = conn.execute("SELECT * FROM profiles WHERE user_id = ?", (uid,)).fetchone()
            targ = conn.execute("SELECT * FROM targets WHERE user_id = ?", (uid,)).fetchone()
            plan_row = conn.execute(
                "SELECT id FROM plans WHERE user_id = ? AND status = 'active' ORDER BY week_start DESC, created_at DESC LIMIT 1",
                (uid,),
            ).fetchone()
            if prof is None or targ is None or plan_row is None:
                return None
            plan = _load_plan(conn, plan_row["id"])
            return ProfileBundleResponse(
                profile=ProfileResponse(
                    user_id=user_id,
                    height_cm=prof["height_cm"],
                    weight_kg=prof["weight_kg"],
                    age=prof["age"],
                    sex=SexType(prof["sex"]),
                    goal=GoalType(prof["goal"]),
                    days_per_week=prof["days_per_week"],
                    equipment=json.loads(prof["equipment"]),
                    injuries=json.loads(prof["injuries"]),
                    diet=DietType(prof["diet"]),
                    experience=ExperienceLevel(prof["experience"]),
                    created_at=datetime.fromisoformat(prof["created_at"]),
                    updated_at=datetime.fromisoformat(prof["updated_at"]),
                ),
                targets=TargetsResponse(
                    user_id=user_id,
                    kcal=targ["kcal"],
                    protein_g=targ["protein_g"],
                    carbs_g=targ["carbs_g"],
                    fat_g=targ["fat_g"],
                    updated_at=datetime.fromisoformat(targ["updated_at"]),
                ),
                plan=plan,
            )

    def create_bundle(
        self,
        user_id: uuid.UUID,
        payload: ProfileCreateRequest,
        targets: EngineTargets,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> ProfileBundleResponse:
        uid = str(user_id)
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._db.connect() as conn:
            conn.execute(
                """
                INSERT INTO profiles (
                    user_id, height_cm, weight_kg, age, sex, goal, days_per_week,
                    equipment, injuries, diet, experience, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    uid,
                    float(payload.height_cm),
                    float(payload.weight_kg),
                    payload.age,
                    payload.sex.value,
                    payload.goal.value,
                    payload.days_per_week,
                    json.dumps(list(payload.equipment)),
                    json.dumps(list(payload.injuries)),
                    payload.diet.value,
                    payload.experience.value,
                    now_iso,
                    now_iso,
                ),
            )
            conn.execute(
                """
                INSERT INTO targets (user_id, kcal, protein_g, carbs_g, fat_g, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    uid,
                    targets.kcal,
                    targets.protein_g,
                    targets.carbs_g,
                    targets.fat_g,
                    now_iso,
                ),
            )
            _persist_weekly_plan(conn, uid, weekly_plan, week_start)
        bundle = self.get_bundle(user_id)
        assert bundle is not None
        return bundle

    def update_bundle(
        self,
        user_id: uuid.UUID,
        updated: ProfileCreateRequest,
        targets: EngineTargets,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> ProfileBundleResponse:
        uid = str(user_id)
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._db.connect() as conn:
            conn.execute(
                """
                UPDATE profiles SET
                    height_cm = ?, weight_kg = ?, age = ?, sex = ?, goal = ?,
                    days_per_week = ?, equipment = ?, injuries = ?, diet = ?,
                    experience = ?, updated_at = ?
                WHERE user_id = ?
                """,
                (
                    float(updated.height_cm),
                    float(updated.weight_kg),
                    updated.age,
                    updated.sex.value,
                    updated.goal.value,
                    updated.days_per_week,
                    json.dumps(list(updated.equipment)),
                    json.dumps(list(updated.injuries)),
                    updated.diet.value,
                    updated.experience.value,
                    now_iso,
                    uid,
                ),
            )
            conn.execute(
                """
                UPDATE targets SET kcal = ?, protein_g = ?, carbs_g = ?, fat_g = ?, updated_at = ?
                WHERE user_id = ?
                """,
                (targets.kcal, targets.protein_g, targets.carbs_g, targets.fat_g, now_iso, uid),
            )
            conn.execute(
                "UPDATE plans SET status = 'archived' WHERE user_id = ? AND week_start = ? AND status = 'active'",
                (uid, week_start.isoformat()),
            )
            _persist_weekly_plan(conn, uid, weekly_plan, week_start)
        bundle = self.get_bundle(user_id)
        assert bundle is not None
        return bundle


class SqliteWorkoutRepository:
    """SQLite-backed WorkoutRepository for local E2E tests."""

    def __init__(self, db: SqliteE2EDatabase) -> None:
        self._db = db

    def get_user_profile_input(self, user_id: uuid.UUID) -> ProfileInput | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM profiles WHERE user_id = ?",
                (str(user_id),),
            ).fetchone()
            if row is None:
                return None
            return ProfileInput(
                goal=row["goal"],
                days_per_week=row["days_per_week"],
                equipment=tuple(json.loads(row["equipment"])),
                injuries=tuple(json.loads(row["injuries"])),
                experience=row["experience"],
            )

    def list_exercises(self) -> list[ExerciseRecord]:
        with self._db.connect() as conn:
            return _list_exercises(conn)

    def get_current_plan(self, user_id: uuid.UUID) -> PlanResponse | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT id FROM plans WHERE user_id = ? AND status = 'active' ORDER BY week_start DESC, created_at DESC LIMIT 1",
                (str(user_id),),
            ).fetchone()
            return _load_plan(conn, row["id"]) if row is not None else None

    def apply_flex(self, user_id: uuid.UUID, day_id: uuid.UUID, other_id: uuid.UUID | None,
                   moves: list[EnginePlanExercise]) -> None:
        with self._db.connect() as conn:
            ids = (str(day_id),str(other_id or day_id))
            rows = conn.execute("""SELECT d.* FROM plan_days d JOIN plans p ON p.id=d.plan_id
                WHERE p.user_id=? AND p.status='active' AND d.id IN (?,?)""",(str(user_id),*ids)).fetchall()
            if len(rows)!=len(set(ids)) or conn.execute("""SELECT 1 FROM workout_logs w JOIN
                plan_exercises e ON e.id=w.plan_exercise_id WHERE e.plan_day_id IN (?,?)""",ids).fetchone():
                raise ValueError("Started sessions cannot be replaced.")
            if other_id:
                conn.execute("""UPDATE plan_exercises SET plan_day_id=CASE WHEN plan_day_id=? THEN ?
                    ELSE ? END WHERE plan_day_id IN (?,?)""",(*ids,ids[0],*ids))
                for a,b in [(0,1),(1,0)]:
                    conn.execute("UPDATE plan_days SET kind=? WHERE id=?",(rows[a]["kind"],rows[b]["id"]))
            else:
                conn.execute("DELETE FROM plan_exercises WHERE plan_day_id=?",(ids[0],))
                if not moves:
                    conn.execute("UPDATE plan_days SET kind='rest' WHERE id=?",(ids[0],))
                for i,x in enumerate(moves):
                    conn.execute("""INSERT INTO plan_exercises
                        (id,plan_day_id,exercise_id,sets,rep_min,rep_max,rest_s,position) VALUES (?,?,?,?,?,?,?,?)""",
                        (str(uuid.uuid4()),ids[0],x.exercise.id,x.sets,x.rep_min,x.rep_max,x.rest_s,i))

    def replace_current_plan(
        self,
        user_id: uuid.UUID,
        weekly_plan: WeeklyPlan,
        week_start: date,
    ) -> PlanResponse:
        uid = str(user_id)
        with self._db.connect() as conn:
            conn.execute(
                "UPDATE plans SET status = 'archived' WHERE user_id = ? AND status = 'active'",
                (uid,),
            )
            return _persist_weekly_plan(conn, uid, weekly_plan, week_start)

    def get_plan_exercise_for_swap(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
    ) -> EnginePlanExercise | None:
        with self._db.connect() as conn:
            row = conn.execute(
                """
                SELECT pe.*, e.name, e.muscle_group, e.equipment, e.movement_type, e.instructions, e.injury_tags
                FROM plan_exercises pe
                JOIN plan_days pd ON pd.id = pe.plan_day_id
                JOIN plans p ON p.id = pd.plan_id
                JOIN exercises e ON e.id = pe.exercise_id
                WHERE pe.id = ? AND p.user_id = ?
                """,
                (str(plan_exercise_id), str(user_id)),
            ).fetchone()
            if row is None:
                return None
            return EnginePlanExercise(
                exercise=ExerciseRecord(
                    id=row["exercise_id"],
                    name=row["name"],
                    muscle_group=row["muscle_group"],
                    equipment=row["equipment"],
                    movement_type=row["movement_type"],
                    instructions=row["instructions"],
                    injury_tags=tuple(json.loads(row["injury_tags"])),
                ),
                sets=row["sets"],
                rep_min=row["rep_min"],
                rep_max=row["rep_max"],
                rest_s=row["rest_s"],
            )

    def update_plan_exercise(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
        new_exercise_id: uuid.UUID,
    ) -> PlanExerciseResponse:
        with self._db.connect() as conn:
            conn.execute(
                "UPDATE plan_exercises SET exercise_id = ? WHERE id = ?",
                (str(new_exercise_id), str(plan_exercise_id)),
            )
            row = conn.execute(
                """
                SELECT pe.*, e.name, e.muscle_group, e.equipment, e.movement_type, e.instructions
                FROM plan_exercises pe
                JOIN plan_days pd ON pd.id = pe.plan_day_id
                JOIN plans p ON p.id = pd.plan_id
                JOIN exercises e ON e.id = pe.exercise_id
                WHERE pe.id = ? AND p.user_id = ?
                """,
                (str(plan_exercise_id), str(user_id)),
            ).fetchone()
            assert row is not None
            return PlanExerciseResponse(
                id=uuid.UUID(row["id"]),
                exercise_id=uuid.UUID(row["exercise_id"]),
                name=row["name"],
                muscle_group=row["muscle_group"],
                equipment=row["equipment"],
                movement_type=row["movement_type"],
                instructions=row["instructions"],
                sets=row["sets"],
                rep_min=row["rep_min"],
                rep_max=row["rep_max"],
                rest_s=row["rest_s"],
                position=row["position"],
            )

    def plan_exercise_exists_for_user(
        self,
        user_id: uuid.UUID,
        plan_exercise_id: uuid.UUID,
    ) -> bool:
        with self._db.connect() as conn:
            row = conn.execute(
                """
                SELECT pe.id FROM plan_exercises pe
                JOIN plan_days pd ON pd.id = pe.plan_day_id
                JOIN plans p ON p.id = pd.plan_id
                WHERE pe.id = ? AND p.user_id = ?
                """,
                (str(plan_exercise_id), str(user_id)),
            ).fetchone()
            return row is not None

    def upsert_workout_log(
        self,
        user_id: uuid.UUID,
        payload: WorkoutLogCreateRequest,
    ) -> WorkoutLogResponse:
        uid = str(user_id)
        pe_id = str(payload.plan_exercise_id)
        day_iso = payload.date.isoformat()
        with self._db.connect() as conn:
            existing = conn.execute(
                "SELECT * FROM workout_logs WHERE user_id = ? AND plan_exercise_id = ? AND date = ? AND set_no = ?",
                (uid, pe_id, day_iso, payload.set_no),
            ).fetchone()
            if existing is not None:
                conn.execute(
                    "UPDATE workout_logs SET set_no = ?, reps = ?, weight_kg = ? WHERE id = ?",
                    (payload.set_no, payload.reps, float(payload.weight_kg), existing["id"]),
                )
                row_id = existing["id"]
                created_at = datetime.fromisoformat(existing["created_at"])
            else:
                row_id = str(uuid.uuid4())
                created_at = datetime.now(timezone.utc)
                conn.execute(
                    """
                    INSERT INTO workout_logs (id, user_id, plan_exercise_id, date, set_no, reps, weight_kg, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        row_id,
                        uid,
                        pe_id,
                        day_iso,
                        payload.set_no,
                        payload.reps,
                        float(payload.weight_kg),
                        created_at.isoformat(),
                    ),
                )
        return WorkoutLogResponse(
            id=uuid.UUID(row_id),
            user_id=user_id,
            plan_exercise_id=payload.plan_exercise_id,
            date=payload.date,
            set_no=payload.set_no,
            reps=payload.reps,
            weight_kg=float(payload.weight_kg),
            created_at=created_at,
        )

    def remove_set(self, user_id: uuid.UUID, log_id: uuid.UUID) -> bool:
        with self._db.connect() as conn:
            result = conn.execute(
                "DELETE FROM workout_logs WHERE id=? AND user_id=?", (str(log_id), str(user_id))
            )
            conn.commit()
            return result.rowcount == 1

    def list_workout_logs(
        self,
        user_id: uuid.UUID,
        date_from: date | None = None,
        date_to: date | None = None,
    ) -> list[WorkoutLogResponse]:
        query = "SELECT w.*, e.exercise_id FROM workout_logs w JOIN plan_exercises e ON w.plan_exercise_id=e.id WHERE w.user_id = ?"
        params: list[object] = [str(user_id)]
        if date_from is not None:
            query += " AND date >= ?"
            params.append(date_from.isoformat())
        if date_to is not None:
            query += " AND date <= ?"
            params.append(date_to.isoformat())
        query += " ORDER BY date ASC, created_at ASC"
        with self._db.connect() as conn:
            rows = conn.execute(query, params).fetchall()
        return [
            WorkoutLogResponse(
                id=uuid.UUID(row["id"]),
                user_id=uuid.UUID(row["user_id"]),
                plan_exercise_id=uuid.UUID(row["plan_exercise_id"]),
                exercise_id=uuid.UUID(row["exercise_id"]),
                date=date.fromisoformat(row["date"]),
                set_no=row["set_no"],
                reps=row["reps"],
                weight_kg=row["weight_kg"],
                created_at=datetime.fromisoformat(row["created_at"]),
            )
            for row in rows
        ]

    def upsert_weight(
        self,
        user_id: uuid.UUID,
        payload: WeightCreateRequest,
    ) -> WeightEntryResponse:
        with self._db.connect() as conn:
            conn.execute(
                """
                INSERT INTO weights (user_id, date, weight_kg) VALUES (?, ?, ?)
                ON CONFLICT(user_id, date) DO UPDATE SET weight_kg = excluded.weight_kg
                """,
                (str(user_id), payload.date.isoformat(), float(payload.weight_kg)),
            )
        return WeightEntryResponse(
            user_id=user_id,
            date=payload.date,
            weight_kg=float(payload.weight_kg),
        )

    def list_weights(self, user_id: uuid.UUID) -> list[WeightEntryResponse]:
        with self._db.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM weights WHERE user_id = ? ORDER BY date ASC",
                (str(user_id),),
            ).fetchall()
        return [
            WeightEntryResponse(
                user_id=uuid.UUID(row["user_id"]),
                date=date.fromisoformat(row["date"]),
                weight_kg=row["weight_kg"],
            )
            for row in rows
        ]

    def list_completed_workout_dates(self, user_id: uuid.UUID) -> set[date]:
        with self._db.connect() as conn:
            rows = conn.execute(
                """SELECT w.date FROM workout_logs w JOIN plan_exercises e ON e.id=w.plan_exercise_id
                   WHERE w.user_id=? AND w.set_no=e.sets GROUP BY w.date,e.plan_day_id
                   HAVING COUNT(DISTINCT e.id)=(SELECT COUNT(*) FROM plan_exercises
                   WHERE plan_day_id=e.plan_day_id)""",
                (str(user_id),),
            ).fetchall()
        return {date.fromisoformat(row["date"]) for row in rows}

    def list_last_logged_weights(
        self,
        user_id: uuid.UUID,
    ) -> list[ExerciseLastWeightResponse]:
        with self._db.connect() as conn:
            rows = conn.execute(
                """
                SELECT e.id, e.name, e.muscle_group, wl.date, wl.reps, wl.weight_kg, pe.rep_min, pe.rep_max, pe.sets
                FROM workout_logs wl
                JOIN plan_exercises pe ON pe.id = wl.plan_exercise_id
                JOIN exercises e ON e.id = pe.exercise_id
                WHERE wl.user_id = ?
                ORDER BY e.id ASC, wl.date DESC, wl.created_at DESC
                """,
                (str(user_id),),
            ).fetchall()
        normalized = [
            (
                uuid.UUID(r["id"]),
                r["name"],
                r["muscle_group"],
                date.fromisoformat(r["date"]),
                r["reps"],
                float(r["weight_kg"]),
                r["rep_min"],
                r["rep_max"],
            )
            for r in rows
        ]
        required = {(uuid.UUID(r["id"]), date.fromisoformat(r["date"])): r["sets"] for r in rows}
        return build_last_logged_weights(normalized, required)


class SqliteMealRepository:
    """SQLite-backed MealRepository for local E2E tests."""

    def __init__(self, db: SqliteE2EDatabase) -> None:
        self._db = db

    def list_foods(self) -> list[FoodCatalogItem]:
        with self._db.connect() as conn:
            rows = conn.execute("SELECT * FROM foods ORDER BY name").fetchall()
        return [self._to_food(row) for row in rows]

    def search_foods(self, query: str, limit: int = 20) -> list[FoodCatalogItem]:
        cleaned = query.strip()
        with self._db.connect() as conn:
            if cleaned:
                rows = conn.execute(
                    "SELECT * FROM foods WHERE lower(name) LIKE ? ORDER BY name LIMIT ?",
                    (f"%{cleaned.lower()}%", limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM foods ORDER BY name LIMIT ?",
                    (limit,),
                ).fetchall()
        return [self._to_food(row) for row in rows]

    def get_foods_by_ids(self, food_ids: list[uuid.UUID]) -> dict[uuid.UUID, FoodCatalogItem]:
        if not food_ids:
            return {}
        placeholders = ",".join("?" for _ in food_ids)
        with self._db.connect() as conn:
            rows = conn.execute(
                f"SELECT * FROM foods WHERE id IN ({placeholders})",
                [str(fid) for fid in food_ids],
            ).fetchall()
        return {uuid.UUID(row["id"]): self._to_food(row) for row in rows}

    def get_user_targets(self, user_id: uuid.UUID) -> TargetsResponse | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM targets WHERE user_id = ?",
                (str(user_id),),
            ).fetchone()
        if row is None:
            return None
        return TargetsResponse(
            user_id=uuid.UUID(row["user_id"]),
            kcal=row["kcal"],
            protein_g=row["protein_g"],
            carbs_g=row["carbs_g"],
            fat_g=row["fat_g"],
            updated_at=datetime.fromisoformat(row["updated_at"]),
        )

    def get_user_diet(self, user_id: uuid.UUID) -> DietType | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT diet FROM profiles WHERE user_id = ?",
                (str(user_id),),
            ).fetchone()
        return DietType(row["diet"]) if row is not None else None

    def list_meals(self, user_id: uuid.UUID, target_date: date) -> list[MealLogResponse]:
        with self._db.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM meal_logs WHERE user_id = ? AND date = ? ORDER BY created_at ASC",
                (str(user_id), target_date.isoformat()),
            ).fetchall()
        return [self._to_meal(row) for row in rows]

    def create_meal(
        self,
        user_id: uuid.UUID,
        target_date: date,
        slot: MealSlot,
        photo_path: str | None,
        description: str,
        items: list[MealLogSavedItem],
        kcal: int,
        protein_g: float,
        carbs_g: float,
        fat_g: float,
        confirmed: bool,
        replace_id: uuid.UUID | None = None,
    ) -> MealLogResponse | None:
        meal_id = str(replace_id or uuid.uuid4())
        created_at = datetime.now(timezone.utc)
        serialized = json.dumps([item.model_dump() for item in items])
        with self._db.connect() as conn:
            if replace_id:
                old = conn.execute("SELECT created_at FROM meal_logs WHERE id=? AND user_id=?", (meal_id, str(user_id))).fetchone()
                if old is None:
                    return None
                created_at = datetime.fromisoformat(old["created_at"])
                conn.execute("DELETE FROM meal_logs WHERE id=? AND user_id=?", (meal_id, str(user_id)))
            conn.execute(
                """
                INSERT INTO meal_logs (
                    id, user_id, date, slot, photo_path, description, items,
                    kcal, protein_g, carbs_g, fat_g, confirmed, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    meal_id,
                    str(user_id),
                    target_date.isoformat(),
                    slot.value,
                    photo_path,
                    description,
                    serialized,
                    kcal,
                    protein_g,
                    carbs_g,
                    fat_g,
                    1 if confirmed else 0,
                    created_at.isoformat(),
                ),
            )
            row = conn.execute("SELECT * FROM meal_logs WHERE id = ?", (meal_id,)).fetchone()
        assert row is not None
        return self._to_meal(row)

    def clear_photo(self, user_id: uuid.UUID, path: str) -> None:
        with self._db.connect() as conn:
            conn.execute("UPDATE meal_logs SET photo_path=NULL WHERE user_id=? AND photo_path=?", (str(user_id),path))
            conn.commit()

    def delete_meal(self, user_id: uuid.UUID, meal_id: uuid.UUID) -> bool:
        with self._db.connect() as conn:
            cur = conn.execute(
                "DELETE FROM meal_logs WHERE id = ? AND user_id = ?",
                (str(meal_id), str(user_id)),
            )
        return cur.rowcount > 0

    @staticmethod
    def _to_food(row: sqlite3.Row) -> FoodCatalogItem:
        return FoodCatalogItem(
            id=uuid.UUID(row["id"]),
            name=row["name"],
            serving=row["serving"],
            kcal=row["kcal"],
            protein_g=row["protein_g"],
            carbs_g=row["carbs_g"],
            fat_g=row["fat_g"],
            diet_tags=tuple(json.loads(row["diet_tags"])),
        )

    @staticmethod
    def _to_meal(row: sqlite3.Row) -> MealLogResponse:
        items = [MealLogSavedItem.model_validate(item) for item in json.loads(row["items"])]
        return MealLogResponse(
            id=uuid.UUID(row["id"]),
            user_id=uuid.UUID(row["user_id"]),
            date=date.fromisoformat(row["date"]),
            slot=MealSlot(row["slot"]),
            photo_path=row["photo_path"],
            description=row["description"],
            items=items,
            kcal=row["kcal"],
            protein_g=row["protein_g"],
            carbs_g=row["carbs_g"],
            fat_g=row["fat_g"],
            confirmed=bool(row["confirmed"]),
            created_at=datetime.fromisoformat(row["created_at"]),
        )


class SqliteAccountRepository:
    """SQLite-backed AccountRepository for local E2E account deletion."""

    def __init__(self, db: SqliteE2EDatabase) -> None:
        self._db = db

    def export_records(self, user_id: uuid.UUID) -> dict[str, list[dict[str, object]]]:
        queries = {
            name: f"SELECT * FROM {name} WHERE user_id = ?"
            for name in ("profiles", "targets", "plans", "workout_logs", "weights", "meal_logs")
        }
        queries["plan_days"] = "SELECT d.* FROM plan_days d JOIN plans p ON p.id=d.plan_id WHERE p.user_id=?"
        queries["plan_exercises"] = (
            "SELECT e.* FROM plan_exercises e JOIN plan_days d ON e.plan_day_id=d.id "
            "JOIN plans p ON p.id=d.plan_id WHERE p.user_id=?"
        )
        with self._db.connect() as conn:
            return {
                name: [dict(row) for row in conn.execute(sql, (str(user_id),))]
                for name, sql in queries.items()
            }

    def list_user_photo_paths(self, user_id: uuid.UUID) -> list[str]:
        with self._db.connect() as conn:
            rows = conn.execute(
                "SELECT photo_path FROM meal_logs WHERE user_id = ? AND photo_path IS NOT NULL",
                (str(user_id),),
            ).fetchall()
        return [row["photo_path"] for row in rows if row["photo_path"]]

    def delete_user_data(self, user_id: uuid.UUID) -> None:
        uid = str(user_id)
        with self._db.connect() as conn:
            conn.execute("DELETE FROM meal_logs WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM workout_logs WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM weights WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM targets WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM plans WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM profiles WHERE user_id = ?", (uid,))
