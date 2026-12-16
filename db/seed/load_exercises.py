"""Idempotent loader for the open free-exercise-db JSON dataset.

Usage:
    python db/seed/load_exercises.py --source path/to/exercises.json
    python db/seed/load_exercises.py --source https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json
"""

from __future__ import annotations

import argparse
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
import json
import os
from pathlib import Path
import sys
from typing import cast
from urllib.request import Request, urlopen

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection

REPO_ROOT = Path(__file__).resolve().parents[2]
API_DIR = REPO_ROOT / "api"
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

DEFAULT_EXERCISE_DB_URL = (
    "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json"
)

ALLOWED_EQUIPMENT: frozenset[str] = frozenset(
    {"bodyweight", "dumbbell", "barbell", "machine", "cable", "band"}
)

_EQUIPMENT_MAP: dict[str, str] = {
    "": "bodyweight",
    "none": "bodyweight",
    "body only": "bodyweight",
    "bodyweight": "bodyweight",
    "other": "bodyweight",
    "exercise ball": "bodyweight",
    "medicine ball": "bodyweight",
    "foam roll": "bodyweight",
    "dumbbell": "dumbbell",
    "dumbbells": "dumbbell",
    "kettlebell": "dumbbell",
    "kettlebells": "dumbbell",
    "barbell": "barbell",
    "e-z curl bar": "barbell",
    "ez curl bar": "barbell",
    "ez-bar": "barbell",
    "machine": "machine",
    "cable": "cable",
    "cables": "cable",
    "band": "band",
    "bands": "band",
    "resistance band": "band",
}


@dataclass(frozen=True)
class ExerciseRow:
    """Normalized row ready for insertion into the exercises table."""

    name: str
    muscle_group: str
    equipment: str
    movement_type: str
    instructions: str


def normalize_equipment(raw: str | None) -> str:
    """Normalize a free-exercise-db equipment label into the six supported categories."""
    cleaned = (raw or "").strip().lower()
    if cleaned in _EQUIPMENT_MAP:
        return _EQUIPMENT_MAP[cleaned]
    if "barbell" in cleaned or "curl bar" in cleaned:
        return "barbell"
    if "dumbbell" in cleaned or "kettlebell" in cleaned:
        return "dumbbell"
    if "cable" in cleaned:
        return "cable"
    if "machine" in cleaned:
        return "machine"
    if "band" in cleaned:
        return "band"
    return "bodyweight"


def _normalize_muscle_group(raw_muscles: object) -> str:
    if isinstance(raw_muscles, list) and raw_muscles:
        first = str(raw_muscles[0]).strip().lower()
        if first:
            return first.replace(" ", "_")
    return "full_body"


def _normalize_movement_type(raw_mechanic: object, raw_category: object) -> str:
    if isinstance(raw_mechanic, str) and raw_mechanic.strip():
        return raw_mechanic.strip().lower()
    if isinstance(raw_category, str) and raw_category.strip():
        return raw_category.strip().lower()
    return "compound"


def _normalize_instructions(raw_instructions: object) -> str:
    if isinstance(raw_instructions, list):
        steps = [str(step).strip() for step in raw_instructions if str(step).strip()]
        return "\n".join(steps) if steps else "Follow controlled form throughout the movement."
    if isinstance(raw_instructions, str) and raw_instructions.strip():
        return raw_instructions.strip()
    return "Follow controlled form throughout the movement."


def map_exercise_record(record: dict[str, object]) -> ExerciseRow | None:
    """Map one free-exercise-db JSON object into an ExerciseRow, or None if invalid."""
    raw_name = record.get("name")
    if not isinstance(raw_name, str) or not raw_name.strip():
        return None
    name = raw_name.strip()

    raw_equipment = record.get("equipment")
    equipment_str = raw_equipment if isinstance(raw_equipment, str) else None

    return ExerciseRow(
        name=name,
        muscle_group=_normalize_muscle_group(record.get("primaryMuscles")),
        equipment=normalize_equipment(equipment_str),
        movement_type=_normalize_movement_type(
            record.get("mechanic"),
            record.get("category"),
        ),
        instructions=_normalize_instructions(record.get("instructions")),
    )


