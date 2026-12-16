-- 0001_initial_schema.sql
-- Initial Lifted (getlifted) PostgreSQL schema, enums, indexes, and RLS policies.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Ensure Supabase-compatible auth primitives exist on a fresh plain Postgres DB.
CREATE SCHEMA IF NOT EXISTS auth;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN;
    END IF;
END $$;

DO $$
BEGIN
    IF to_regclass('auth.users') IS NULL THEN
        CREATE TABLE auth.users (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid()
        );
    END IF;
END $$;

DO $$
BEGIN
    IF to_regprocedure('auth.uid()') IS NULL THEN
        CREATE FUNCTION auth.uid() RETURNS uuid
        LANGUAGE sql
        STABLE
        AS $func$
            SELECT COALESCE(
                NULLIF(current_setting('request.jwt.claim.sub', true), ''),
                (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
            )::uuid;
        $func$;
    END IF;
END $$;

-- Domain enums
CREATE TYPE goal_type AS ENUM ('strength', 'ripped', 'stay_fit');
CREATE TYPE sex_type AS ENUM ('female', 'male', 'other');
CREATE TYPE diet_type AS ENUM ('none', 'vegetarian', 'vegan', 'pescatarian', 'keto', 'halal', 'gluten_free');
CREATE TYPE day_kind AS ENUM ('workout', 'rest', 'recovery');

-- 1. User profiles
CREATE TABLE profiles (
    user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    height_cm numeric(5, 2) NOT NULL CHECK (height_cm > 0),
    weight_kg numeric(5, 2) NOT NULL CHECK (weight_kg > 0),
    age smallint NOT NULL CHECK (age BETWEEN 13 AND 120),
    sex sex_type NOT NULL,
    goal goal_type NOT NULL,
    days_per_week smallint NOT NULL CHECK (days_per_week BETWEEN 1 AND 7),
    equipment text[] NOT NULL DEFAULT '{}'::text[],
    injuries text[] NOT NULL DEFAULT '{}'::text[],
    diet diet_type NOT NULL DEFAULT 'none',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Shared exercise catalog (read-only for app users)
CREATE TABLE exercises (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE,
    muscle_group text NOT NULL,
    equipment text NOT NULL,
    movement_type text NOT NULL,
    instructions text NOT NULL
);

-- 3. Weekly plans
CREATE TABLE plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    week_start date NOT NULL,
    split text NOT NULL,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ix_plans_user_id_week_start ON plans (user_id, week_start);

-- 4. Plan days
CREATE TABLE plan_days (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id uuid NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
    weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    kind day_kind NOT NULL,
    UNIQUE (plan_id, weekday)
);

-- 5. Plan exercises
CREATE TABLE plan_exercises (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_day_id uuid NOT NULL REFERENCES plan_days(id) ON DELETE CASCADE,
    exercise_id uuid NOT NULL REFERENCES exercises(id) ON DELETE RESTRICT,
    sets smallint NOT NULL CHECK (sets > 0),
    rep_min smallint NOT NULL CHECK (rep_min > 0),
    rep_max smallint NOT NULL CHECK (rep_max >= rep_min),
    rest_s integer NOT NULL CHECK (rest_s >= 0),
    position smallint NOT NULL CHECK (position >= 0),
    UNIQUE (plan_day_id, position)
);

-- 6. Workout logs
CREATE TABLE workout_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    plan_exercise_id uuid NOT NULL REFERENCES plan_exercises(id) ON DELETE CASCADE,
    date date NOT NULL,
    set_no smallint NOT NULL CHECK (set_no > 0),
    reps smallint NOT NULL CHECK (reps >= 0),
    weight_kg numeric(6, 2) NOT NULL CHECK (weight_kg >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ix_workout_logs_user_id_date ON workout_logs (user_id, date);

-- 7. Shared food nutrition catalog (read-only for app users)
CREATE TABLE foods (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE,
    kcal integer NOT NULL CHECK (kcal >= 0),
    protein_g numeric(6, 2) NOT NULL CHECK (protein_g >= 0),
    carbs_g numeric(6, 2) NOT NULL CHECK (carbs_g >= 0),
    fat_g numeric(6, 2) NOT NULL CHECK (fat_g >= 0),
    diet_tags text[] NOT NULL DEFAULT '{}'::text[],
    serving text NOT NULL
);

-- 8. Meal logs
CREATE TABLE meal_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    date date NOT NULL,
    slot text NOT NULL CHECK (slot IN ('breakfast', 'lunch', 'dinner', 'snack')),
    photo_path text,
    description text NOT NULL DEFAULT '',
    items jsonb NOT NULL DEFAULT '[]'::jsonb,
    kcal integer NOT NULL CHECK (kcal >= 0),
    protein_g numeric(6, 2) NOT NULL CHECK (protein_g >= 0),
    carbs_g numeric(6, 2) NOT NULL CHECK (carbs_g >= 0),
    fat_g numeric(6, 2) NOT NULL CHECK (fat_g >= 0),
    confirmed boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ix_meal_logs_user_id_date ON meal_logs (user_id, date);

-- 9. Daily nutrition targets
CREATE TABLE targets (
    user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    kcal integer NOT NULL CHECK (kcal > 0),
    protein_g numeric(6, 2) NOT NULL CHECK (protein_g >= 0),
    carbs_g numeric(6, 2) NOT NULL CHECK (carbs_g >= 0),
    fat_g numeric(6, 2) NOT NULL CHECK (fat_g >= 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 10. Body weight log
CREATE TABLE weights (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    date date NOT NULL,
    weight_kg numeric(5, 2) NOT NULL CHECK (weight_kg > 0),
    PRIMARY KEY (user_id, date)
);

CREATE INDEX ix_weights_user_id_date ON weights (user_id, date);

-- Privileges
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;

GRANT SELECT ON exercises, foods TO anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON exercises, foods FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    profiles,
    plans,
    plan_days,
    plan_exercises,
    workout_logs,
    meal_logs,
    targets,
    weights
TO authenticated;

-- Row-Level Security
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE exercises ENABLE ROW LEVEL SECURITY;
ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_exercises ENABLE ROW LEVEL SECURITY;
ALTER TABLE workout_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE foods ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE weights ENABLE ROW LEVEL SECURITY;

-- Catalog tables: readable by everyone, writable by no one
CREATE POLICY exercises_select_all ON exercises
    FOR SELECT TO anon, authenticated
    USING (true);

CREATE POLICY foods_select_all ON foods
    FOR SELECT TO anon, authenticated
    USING (true);

-- Direct user-owned tables: CRUD restricted to user_id = auth.uid()
CREATE POLICY profiles_select_own ON profiles
    FOR SELECT TO authenticated
    USING (user_id = auth.uid());
CREATE POLICY profiles_insert_own ON profiles
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());
CREATE POLICY profiles_update_own ON profiles
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());
CREATE POLICY profiles_delete_own ON profiles
    FOR DELETE TO authenticated
    USING (user_id = auth.uid());

CREATE POLICY plans_select_own ON plans
    FOR SELECT TO authenticated
    USING (user_id = auth.uid());
CREATE POLICY plans_insert_own ON plans
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());
CREATE POLICY plans_update_own ON plans
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());
CREATE POLICY plans_delete_own ON plans
    FOR DELETE TO authenticated
    USING (user_id = auth.uid());

CREATE POLICY workout_logs_select_own ON workout_logs
    FOR SELECT TO authenticated
    USING (user_id = auth.uid());
CREATE POLICY workout_logs_insert_own ON workout_logs
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());
CREATE POLICY workout_logs_update_own ON workout_logs
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());
CREATE POLICY workout_logs_delete_own ON workout_logs
    FOR DELETE TO authenticated
    USING (user_id = auth.uid());

