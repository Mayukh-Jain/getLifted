-- 0002_align_profile_and_plan_enums.sql
-- Align enum values with the deterministic plan/nutrition engine and add profile experience & exercise injury_tags.

CREATE TYPE goal_type_v2 AS ENUM ('strength', 'ripped', 'fit');
ALTER TABLE profiles
    ALTER COLUMN goal TYPE goal_type_v2
    USING (
        CASE goal::text
            WHEN 'stay_fit' THEN 'fit'
            ELSE goal::text
        END
    )::goal_type_v2;
DROP TYPE goal_type;
ALTER TYPE goal_type_v2 RENAME TO goal_type;

CREATE TYPE diet_type_v2 AS ENUM ('veg', 'egg', 'any');
ALTER TABLE profiles ALTER COLUMN diet DROP DEFAULT;
ALTER TABLE profiles
    ALTER COLUMN diet TYPE diet_type_v2
    USING (
        CASE diet::text
            WHEN 'vegetarian' THEN 'veg'
            WHEN 'vegan' THEN 'veg'
            ELSE 'any'
        END
    )::diet_type_v2;
ALTER TABLE profiles ALTER COLUMN diet SET DEFAULT 'any';
DROP TYPE diet_type;
ALTER TYPE diet_type_v2 RENAME TO diet_type;

CREATE TYPE day_kind_v2 AS ENUM ('full', 'upper', 'lower', 'push', 'pull', 'legs', 'rest');
ALTER TABLE plan_days
    ALTER COLUMN kind TYPE day_kind_v2
    USING (
        CASE kind::text
            WHEN 'workout' THEN 'full'
            WHEN 'recovery' THEN 'rest'
            ELSE kind::text
        END
    )::day_kind_v2;
DROP TYPE day_kind;
ALTER TYPE day_kind_v2 RENAME TO day_kind;

ALTER TABLE profiles
    ADD COLUMN IF NOT EXISTS experience text NOT NULL DEFAULT 'intermediate'
    CHECK (experience IN ('beginner', 'intermediate', 'advanced'));

ALTER TABLE exercises
    ADD COLUMN IF NOT EXISTS injury_tags text[] NOT NULL DEFAULT '{}'::text[];
