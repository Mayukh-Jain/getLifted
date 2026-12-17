# getLifted PostgreSQL Schema

Source of truth:
- SQL migration: [0001_initial_schema.sql](../db/migrations/0001_initial_schema.sql)
- Alembic revision: [0001_initial_schema.py](../api/alembic/versions/0001_initial_schema.py)
- SQLAlchemy 2 models: [models.py](../api/app/db/models.py)

## Domain Enums

| Enum | Values | Used By |
| --- | --- | --- |
| `goal_type` | `strength`, `ripped`, `stay_fit` | `profiles.goal` |
| `sex_type` | `female`, `male`, `other` | `profiles.sex` |
| `diet_type` | `none`, `vegetarian`, `vegan`, `pescatarian`, `keto`, `halal`, `gluten_free` | `profiles.diet` |
| `day_kind` | `workout`, `rest`, `recovery` | `plan_days.kind` |

## Tables

### User Profile & Targets

- **`profiles`** (`user_id` PK -> `auth.users.id ON DELETE CASCADE`)
  - `height_cm` (`numeric(5,2)` > 0), `weight_kg` (`numeric(5,2)` > 0), `age` (`smallint` 13..120), `sex` (`sex_type`), `goal` (`goal_type`), `days_per_week` (`smallint` 1..7), `equipment` (`text[]`), `injuries` (`text[]`), `diet` (`diet_type`), `created_at`, `updated_at` (`timestamptz`)
- **`targets`** (`user_id` PK -> `auth.users.id ON DELETE CASCADE`)
  - `kcal` (`integer` > 0), `protein_g`, `carbs_g`, `fat_g` (`numeric(6,2)` >= 0), `updated_at` (`timestamptz`)
- **`weights`** (`(user_id, date)` PK, `user_id` -> `auth.users.id ON DELETE CASCADE`)
  - `date` (`date`), `weight_kg` (`numeric(5,2)` > 0)
  - Index: `ix_weights_user_id_date (user_id, date)`

### Workouts & Plans

- **`exercises`** (`id` `uuid` PK)
  - `name` (`text` UNIQUE), `muscle_group` (`text`), `equipment` (`text`), `movement_type` (`text`), `instructions` (`text`)
- **`plans`** (`id` `uuid` PK, `user_id` -> `auth.users.id ON DELETE CASCADE`)
  - `week_start` (`date`), `split` (`text`), `status` (`'active' | 'archived'`), `created_at` (`timestamptz`)
  - Index: `ix_plans_user_id_week_start (user_id, week_start)`
- **`plan_days`** (`id` `uuid` PK, `plan_id` -> `plans.id ON DELETE CASCADE`)
  - `weekday` (`smallint` 0..6), `kind` (`day_kind`), UNIQUE `(plan_id, weekday)`
- **`plan_exercises`** (`id` `uuid` PK, `plan_day_id` -> `plan_days.id ON DELETE CASCADE`, `exercise_id` -> `exercises.id ON DELETE RESTRICT`)
  - `sets` (`smallint`), `rep_min` (`smallint`), `rep_max` (`smallint`), `rest_s` (`integer`), `position` (`smallint`), UNIQUE `(plan_day_id, position)`
- **`workout_logs`** (`id` `uuid` PK, `user_id` -> `auth.users.id ON DELETE CASCADE`, `plan_exercise_id` -> `plan_exercises.id ON DELETE CASCADE`)
  - `date` (`date`), `set_no` (`smallint`), `reps` (`smallint`), `weight_kg` (`numeric(6,2)`), `created_at` (`timestamptz`)
  - Index: `ix_workout_logs_user_id_date (user_id, date)`

### Nutrition & Meal Logs

- **`foods`** (`id` `uuid` PK)
  - `name` (`text` UNIQUE), `kcal` (`integer` >= 0), `protein_g`, `carbs_g`, `fat_g` (`numeric(6,2)` >= 0), `diet_tags` (`text[]`), `serving` (`text`)
- **`meal_logs`** (`id` `uuid` PK, `user_id` -> `auth.users.id ON DELETE CASCADE`)
  - `date` (`date`), `slot` (`'breakfast' | 'lunch' | 'dinner' | 'snack'`), `photo_path` (`text?`), `description` (`text`), `items` (`jsonb`), `kcal` (`integer`), `protein_g`, `carbs_g`, `fat_g` (`numeric(6,2)`), `confirmed` (`boolean`), `created_at` (`timestamptz`)
  - Index: `ix_meal_logs_user_id_date (user_id, date)`

## Row-Level Security (RLS)

RLS is enabled on all 10 tables:

- **`profiles`, `plans`, `workout_logs`, `meal_logs`, `targets`, `weights`**: `SELECT`, `INSERT`, `UPDATE`, `DELETE` are allowed for `authenticated` only when `user_id = auth.uid()`.
- **`plan_days`, `plan_exercises`**: `SELECT`, `INSERT`, `UPDATE`, `DELETE` are allowed for `authenticated` only when the parent `plans` row has `user_id = auth.uid()`.
- **`exercises`, `foods`**: `SELECT` is allowed for `anon` and `authenticated` (`USING (true)`). `INSERT`, `UPDATE`, and `DELETE` are revoked and have no write policies.

## Applying Migrations & Running the RLS Test

```bash
# 1. Apply migrations via Alembic
cd api
DATABASE_URL=postgresql+psycopg2://postgres:postgres@localhost:5432/getlifted alembic upgrade head

# 2. Run all backend tests including the Postgres RLS integration test
TEST_DATABASE_URL=postgresql+psycopg2://postgres:postgres@localhost:5432/getlifted_test pytest
```

## Seeding Exercises & Foods

Both loaders are idempotent (`ON CONFLICT (name) DO UPDATE`) and print group-by counts after loading:

```bash
# Seed exercises from a local free-exercise-db JSON file or URL
python db/seed/load_exercises.py --source path/to/exercises.json

# Seed foods from db/seed/foods.csv
python db/seed/load_foods.py
```
