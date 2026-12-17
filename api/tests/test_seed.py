"""Tests for exercise and food seed datasets and idempotent loaders."""

from decimal import Decimal
import json
import os
from pathlib import Path

from alembic import command
from alembic.config import Config
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError

from db.seed.load_exercises import (
    ALLOWED_EQUIPMENT,
    get_exercises_per_muscle_group,
    load_json_source,
    normalize_equipment,
    parse_exercises_payload,
    upsert_exercises,
)
from db.seed.load_foods import (
    ALLOWED_DIET_TAGS,
    DEFAULT_FOODS_CSV,
    get_foods_per_diet_tag,
    load_foods_csv,
    upsert_foods,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
ALEMBIC_INI = REPO_ROOT / "api" / "alembic.ini"


def test_foods_csv_meets_count_disclaimer_and_required_items() -> None:
    """foods.csv contains >= 60 valid foods, required items, and USDA/IFCT notice."""
    raw_text = DEFAULT_FOODS_CSV.read_text(encoding="utf-8")
    header_comments = "\n".join(
        line for line in raw_text.splitlines()[:5] if line.lstrip().startswith("#")
    )
    assert "USDA FoodData Central" in header_comments
    assert "Indian Food Composition Tables" in header_comments

    rows = load_foods_csv(DEFAULT_FOODS_CSV)
    assert len(rows) >= 60

    names_lower = [row.name.lower() for row in rows]
    assert len(names_lower) == len(set(names_lower))

    required_keywords = [
        "gulab jamun",
        "roti",
        "dal",
        "rajma",
        "paneer",
        "curd",
        "rice",
        "chilla",
        "idli",
        "dosa",
        "poha",
        "eggs",
        "chicken",
        "fish",
        "oats",
        "milk",
        "banana",
    ]
    for keyword in required_keywords:
        assert any(keyword in name for name in names_lower), f"Missing food keyword: {keyword}"

    for row in rows:
        assert row.kcal >= 0
        assert row.protein_g >= Decimal("0")
        assert row.carbs_g >= Decimal("0")
        assert row.fat_g >= Decimal("0")
        assert set(row.diet_tags).issubset(ALLOWED_DIET_TAGS)


def test_exercise_equipment_normalization() -> None:
    """Every free-exercise-db equipment label normalizes into the six allowed buckets."""
    samples: dict[str | None, str] = {
        None: "bodyweight",
        "": "bodyweight",
        "body only": "bodyweight",
        "exercise ball": "bodyweight",
        "medicine ball": "bodyweight",
        "foam roll": "bodyweight",
        "other": "bodyweight",
        "dumbbell": "dumbbell",
        "kettlebells": "dumbbell",
        "barbell": "barbell",
        "e-z curl bar": "barbell",
        "machine": "machine",
        "cable": "cable",
        "bands": "band",
    }
    for raw, expected in samples.items():
        normalized = normalize_equipment(raw)
        assert normalized == expected
        assert normalized in ALLOWED_EQUIPMENT


def test_parse_exercises_payload_and_local_file_loading(tmp_path: Path) -> None:
    """Local JSON loading maps fields and deduplicates repeated exercise names."""
    sample_payload = [
        {
            "name": "Push-Up",
            "primaryMuscles": ["chest"],
            "equipment": "body only",
            "mechanic": "compound",
            "category": "strength",
            "instructions": ["Start in a plank.", "Lower chest and press up."],
        },
        {
            "name": "Push-Up",
            "primaryMuscles": ["chest"],
            "equipment": "body only",
            "mechanic": "compound",
            "category": "strength",
            "instructions": ["Updated instruction."],
        },
        {
            "name": "EZ-Bar Curl",
            "primaryMuscles": ["biceps"],
            "equipment": "e-z curl bar",
            "mechanic": None,
            "category": "strength",
            "instructions": ["Curl bar up under control."],
        },
        {
            "name": "Band Pull Apart",
            "primaryMuscles": ["middle back"],
            "equipment": "bands",
            "mechanic": "isolation",
            "category": "strength",
            "instructions": [],
        },
    ]

    json_file = tmp_path / "exercises.json"
    json_file.write_text(json.dumps(sample_payload), encoding="utf-8")

    loaded = load_json_source(str(json_file))
    rows = parse_exercises_payload(loaded)
    assert len(rows) == 3

    by_name = {row.name: row for row in rows}
    assert by_name["Push-Up"].equipment == "bodyweight"
    assert by_name["Push-Up"].instructions == "Updated instruction."
    assert by_name["EZ-Bar Curl"].equipment == "barbell"
    assert by_name["EZ-Bar Curl"].movement_type == "strength"
    assert by_name["Band Pull Apart"].equipment == "band"
    assert by_name["Band Pull Apart"].muscle_group == "middle_back"


def test_seed_loaders_idempotent_on_postgres(tmp_path: Path) -> None:
    """Running both seed loaders twice leaves no duplicates and populates group counts."""
    db_url = os.getenv("TEST_DATABASE_URL") or None
    if not db_url:
        pytest.skip("TEST_DATABASE_URL is not set; skipping live Postgres seed test")

    engine = create_engine(db_url)
    try:
        with engine.connect() as probe:
            probe.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        engine.dispose()
        pytest.skip(f"Postgres test database is unreachable: {exc}")

    cfg = Config(str(ALEMBIC_INI))
    cfg.set_main_option("script_location", str(REPO_ROOT / "api" / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)
    command.upgrade(cfg, "head")

    sample_exercises = [
        {
            "name": "Barbell Squat",
            "primaryMuscles": ["quadriceps"],
            "equipment": "barbell",
            "mechanic": "compound",
            "instructions": ["Squat with a braced core."],
        },
        {
            "name": "Dumbbell Row",
            "primaryMuscles": ["middle back"],
            "equipment": "dumbbell",
            "mechanic": "compound",
            "instructions": ["Pull dumbbell toward hip."],
        },
    ]
    json_path = tmp_path / "exercises.json"
    json_path.write_text(json.dumps(sample_exercises), encoding="utf-8")

    exercise_rows = parse_exercises_payload(load_json_source(str(json_path)))
    food_rows = load_foods_csv(DEFAULT_FOODS_CSV)

    try:
        with engine.begin() as conn:
            upsert_exercises(conn, exercise_rows)
            upsert_exercises(conn, exercise_rows)
            ex_count = conn.execute(text("SELECT COUNT(*) FROM exercises")).scalar_one()
            ex_groups = get_exercises_per_muscle_group(conn)

            upsert_foods(conn, food_rows)
            upsert_foods(conn, food_rows)
            food_count = conn.execute(text("SELECT COUNT(*) FROM foods")).scalar_one()
            food_tags = dict(get_foods_per_diet_tag(conn))

        assert ex_count >= len(exercise_rows)
        assert len(ex_groups) >= 2
        assert food_count >= len(food_rows)
        assert food_tags["veg"] > 0
        assert food_tags["egg"] > 0
        assert food_tags["any"] >= food_tags["veg"]
    finally:
        engine.dispose()
