"""Read-only Smart Meal Builder router (zero DB schema changes).

Scans all open restaurants and dishes in the authenticated user's city,
enforces diet & allergen guardrails via `app.guardrails`, classifies dishes
into meal courses (main / side / drink / dessert), and returns an optimized
combo strictly under the target budget.
"""

from __future__ import annotations

import re
from collections import defaultdict
from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.auth import get_current_user
from app.database import get_db, parse_json_list
from app.guardrails import find_allergen_conflicts, is_diet_compatible

router = APIRouter(prefix="/api", tags=["meal-builder"])

MealStyle = Literal["balanced", "spicy", "light", "dessert", "max_items"]

_DESSERT_RE = re.compile(
    r"gulab|jamun|halwa|kheer|ice\s*cream|cake|brownie|payasam|laddu|ladoo|"
    r"rasmalai|falooda|sweet|dessert|jalebi|mysore\s*pak|kulfi|pudding|tart|pastry",
    re.IGNORECASE,
)
_DRINK_RE = re.compile(
    r"lassi|chai|tea|coffee|filter\s*coffee|juice|shake|smoothie|soda|"
    r"buttermilk|chaas|mojito|lemonade|cooler|soda|drink|milkshake|thandai",
    re.IGNORECASE,
)
_SIDE_RE = re.compile(
    r"raita|papad|naan|roti|paratha|kulcha|fries|pakora|samosa|kachori|vada|"
    r"bonda|bajji|tikka|kebab|starter|soup|salad|roll|wrap|chaat|pani\s*puri|"
    r"bhel|sev\s*puri|momos|spring\s*roll|garlic\s*bread|chutney|bhaji",
    re.IGNORECASE,
)
_HEALTHY_RE = re.compile(
    r"salad|bowl|grilled|steamed|idli|poha|upma|sprout|quinoa|oat|khichdi|"
    r"dal|sambar|healthy|light|wrap|soup|raita",
    re.IGNORECASE,
)


class MealBuilderRequest(BaseModel):
    budget: int = Field(default=500, ge=50, le=20000)
    style: MealStyle = Field(default="balanced")
    variant: int = Field(default=0, ge=0, le=100)


