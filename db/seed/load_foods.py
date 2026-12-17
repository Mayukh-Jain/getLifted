"""Idempotent CSV loader for the foods table.

Usage:
    python db/seed/load_foods.py
    python db/seed/load_foods.py --csv db/seed/foods.csv
"""

from __future__ import annotations

import argparse
from collections.abc import Iterable, Sequence
import csv
from dataclasses import dataclass
from decimal import Decimal
import io
import os
from pathlib import Path
import sys

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection

REPO_ROOT = Path(__file__).resolve().parents[2]
API_DIR = REPO_ROOT / "api"
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

DEFAULT_FOODS_CSV = Path(__file__).resolve().parent / "foods.csv"
ALLOWED_DIET_TAGS: frozenset[str] = frozenset({"veg", "egg", "any"})


@dataclass(frozen=True)
class FoodRow:
    """Validated row ready for insertion into the foods table."""

    name: str
    serving: str
    kcal: int
    protein_g: Decimal
    carbs_g: Decimal
    fat_g: Decimal
    diet_tags: list[str]


def parse_diet_tags(raw: str) -> list[str]:
    """Parse pipe- or comma-separated diet tags and validate against allowed values."""
    separator = "|" if "|" in raw else ","
    tags = [part.strip().lower() for part in raw.split(separator) if part.strip()]
    if not tags:
        raise ValueError("diet_tags cannot be empty")
    invalid = [tag for tag in tags if tag not in ALLOWED_DIET_TAGS]
    if invalid:
        raise ValueError(f"Unsupported diet_tags: {invalid}")
    # Preserve order while deduplicating
    return list(dict.fromkeys(tags))


def load_foods_csv(csv_path: Path) -> list[FoodRow]:
    """Read foods.csv (skipping # header comments) and deduplicate by food name."""
    raw_lines = csv_path.read_text(encoding="utf-8").splitlines()
    data_lines = [
        line for line in raw_lines if line.strip() and not line.lstrip().startswith("#")
    ]
    reader = csv.DictReader(io.StringIO("\n".join(data_lines)))

    deduped: dict[str, FoodRow] = {}
    for record in reader:
        name = (record.get("name") or "").strip()
        serving = (record.get("serving") or "").strip()
        if not name or not serving:
            raise ValueError(f"Missing name or serving in row: {record}")

        row = FoodRow(
            name=name,
            serving=serving,
            kcal=int((record.get("kcal") or "0").strip()),
            protein_g=Decimal((record.get("protein_g") or "0").strip()),
            carbs_g=Decimal((record.get("carbs_g") or "0").strip()),
            fat_g=Decimal((record.get("fat_g") or "0").strip()),
            diet_tags=parse_diet_tags(record.get("diet_tags") or ""),
        )
        deduped[row.name.casefold()] = row

    return list(deduped.values())


def upsert_foods(conn: Connection, rows: Iterable[FoodRow]) -> int:
    """Upsert foods idempotently using the unique food name."""
    payload = [
        {
            "name": row.name,
            "serving": row.serving,
            "kcal": row.kcal,
            "protein_g": row.protein_g,
            "carbs_g": row.carbs_g,
            "fat_g": row.fat_g,
            "diet_tags": row.diet_tags,
        }
        for row in rows
    ]
    if not payload:
        return 0

    stmt = text(
        """
        INSERT INTO foods (name, serving, kcal, protein_g, carbs_g, fat_g, diet_tags)
        VALUES (:name, :serving, :kcal, :protein_g, :carbs_g, :fat_g, :diet_tags)
        ON CONFLICT (name) DO UPDATE SET
            serving = EXCLUDED.serving,
            kcal = EXCLUDED.kcal,
            protein_g = EXCLUDED.protein_g,
            carbs_g = EXCLUDED.carbs_g,
            fat_g = EXCLUDED.fat_g,
            diet_tags = EXCLUDED.diet_tags
        """
    )
    conn.execute(stmt, payload)
    return len(payload)


def get_foods_per_diet_tag(conn: Connection) -> list[tuple[str, int]]:
    """Query total seeded foods grouped by each diet tag."""
    rows = conn.execute(
        text(
            """
            SELECT tag, COUNT(*)::int AS total
            FROM foods, unnest(diet_tags) AS tag
            GROUP BY tag
            ORDER BY total DESC, tag ASC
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
    """CLI entrypoint for loading foods.csv."""
    parser = argparse.ArgumentParser(description="Seed the foods table from foods.csv.")
    parser.add_argument(
        "--csv",
        default=str(DEFAULT_FOODS_CSV),
        help="Path to the foods CSV file",
    )
    parser.add_argument(
        "--database-url",
        default=None,
        help="SQLAlchemy database URL (defaults to DATABASE_URL env var or settings)",
    )
    parser.add_argument("--fdc-only", action="store_true", help="Load only FoodData Central rows.")
    args = parser.parse_args(list(argv) if argv is not None else None)

    rows = load_foods_csv(Path(args.csv))
    if args.fdc_only:
        rows = [row for row in rows if "(FDC " in row.name]
    db_url = _resolve_database_url(args.database_url)

    engine = create_engine(db_url)
    try:
        with engine.begin() as conn:
            upserted = upsert_foods(conn, rows)
            counts = get_foods_per_diet_tag(conn)
    finally:
        engine.dispose()

    print(f"Upserted {upserted} foods.")
    print("Foods per diet tag:")
    for tag, count in counts:
        print(f"  {tag}: {count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