CREATE POLICY meal_logs_select_own ON meal_logs
    FOR SELECT TO authenticated
    USING (user_id = auth.uid());
CREATE POLICY meal_logs_insert_own ON meal_logs
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());
CREATE POLICY meal_logs_update_own ON meal_logs
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());
CREATE POLICY meal_logs_delete_own ON meal_logs
    FOR DELETE TO authenticated
    USING (user_id = auth.uid());

CREATE POLICY targets_select_own ON targets
    FOR SELECT TO authenticated
    USING (user_id = auth.uid());
CREATE POLICY targets_insert_own ON targets
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());
CREATE POLICY targets_update_own ON targets
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());
CREATE POLICY targets_delete_own ON targets
    FOR DELETE TO authenticated
    USING (user_id = auth.uid());

CREATE POLICY weights_select_own ON weights
    FOR SELECT TO authenticated
    USING (user_id = auth.uid());
CREATE POLICY weights_insert_own ON weights
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());
CREATE POLICY weights_update_own ON weights
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());
CREATE POLICY weights_delete_own ON weights
    FOR DELETE TO authenticated
    USING (user_id = auth.uid());

-- Child tables owned via plans.user_id = auth.uid()
CREATE POLICY plan_days_select_own ON plan_days
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM plans p
            WHERE p.id = plan_days.plan_id AND p.user_id = auth.uid()
        )
    );
CREATE POLICY plan_days_insert_own ON plan_days
    FOR INSERT TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM plans p
            WHERE p.id = plan_days.plan_id AND p.user_id = auth.uid()
        )
    );
CREATE POLICY plan_days_update_own ON plan_days
    FOR UPDATE TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM plans p
            WHERE p.id = plan_days.plan_id AND p.user_id = auth.uid()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM plans p
            WHERE p.id = plan_days.plan_id AND p.user_id = auth.uid()
        )
    );
CREATE POLICY plan_days_delete_own ON plan_days
    FOR DELETE TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM plans p
            WHERE p.id = plan_days.plan_id AND p.user_id = auth.uid()
        )
    );

CREATE POLICY plan_exercises_select_own ON plan_exercises
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM plan_days pd
            JOIN plans p ON p.id = pd.plan_id
            WHERE pd.id = plan_exercises.plan_day_id AND p.user_id = auth.uid()
        )
    );
CREATE POLICY plan_exercises_insert_own ON plan_exercises
    FOR INSERT TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM plan_days pd
            JOIN plans p ON p.id = pd.plan_id
            WHERE pd.id = plan_exercises.plan_day_id AND p.user_id = auth.uid()
        )
    );
CREATE POLICY plan_exercises_update_own ON plan_exercises
    FOR UPDATE TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM plan_days pd
            JOIN plans p ON p.id = pd.plan_id
            WHERE pd.id = plan_exercises.plan_day_id AND p.user_id = auth.uid()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM plan_days pd
            JOIN plans p ON p.id = pd.plan_id
            WHERE pd.id = plan_exercises.plan_day_id AND p.user_id = auth.uid()
        )
    );
CREATE POLICY plan_exercises_delete_own ON plan_exercises
    FOR DELETE TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM plan_days pd
            JOIN plans p ON p.id = pd.plan_id
            WHERE pd.id = plan_exercises.plan_day_id AND p.user_id = auth.uid()
        )
    );