def _normalize_dish_key(name: str) -> str:
    """Collapse dish variants like 'Masala Dosa (Combo)' so combos don't duplicate."""
    cleaned = re.sub(r"\([^)]*\)", "", name or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip().lower()
    return cleaned


def _classify_course(name: str, cuisine: str) -> str:
    combined = f"{name or ''} {cuisine or ''}"
    if _DRINK_RE.search(name or ""):
        return "drink"
    if _DESSERT_RE.search(name or "") or "dessert" in (cuisine or "").lower():
        return "dessert"
    if _SIDE_RE.search(name or "") or "street food" in (cuisine or "").lower():
        return "side"
    if _HEALTHY_RE.search(combined) and "salad" in (name or "").lower():
        return "side"
    return "main"


def _score_dish(dish: dict[str, Any], style: MealStyle) -> float:
    rating = float(dish["rating"])
    spice = int(dish["spice_level"])
    price = int(dish["price"])
    text = f"{dish['name']} {dish['cuisine']}"
    is_healthy = bool(_HEALTHY_RE.search(text))

    if style == "spicy":
        return rating * 2.4 + spice * 3.2 - price * 0.001
    if style == "light":
        return rating * 2.3 + (5 - spice) * 2.0 + (3.2 if is_healthy else 0.0) - price * 0.001
    if style == "dessert":
        bonus = 2.5 if dish["course"] == "dessert" else 1.2 if dish["course"] == "main" else 0.4
        return rating * 2.2 + bonus
    if style == "max_items":
        return rating * 1.8 - price * 0.018
    # balanced
    return rating * 2.6 + (0.6 if dish["course"] == "main" else 0.35) - price * 0.0005


def _pick_from_pool(
    pool: list[dict[str, Any]],
    *,
    remaining_budget: int,
    used_ids: set[str],
    used_names: set[str],
    prefer_rest_id: str | None = None,
    offset: int = 0,
) -> dict[str, Any] | None:
    candidates = [
        d
        for d in pool
        if d["id"] not in used_ids
        and _normalize_dish_key(d["name"]) not in used_names
        and d["price"] <= remaining_budget
    ]
    if not candidates:
        return None

    if prefer_rest_id:
        same_rest = [d for d in candidates if d["restaurant_id"] == prefer_rest_id]
        if same_rest:
            return same_rest[offset % len(same_rest)]

    return candidates[offset % min(len(candidates), 12)]


def _build_course_combo(
    dishes: list[dict[str, Any]],
    *,
    budget: int,
    style: MealStyle,
    variant: int,
    prefer_rest_id: str | None = None,
) -> list[dict[str, Any]]:
    ranked = sorted(dishes, key=lambda d: _score_dish(d, style), reverse=True)
    by_course: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for d in ranked:
        by_course[d["course"]].append(d)

    chosen: list[dict[str, Any]] = []
    used_ids: set[str] = set()
    used_names: set[str] = set()
    spent = 0

    def add(dish: dict[str, Any] | None) -> bool:
        nonlocal spent
        if dish is None:
            return False
        chosen.append(dish)
        used_ids.add(dish["id"])
        used_names.add(_normalize_dish_key(dish["name"]))
        spent += int(dish["price"])
        return True

    if style == "max_items":
        # Pack maximum distinct high-rated dishes within budget
        cheap_ranked = sorted(dishes, key=lambda d: (int(d["price"]), -float(d["rating"])))
        idx_offset = variant % min(max(len(cheap_ranked), 1), 6)
        window = cheap_ranked[idx_offset:] + cheap_ranked[:idx_offset]
        for d in window:
            if len(chosen) >= 6:
                break
            if d["id"] in used_ids or _normalize_dish_key(d["name"]) in used_names:
                continue
            if spent + int(d["price"]) <= budget:
                add(d)
        return chosen

    # Target course blueprint per style
    blueprints: dict[str, list[str]] = {
        "balanced": ["main", "side", "drink", "dessert"],
        "spicy": ["main", "side", "drink", "main"],
        "light": ["main", "side", "drink"],
        "dessert": ["main", "dessert", "drink", "side"],
    }
    plan = blueprints.get(style, blueprints["balanced"])

    # Slightly bias each shuffle variant to a different top dish
    for step_idx, course in enumerate(plan):
        course_pool = by_course.get(course, [])
        if style == "spicy" and course == "main":
            spicy_mains = [d for d in course_pool if int(d["spice_level"]) >= 3]
            if spicy_mains:
                course_pool = spicy_mains
        elif style == "light" and course == "main":
            mild_mains = [d for d in course_pool if int(d["spice_level"]) <= 2]
            if mild_mains:
                course_pool = mild_mains

        pick = _pick_from_pool(
            course_pool,
            remaining_budget=budget - spent,
            used_ids=used_ids,
            used_names=used_names,
            prefer_rest_id=prefer_rest_id or (chosen[0]["restaurant_id"] if chosen else None),
            offset=(variant if step_idx == 0 else variant // 2),
        )
        add(pick)

    # Top up remaining budget meaningfully from ranked pool (up to 4 items total)
    while len(chosen) < 4 and budget - spent >= 80:
        extra = _pick_from_pool(
            ranked,
            remaining_budget=budget - spent,
            used_ids=used_ids,
            used_names=used_names,
            prefer_rest_id=prefer_rest_id or (chosen[0]["restaurant_id"] if chosen else None),
            offset=0,
        )
        if not add(extra):
            break

    return chosen


def _score_combo(items: list[dict[str, Any]], *, budget: int, style: MealStyle) -> float:
    if not items:
        return -1.0
    subtotal = sum(int(d["price"]) for d in items)
    rest_count = len({d["restaurant_id"] for d in items})
    courses = {d["course"] for d in items}
    avg_rating = sum(float(d["rating"]) for d in items) / len(items)
    utilization = min(1.0, subtotal / max(budget, 1))

    score = avg_rating * 10.0 + utilization * 18.0 + len(courses) * 5.0
    if rest_count == 1:
        score += 12.0  # strongly prefer single-restaurant combos (saves extra delivery fees)
    if style == "dessert" and "dessert" in courses:
        score += 14.0
    if style == "spicy":
        avg_spice = sum(int(d["spice_level"]) for d in items) / len(items)
        score += avg_spice * 4.5
    if style == "max_items":
        score += len(items) * 14.0
    return score


@router.post("/meal-builder")
def build_smart_meal(
    payload: MealBuilderRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Scan all open, safe dishes in the user's city and build the best under-budget combo."""
    user_diet = current_user.get("diet") or "nonveg"
    user_allergens = current_user.get("allergens") or []
    city = current_user.get("city") or "Bengaluru"

    with get_db() as db:
        rows = db.fetchall(
            """
            SELECT d.id, d.restaurant_id, d.name, d.veg_type, d.jain_friendly,
                   d.spice_level, d.allergens_json, d.price, d.prep_minutes, d.rating,
                   r.name AS restaurant_name, r.cuisine, r.rating AS restaurant_rating
            FROM dishes d
            JOIN restaurants r ON r.id = d.restaurant_id
            WHERE LOWER(r.city) = LOWER(?) AND r.is_open = 1
            """,
            (city,),
        )

    scanned_count = len(rows)
    safe_dishes: list[dict[str, Any]] = []
    for r in rows:
        d_allergens = parse_json_list(r.get("allergens_json"))
        if not is_diet_compatible(user_diet, r["veg_type"], bool(r["jain_friendly"])):
            continue
        if find_allergen_conflicts(user_allergens, d_allergens):
            continue
        price = int(r["price"])
        if price <= 0 or price > payload.budget:
            continue
        safe_dishes.append(
            {
                "id": r["id"],
                "restaurant_id": r["restaurant_id"],
                "restaurant_name": r["restaurant_name"],
                "cuisine": r["cuisine"],
                "name": r["name"],
                "veg_type": r["veg_type"],
                "jain_friendly": bool(r["jain_friendly"]),
                "spice_level": int(r["spice_level"]),
                "price": price,
                "prep_minutes": int(r["prep_minutes"]),
                "rating": float(r["rating"]),
                "course": _classify_course(r["name"], r["cuisine"]),
            }
        )

    if not safe_dishes:
        return {
            "items": [],
            "subtotal": 0,
            "budget": payload.budget,
            "remaining": payload.budget,
            "restaurant_count": 0,
            "is_single_restaurant": False,
            "scanned_dishes": scanned_count,
            "safe_dishes": 0,
            "style": payload.style,
            "variant": payload.variant,
        }

    # Evaluate candidate combos: best single-restaurant kits + cross-kitchen mix
    by_rest: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for d in safe_dishes:
        by_rest[d["restaurant_id"]].append(d)

    candidate_combos: list[tuple[float, list[dict[str, Any]]]] = []

    # 1) Single-restaurant combos for top kitchens with >= 2 affordable safe dishes
    top_rests = sorted(
        (items for items in by_rest.values() if len(items) >= 2),
        key=lambda items: (len(items), sum(float(i["rating"]) for i in items) / len(items)),
        reverse=True,
    )[:10]
    for idx, rest_dishes in enumerate(top_rests):
        combo = _build_course_combo(
            rest_dishes,
            budget=payload.budget,
            style=payload.style,
            variant=payload.variant + (idx if payload.variant > 0 else 0),
            prefer_rest_id=rest_dishes[0]["restaurant_id"],
        )
        if combo:
            candidate_combos.append(
                (_score_combo(combo, budget=payload.budget, style=payload.style), combo)
            )

    # 2) Full-city multi-kitchen optimized combo
    city_combo = _build_course_combo(
        safe_dishes,
        budget=payload.budget,
        style=payload.style,
        variant=payload.variant,
    )
    if city_combo:
        candidate_combos.append(
            (_score_combo(city_combo, budget=payload.budget, style=payload.style), city_combo)
        )

    candidate_combos.sort(key=lambda pair: pair[0], reverse=True)
    # Shuffle rotates cleanly through the top scored distinct combos
    pick_idx = payload.variant % len(candidate_combos)
    best_items = candidate_combos[pick_idx][1]

    subtotal = sum(int(d["price"]) for d in best_items)
    rest_count = len({d["restaurant_id"] for d in best_items})
    return {
        "items": best_items,
        "subtotal": subtotal,
        "budget": payload.budget,
        "remaining": max(0, payload.budget - subtotal),
        "restaurant_count": rest_count,
        "is_single_restaurant": rest_count == 1,
        "scanned_dishes": scanned_count,
        "safe_dishes": len(safe_dishes),
        "style": payload.style,
        "variant": payload.variant,
    }
