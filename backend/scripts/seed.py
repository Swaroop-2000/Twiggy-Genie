"""Idempotent database seeder for Twiggy restaurants (120) and dishes (3,000)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

# Allow running directly via `python scripts/seed.py`
ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app import config
from app.database import get_db, init_db


def seed_database(data_dir: Path | None = None, database_url: str | None = None, force: bool = False) -> dict[str, int]:
    init_db(database_url)
    src = data_dir or config.DATA_DIR
    rest_path = src / "restaurants.json"
    dish_path = src / "dishes.json"

    if not rest_path.exists() or not dish_path.exists():
        raise FileNotFoundError(f"Expected restaurants.json and dishes.json inside {src}")

    with get_db(database_url) as db:
        existing_r = db.fetchone("SELECT COUNT(*) AS cnt FROM restaurants")
        existing_d = db.fetchone("SELECT COUNT(*) AS cnt FROM dishes")
        if not force and existing_r and existing_d and int(existing_r["cnt"]) > 0 and int(existing_d["cnt"]) > 0:
            return {"restaurants": int(existing_r["cnt"]), "dishes": int(existing_d["cnt"]), "seeded": 0}

        restaurants = json.loads(rest_path.read_text(encoding="utf-8"))
        dishes = json.loads(dish_path.read_text(encoding="utf-8"))

        if force:
            db.execute("DELETE FROM order_items")
            db.execute("DELETE FROM orders")
            db.execute("DELETE FROM order_confirmations")
            db.execute("DELETE FROM cart_items")
            db.execute("DELETE FROM dishes")
            db.execute("DELETE FROM restaurants")

        for r in restaurants:
            db.execute(
                """
                INSERT INTO restaurants (
                    id, name, city, cuisine, description, lat, lng,
                    rating, open_hours, is_open, price_band
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    city = excluded.city,
                    cuisine = excluded.cuisine,
                    description = excluded.description,
                    lat = excluded.lat,
                    lng = excluded.lng,
                    rating = excluded.rating,
                    open_hours = excluded.open_hours,
                    is_open = excluded.is_open,
                    price_band = excluded.price_band
                """,
                (
                    r["id"],
                    r["name"],
                    r["city"],
                    r["cuisine"],
                    r["description"],
                    float(r["lat"]),
                    float(r["lng"]),
                    float(r["rating"]),
                    r["open_hours"],
                    1 if r["is_open"] else 0,
                    int(r["price_band"]),
                ),
            )

        for d in dishes:
            db.execute(
                """
                INSERT INTO dishes (
                    id, restaurant_id, name, veg_type, jain_friendly,
                    spice_level, allergens_json, price, prep_minutes, rating
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    restaurant_id = excluded.restaurant_id,
                    name = excluded.name,
                    veg_type = excluded.veg_type,
                    jain_friendly = excluded.jain_friendly,
                    spice_level = excluded.spice_level,
                    allergens_json = excluded.allergens_json,
                    price = excluded.price,
                    prep_minutes = excluded.prep_minutes,
                    rating = excluded.rating
                """,
                (
                    d["id"],
                    d["restaurant_id"],
                    d["name"],
                    d["veg_type"],
                    1 if d["jain_friendly"] else 0,
                    int(d["spice_level"]),
                    json.dumps([a.strip().lower() for a in d.get("allergens", [])]),
                    int(d["price"]),
                    int(d["prep_minutes"]),
                    float(d["rating"]),
                ),
            )

    return {"restaurants": len(restaurants), "dishes": len(dishes), "seeded": 1}


if __name__ == "__main__":
    force_flag = "--force" in sys.argv
    stats = seed_database(force=force_flag)
    print(f"Twiggy DB ready: {stats}")