def parse_exercises_payload(payload: object) -> list[ExerciseRow]:
    """Parse JSON payload from free-exercise-db and deduplicate by exercise name."""
    if isinstance(payload, dict) and isinstance(payload.get("exercises"), list):
        raw_items: list[object] = cast(list[object], payload["exercises"])
    elif isinstance(payload, list):
        raw_items = cast(list[object], payload)
    else:
        raise ValueError("Expected a JSON list of exercises or {'exercises': [...]}")

    deduped: dict[str, ExerciseRow] = {}
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        row = map_exercise_record(cast(dict[str, object], item))
        if row is not None:
            deduped[row.name.casefold()] = row

    return list(deduped.values())


def load_json_source(source: str) -> object:
    """Load JSON from a local file path or HTTP(S) URL."""
    if source.startswith(("http://", "https://")):
        req = Request(source, headers={"User-Agent": "getlifted-seed/0.1"})
        with urlopen(req, timeout=30) as resp:
            raw_bytes = resp.read()
        return json.loads(raw_bytes.decode("utf-8"))

    path = Path(source)
    return json.loads(path.read_text(encoding="utf-8"))


def upsert_exercises(conn: Connection, rows: Iterable[ExerciseRow]) -> int:
    """Upsert exercises idempotently using the unique exercise name."""
    payload = [
        {
            "name": row.name,
            "muscle_group": row.muscle_group,
            "equipment": row.equipment,
            "movement_type": row.movement_type,
            "instructions": row.instructions,
        }
        for row in rows
    ]
    if not payload:
        return 0

    stmt = text(
        """
        INSERT INTO exercises (name, muscle_group, equipment, movement_type, instructions)
        VALUES (:name, :muscle_group, :equipment, :movement_type, :instructions)
        ON CONFLICT (name) DO UPDATE SET
            muscle_group = EXCLUDED.muscle_group,
            equipment = EXCLUDED.equipment,
            movement_type = EXCLUDED.movement_type,
            instructions = EXCLUDED.instructions
        """
    )
    conn.execute(stmt, payload)
    return len(payload)


def get_exercises_per_muscle_group(conn: Connection) -> list[tuple[str, int]]:
    """Query total seeded exercises grouped by muscle_group."""
    rows = conn.execute(
        text(
            """
            SELECT muscle_group, COUNT(*)::int AS total
            FROM exercises
            GROUP BY muscle_group
            ORDER BY total DESC, muscle_group ASC
            """
        )
    ).all()
    return [(str(r[0]), int(r[1])) for r in rows]


def _resolve_database_url(cli_url: str | None) -> str:
    if cli_url:
        return cli_url
    env_url = os.getenv("DATABASE_URL")
    if env_url:
        return env_url
    from app.config import get_settings

    return get_settings().database_url


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint for loading exercises from free-exercise-db."""
    parser = argparse.ArgumentParser(
        description="Seed the exercises table from free-exercise-db JSON."
    )
    parser.add_argument(
        "--source",
        default=DEFAULT_EXERCISE_DB_URL,
        help="Local JSON path or download URL for free-exercise-db exercises.json",
    )
    parser.add_argument(
        "--database-url",
        default=None,
        help="SQLAlchemy database URL (defaults to DATABASE_URL env var or settings)",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)

    payload = load_json_source(args.source)
    rows = parse_exercises_payload(payload)
    db_url = _resolve_database_url(args.database_url)

    engine = create_engine(db_url)
    try:
        with engine.begin() as conn:
            upserted = upsert_exercises(conn, rows)
            counts = get_exercises_per_muscle_group(conn)
    finally:
        engine.dispose()

    print(f"Upserted {upserted} exercises.")
    print("Exercises per muscle group:")
    for muscle_group, count in counts:
        print(f"  {muscle_group}: {count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
