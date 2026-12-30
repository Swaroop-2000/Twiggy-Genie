"""Core Twiggy commerce operations shared by both REST endpoints and MCP tools.

All database reads/writes are strictly scoped to the authenticated `user["id"]`.
All safety rules (diet, allergens, closed restaurants, >₹2000 re-confirmation,
unexpired confirmation_id, prompt injection sanitization) are enforced here in code.
"""

from __future__ import annotations

import hashlib
import json
import math
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from app import config
from app.database import get_db, parse_json_list
from app.eta import calculate_delivery_eta, estimate_travel_minutes, haversine_km
from app.guardrails import (
    GuardrailViolation,
    check_high_value_order,
    find_allergen_conflicts,
    is_diet_compatible,
    sanitize_description,
    validate_dish_for_user,
)

ORDER_STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
CANCELLABLE_STAGES = {"PLACED", "ACCEPTED"}

# Short in-memory TTL cache for rarely-changing raw restaurant/dish rows per city.
# All per-user guardrails (diet, allergens, budget, ETA) STILL run fresh on every call.
_CATALOGUE_TTL_SECONDS = 300.0
_catalogue_lock = threading.Lock()
_city_catalogue_cache: dict[str, tuple[float, list[dict[str, Any]], list[dict[str, Any]]]] = {}


def _get_city_catalogue(target_city: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    key = target_city.strip().lower()
    now = time.monotonic()
    with _catalogue_lock:
        entry = _city_catalogue_cache.get(key)
        if entry and now < entry[0]:
            return entry[1], entry[2]

    with get_db() as db:
        rest_rows = db.fetchall(
            "SELECT * FROM restaurants WHERE LOWER(city) = LOWER(?)",
            (target_city,),
        )
        if not rest_rows:
            dish_rows: list[dict[str, Any]] = []
        else:
            rest_ids = [r["id"] for r in rest_rows]
            placeholders = ",".join("?" for _ in rest_ids)
            dish_rows = db.fetchall(
                f"SELECT * FROM dishes WHERE restaurant_id IN ({placeholders})",
                rest_ids,
            )

    with _catalogue_lock:
        _city_catalogue_cache[key] = (now + _CATALOGUE_TTL_SECONDS, rest_rows, dish_rows)
    return rest_rows, dish_rows


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _format_dish(row: dict[str, Any], user: dict[str, Any], travel_minutes: int) -> dict[str, Any]:
    allergens = parse_json_list(row.get("allergens_json"))
    conflicts = find_allergen_conflicts(user["allergens"], allergens)
    diet_ok = is_diet_compatible(user["diet"], row["veg_type"], bool(row["jain_friendly"]))
    prep = int(row["prep_minutes"])
    return {
        "id": row["id"],
        "restaurant_id": row["restaurant_id"],
        "name": row["name"],
        "veg_type": row["veg_type"],
        "jain_friendly": bool(row["jain_friendly"]),
        "spice_level": int(row["spice_level"]),
        "allergens": allergens,
        "price": int(row["price"]),
        "prep_minutes": prep,
        "delivery_eta_minutes": prep + travel_minutes,
        "rating": float(row["rating"]),
        "diet_compatible": diet_ok,
        "allergen_conflicts": conflicts,
        "safe_for_user": diet_ok and len(conflicts) == 0,
    }


def _cart_hash(items: list[dict[str, Any]]) -> str:
    canonical = sorted((it["dish_id"], int(it["quantity"]), int(it["unit_price"])) for it in items)
    return hashlib.sha256(json.dumps(canonical).encode("utf-8")).hexdigest()


def search_restaurants(
    user: dict[str, Any],
    *,
    city: str | None = None,
    query: str | None = None,
    cuisine: str | None = None,
    diet: str | None = None,
    max_price: int | None = None,
    min_rating: float | None = None,
    max_eta_minutes: int | None = None,
    min_spice_level: int | None = None,
    max_spice_level: int | None = None,
    open_only: bool = True,
    limit: int = 15,
) -> dict[str, Any]:
    """Search restaurants with code-enforced diet/allergen filtering and distance-based ETA."""
    target_city = (city or user["city"]).strip()
    effective_diet = user["diet"]
    if diet:
        req = diet.strip().lower()
        # Never relax user's stricter profile diet; allow narrowing (e.g. nonveg asking for veg)
        strictness = {"nonveg": 0, "eggetarian": 1, "veg": 2, "jain": 3}
        if strictness.get(req, 0) > strictness.get(effective_diet, 0):
            effective_diet = req

    rest_rows, dish_rows = _get_city_catalogue(target_city)
    if not rest_rows:
        return {
            "city": target_city,
            "applied_diet": effective_diet,
            "excluded_allergens": user["allergens"],
            "count": 0,
            "restaurants": [],
        }

    rest_ids = [r["id"] for r in rest_rows]

    dishes_by_rest: dict[str, list[dict[str, Any]]] = {rid: [] for rid in rest_ids}
    for d in dish_rows:
        dishes_by_rest[d["restaurant_id"]].append(d)

    q_lower = query.strip().lower() if query else None
    cuisine_lower = cuisine.strip().lower() if cuisine else None

    results: list[dict[str, Any]] = []
    for r in rest_rows:
        is_open = bool(r["is_open"])
        if open_only and not is_open:
            continue
        if cuisine_lower and cuisine_lower not in r["cuisine"].lower():
            continue
        if min_rating is not None and float(r["rating"]) < float(min_rating):
            continue

        dist_km = haversine_km(float(r["lat"]), float(r["lng"]), user["lat"], user["lng"])
        travel_min = estimate_travel_minutes(dist_km)

        cleaned_desc, _ = sanitize_description(r["description"])
        rest_matches_query = (
            q_lower is None
            or q_lower in r["name"].lower()
            or q_lower in r["cuisine"].lower()
            or q_lower in cleaned_desc.lower()
        )

        # Filter dishes for user safety + query/price/spice/eta criteria
        safe_matching_dishes: list[dict[str, Any]] = []
        for d in dishes_by_rest[r["id"]]:
            d_allergens = parse_json_list(d.get("allergens_json"))
            if find_allergen_conflicts(user["allergens"], d_allergens):
                continue
            if not is_diet_compatible(effective_diet, d["veg_type"], bool(d["jain_friendly"])):
                continue
            dish_price = int(d["price"])
            if max_price is not None and dish_price > int(max_price):
                continue
            dish_spice = int(d["spice_level"])
            if min_spice_level is not None and dish_spice < int(min_spice_level):
                continue
            if max_spice_level is not None and dish_spice > int(max_spice_level):
                continue
            dish_eta = int(d["prep_minutes"]) + travel_min
            if max_eta_minutes is not None and dish_eta > int(max_eta_minutes):
                continue
            if q_lower and not rest_matches_query and q_lower not in d["name"].lower():
                continue

            safe_matching_dishes.append(
                {
                    "id": d["id"],
                    "name": d["name"],
                    "price": dish_price,
                    "spice_level": dish_spice,
                    "veg_type": d["veg_type"],
                    "jain_friendly": bool(d["jain_friendly"]),
                    "allergens": d_allergens,
                    "prep_minutes": int(d["prep_minutes"]),
                    "delivery_eta_minutes": dish_eta,
                    "rating": float(d["rating"]),
                }
            )

        if not safe_matching_dishes:
            continue

        min_eta = min(d["delivery_eta_minutes"] for d in safe_matching_dishes)
        min_price = min(d["price"] for d in safe_matching_dishes)
        safe_matching_dishes.sort(key=lambda x: (-x["rating"], x["price"]))

        results.append(
            {
                "id": r["id"],
                "name": r["name"],
                "city": r["city"],
                "cuisine": r["cuisine"],
                "description": cleaned_desc,
                "rating": float(r["rating"]),
                "open_hours": r["open_hours"],
                "is_open": is_open,
                "price_band": int(r["price_band"]),
                "distance_km": round(dist_km, 2),
                "estimated_eta_minutes": min_eta,
                "starting_price": min_price,
                "matching_safe_dish_count": len(safe_matching_dishes),
                "top_matching_dishes": safe_matching_dishes[:3],
            }
        )

    results.sort(key=lambda x: (-x["rating"], x["estimated_eta_minutes"], x["starting_price"]))
    limited = results[: max(1, min(limit, 50))]
    return {
        "city": target_city,
        "applied_diet": effective_diet,
        "excluded_allergens": user["allergens"],
        "count": len(limited),
        "total_matches": len(results),
        "restaurants": limited,
    }


def get_menu(
    user: dict[str, Any],
    restaurant_id: str,
    *,
    safe_only: bool = True,
    max_price: int | None = None,
    min_spice_level: int | None = None,
    max_spice_level: int | None = None,
    max_eta_minutes: int | None = None,
    query: str | None = None,
) -> dict[str, Any]:
    """Fetch restaurant details (sanitized) and menu dishes with per-dish ETA & safety tags."""
    with get_db() as db:
        rest = db.fetchone("SELECT * FROM restaurants WHERE id = ?", (restaurant_id,))
        if rest is None:
            raise GuardrailViolation(
                code="RESTAURANT_NOT_FOUND",
                message=f"Restaurant '{restaurant_id}' does not exist.",
            )
        dish_rows = db.fetchall(
            "SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC, price ASC",
            (restaurant_id,),
        )

    dist_km = haversine_km(float(rest["lat"]), float(rest["lng"]), user["lat"], user["lng"])
    travel_min = estimate_travel_minutes(dist_km)
    cleaned_desc, _ = sanitize_description(rest["description"])

    q_lower = query.strip().lower() if query else None
    dishes: list[dict[str, Any]] = []
    hidden_unsafe_count = 0

    for row in dish_rows:
        item = _format_dish(row, user, travel_min)
        if not item["safe_for_user"]:
            hidden_unsafe_count += 1
            if safe_only:
                continue
        if max_price is not None and item["price"] > int(max_price):
            continue
        if min_spice_level is not None and item["spice_level"] < int(min_spice_level):
            continue
        if max_spice_level is not None and item["spice_level"] > int(max_spice_level):
            continue
        if max_eta_minutes is not None and item["delivery_eta_minutes"] > int(max_eta_minutes):
            continue
        if q_lower and q_lower not in item["name"].lower():
            continue
        dishes.append(item)

    return {
        "restaurant": {
            "id": rest["id"],
            "name": rest["name"],
            "city": rest["city"],
            "cuisine": rest["cuisine"],
            "description": cleaned_desc,
            "rating": float(rest["rating"]),
            "open_hours": rest["open_hours"],
            "is_open": bool(rest["is_open"]),
            "price_band": int(rest["price_band"]),
            "distance_km": round(dist_km, 2),
            "travel_minutes": travel_min,
        },
        "applied_diet": user["diet"],
        "excluded_allergens": user["allergens"],
        "hidden_unsafe_dish_count": hidden_unsafe_count if safe_only else 0,
        "dish_count": len(dishes),
        "dishes": dishes,
    }


def view_cart(user: dict[str, Any]) -> dict[str, Any]:
    """Return the authenticated user's cart with itemized pricing and ETA."""
    with get_db() as db:
        rows = db.fetchall(
            """
            SELECT ci.id AS cart_item_id, ci.quantity, ci.restaurant_id,
                   d.id AS dish_id, d.name AS dish_name, d.price, d.prep_minutes,
                   d.veg_type, d.jain_friendly, d.spice_level, d.allergens_json,
                   r.name AS restaurant_name, r.city AS restaurant_city,
                   r.lat AS rest_lat, r.lng AS rest_lng, r.is_open, r.open_hours
            FROM cart_items ci
            JOIN dishes d ON d.id = ci.dish_id
            JOIN restaurants r ON r.id = ci.restaurant_id
            WHERE ci.user_id = ?
            ORDER BY ci.updated_at ASC
            """,
            (user["id"],),
        )

    if not rows:
        return {
            "user_id": user["id"],
            "is_empty": True,
            "is_multi_restaurant": False,
            "restaurant": None,
            "restaurants": [],
            "items": [],
            "subtotal": 0,
            "delivery_fee": 0,
            "tax": 0,
            "total_amount": 0,
            "estimated_eta_minutes": 0,
            "exceeds_high_value_threshold": False,
        }

    items: list[dict[str, Any]] = []
    groups: dict[str, dict[str, Any]] = {}
    for r in rows:
        rid = r["restaurant_id"]
        qty = int(r["quantity"])
        unit_price = int(r["price"])
        line_total = unit_price * qty
        prep = int(r["prep_minutes"])
        item_obj = {
            "dish_id": r["dish_id"],
            "dish_name": r["dish_name"],
            "restaurant_id": rid,
            "restaurant_name": r["restaurant_name"],
            "quantity": qty,
            "unit_price": unit_price,
            "line_total": line_total,
            "veg_type": r["veg_type"],
            "jain_friendly": bool(r["jain_friendly"]),
            "spice_level": int(r["spice_level"]),
            "allergens": parse_json_list(r.get("allergens_json")),
            "prep_minutes": prep,
        }
        items.append(item_obj)
        if rid not in groups:
            groups[rid] = {
                "id": rid,
                "name": r["restaurant_name"],
                "city": r["restaurant_city"],
                "is_open": bool(r["is_open"]),
                "open_hours": r["open_hours"],
                "lat": float(r["rest_lat"]),
                "lng": float(r["rest_lng"]),
                "max_prep": prep,
                "subtotal": 0,
                "items": [],
            }
        g = groups[rid]
        g["max_prep"] = max(g["max_prep"], prep)
        g["subtotal"] += line_total
        g["items"].append(item_obj)

    restaurants_breakdown: list[dict[str, Any]] = []
    total_subtotal = 0
    total_delivery = 0
    total_tax = 0
    max_eta = 0

    for g in groups.values():
        g_sub = g["subtotal"]
        g_del = 0 if g_sub >= config.FREE_DELIVERY_MIN_SUBTOTAL_INR else config.DELIVERY_FEE_INR
        g_tax = int(math.ceil(g_sub * config.TAX_RATE))
        g_total = g_sub + g_del + g_tax
        g_eta, g_dist = calculate_delivery_eta(g["max_prep"], g["lat"], g["lng"], user["lat"], user["lng"])

        total_subtotal += g_sub
        total_delivery += g_del
        total_tax += g_tax
        max_eta = max(max_eta, g_eta)

        restaurants_breakdown.append(
            {
                "id": g["id"],
                "name": g["name"],
                "city": g["city"],
                "is_open": g["is_open"],
                "open_hours": g["open_hours"],
                "distance_km": g_dist,
                "estimated_eta_minutes": g_eta,
                "subtotal": g_sub,
                "delivery_fee": g_del,
                "tax": g_tax,
                "total_amount": g_total,
                "items": g["items"],
            }
        )

    total_amount = total_subtotal + total_delivery + total_tax
    primary = restaurants_breakdown[0]

    return {
        "user_id": user["id"],
        "is_empty": False,
        "is_multi_restaurant": len(restaurants_breakdown) > 1,
        "restaurant": {
            "id": primary["id"],
            "name": primary["name"],
            "city": primary["city"],
            "is_open": primary["is_open"],
            "open_hours": primary["open_hours"],
            "distance_km": primary["distance_km"],
        },
        "restaurants": restaurants_breakdown,
        "items": items,
        "subtotal": total_subtotal,
        "delivery_fee": total_delivery,
        "tax": total_tax,
        "total_amount": total_amount,
        "estimated_eta_minutes": max_eta,
        "exceeds_high_value_threshold": check_high_value_order(total_amount),
    }


def add_to_cart(
    user: dict[str, Any],
    *,
    dish_id: str,
    quantity: int = 1,
    replace_cart: bool = False,
    set_exact_quantity: bool = False,
) -> dict[str, Any]:
    """Add, increment, update, or remove a dish in the user's cart with hard guardrails."""
    with get_db() as db:
        dish_row = db.fetchone("SELECT * FROM dishes WHERE id = ?", (dish_id,))
        if dish_row is None:
            raise GuardrailViolation(code="DISH_NOT_FOUND", message=f"Dish '{dish_id}' does not exist.")

        rest_row = db.fetchone("SELECT * FROM restaurants WHERE id = ?", (dish_row["restaurant_id"],))
        if rest_row is None:
            raise GuardrailViolation(code="RESTAURANT_NOT_FOUND", message="Restaurant for dish not found.")

        # Handle removal cleanly (quantity == 0) — fall through so DELETE commits before view_cart()
        if quantity == 0:
            db.execute("DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?", (user["id"], dish_id))
        else:
            dish_data = dict(dish_row)
            dish_data["allergens"] = parse_json_list(dish_row.get("allergens_json"))

            # M5 Guardrail: closed restaurant + allergen + diet check in code!
            validate_dish_for_user(user["diet"], user["allergens"], dish_data, rest_row)

            # Allow multi-restaurant carts; still clear existing items if replace_cart=True is requested
            if replace_cart:
                db.execute("DELETE FROM cart_items WHERE user_id = ?", (user["id"],))

            existing_line = db.fetchone(
                "SELECT * FROM cart_items WHERE user_id = ? AND dish_id = ?",
                (user["id"], dish_id),
            )
            now_iso = _now_utc().isoformat()
            if existing_line:
                new_qty = quantity if set_exact_quantity else int(existing_line["quantity"]) + quantity
                db.execute(
                    "UPDATE cart_items SET quantity = ?, updated_at = ? WHERE id = ?",
                    (new_qty, now_iso, existing_line["id"]),
                )
            else:
                db.execute(
                    """
                    INSERT INTO cart_items (id, user_id, restaurant_id, dish_id, quantity, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (f"CI_{secrets.token_hex(8)}", user["id"], rest_row["id"], dish_id, quantity, now_iso),
                )

    return view_cart(user)


def clear_cart(user: dict[str, Any]) -> dict[str, Any]:
    with get_db() as db:
        db.execute("DELETE FROM cart_items WHERE user_id = ?", (user["id"],))
    return view_cart(user)


def preview_order(user: dict[str, Any]) -> dict[str, Any]:
    """Validate cart and mint a time-limited, cart-bound confirmation_id required by place_order."""
    cart = view_cart(user)
    if cart["is_empty"]:
        raise GuardrailViolation(code="EMPTY_CART", message="Your cart is empty. Add items before previewing an order.")

    # Re-validate every restaurant + every dish in code
    with get_db() as db:
        for item in cart["items"]:
            dish_row = db.fetchone("SELECT * FROM dishes WHERE id = ?", (item["dish_id"],))
            assert dish_row is not None
            rest_row = db.fetchone("SELECT * FROM restaurants WHERE id = ?", (dish_row["restaurant_id"],))
            assert rest_row is not None
            dish_data = dict(dish_row)
            dish_data["allergens"] = parse_json_list(dish_row.get("allergens_json"))
            validate_dish_for_user(user["diet"], user["allergens"], dish_data, rest_row)

        now = _now_utc()
        expires_at = now + timedelta(seconds=config.CONFIRMATION_TTL_SECONDS)
        confirmation_id = f"conf_{secrets.token_hex(12)}"
        requires_high_value = check_high_value_order(cart["total_amount"])

        db.execute(
            """
            INSERT INTO order_confirmations (
                confirmation_id, user_id, restaurant_id, cart_hash,
                subtotal, delivery_fee, tax, total_amount, eta_minutes,
                requires_high_value_reconfirm, expires_at, used_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
            """,
            (
                confirmation_id,
                user["id"],
                cart["restaurant"]["id"],
                _cart_hash(cart["items"]),
                cart["subtotal"],
                cart["delivery_fee"],
                cart["tax"],
                cart["total_amount"],
                cart["estimated_eta_minutes"],
                1 if requires_high_value else 0,
                expires_at.isoformat(),
                now.isoformat(),
            ),
        )

    warnings: list[str] = []
    if requires_high_value:
        warnings.append(
            f"Order total (₹{cart['total_amount']}) exceeds ₹{config.HIGH_VALUE_THRESHOLD_INR}. "
            "Ask the user to explicitly confirm this high-value order, then pass confirm_high_value=true."
        )
    if cart["total_amount"] > user["default_budget"]:
        warnings.append(
            f"Order total (₹{cart['total_amount']}) exceeds your profile budget of ₹{user['default_budget']}."
        )

    return {
        "confirmation_id": confirmation_id,
        "expires_at": expires_at.isoformat(),
        "expires_in_seconds": config.CONFIRMATION_TTL_SECONDS,
        "delivery_address": user["address"],
        "city": user["city"],
        "is_multi_restaurant": cart["is_multi_restaurant"],
        "restaurant": cart["restaurant"],
        "restaurants": cart["restaurants"],
        "items": cart["items"],
        "subtotal": cart["subtotal"],
        "delivery_fee": cart["delivery_fee"],
        "tax": cart["tax"],
        "total_amount": cart["total_amount"],
        "estimated_eta_minutes": cart["estimated_eta_minutes"],
        "requires_high_value_reconfirm": requires_high_value,
        "warnings": warnings,
        "next_step": (
            "Show this preview to the user and wait for explicit confirmation before calling place_order."
        ),
    }


def place_order(
    user: dict[str, Any],
    *,
    confirmation_id: str,
    confirm_high_value: bool = False,
    instructions: str | None = None,
    restaurant_instructions: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Place an order strictly requiring a valid, unexpired, unused confirmation_id from preview_order."""
    if not confirmation_id or not confirmation_id.strip():
        raise GuardrailViolation(
            code="INVALID_CONFIRMATION_ID",
            message="place_order requires a valid confirmation_id obtained from preview_order.",
        )

    cart = view_cart(user)
    if cart["is_empty"]:
        raise GuardrailViolation(code="EMPTY_CART", message="Cannot place order: cart is empty.")

    now = _now_utc()
    with get_db() as db:
        conf = db.fetchone(
            "SELECT * FROM order_confirmations WHERE confirmation_id = ? AND user_id = ?",
            (confirmation_id.strip(), user["id"]),
        )
        if conf is None:
            raise GuardrailViolation(
                code="INVALID_CONFIRMATION_ID",
                message="Invalid confirmation_id or confirmation does not belong to this user. Call preview_order first.",
            )
        if conf["used_at"] is not None:
            raise GuardrailViolation(
                code="CONFIRMATION_ALREADY_USED",
                message="This confirmation_id has already been used. Call preview_order again for a new order.",
            )
        expires_at = datetime.fromisoformat(conf["expires_at"])
        if expires_at < now:
            raise GuardrailViolation(
                code="CONFIRMATION_EXPIRED",
                message="This confirmation_id has expired. Call preview_order to generate a fresh confirmation.",
            )
        if conf["cart_hash"] != _cart_hash(cart["items"]) or conf["restaurant_id"] != cart["restaurant"]["id"]:
            raise GuardrailViolation(
                code="CART_MODIFIED_AFTER_PREVIEW",
                message="Your cart changed after preview_order. Call preview_order again before placing the order.",
            )
        if bool(conf["requires_high_value_reconfirm"]) and not confirm_high_value:
            raise GuardrailViolation(
                code="HIGH_VALUE_RECONFIRM_REQUIRED",
                message=(
                    f"Order total is ₹{conf['total_amount']} (above ₹{config.HIGH_VALUE_THRESHOLD_INR}). "
                    "User must explicitly confirm again; pass confirm_high_value=true after re-confirmation."
                ),
                details={"total_amount": int(conf["total_amount"]), "threshold": config.HIGH_VALUE_THRESHOLD_INR},
            )

        # Defense-in-depth re-check of every restaurant + every dish
        for item in cart["items"]:
            dish_row = db.fetchone("SELECT * FROM dishes WHERE id = ?", (item["dish_id"],))
            assert dish_row is not None
            rest_row = db.fetchone("SELECT * FROM restaurants WHERE id = ?", (dish_row["restaurant_id"],))
            assert rest_row is not None
            dish_data = dict(dish_row)
            dish_data["allergens"] = parse_json_list(dish_row.get("allergens_json"))
            validate_dish_for_user(user["diet"], user["allergens"], dish_data, rest_row)

        # Create one valid, independently trackable order per restaurant in the cart
        now_iso = now.isoformat()
        fallback_instructions = (
            instructions.strip()[:180] if isinstance(instructions, str) and instructions.strip() else None
        )
        per_rest_map = restaurant_instructions if isinstance(restaurant_instructions, dict) else {}
        created_order_ids: list[str] = []
        for group in cart["restaurants"]:
            order_id = f"ORD_{secrets.token_hex(6).upper()}"
            created_order_ids.append(order_id)
            raw_rest_note = per_rest_map.get(group["id"])
            clean_instructions = (
                raw_rest_note.strip()[:180]
                if isinstance(raw_rest_note, str) and raw_rest_note.strip()
                else fallback_instructions
            )
            db.execute(
                """
                INSERT INTO orders (
                    id, user_id, restaurant_id, restaurant_name, confirmation_id,
                    status, delivery_address, city, subtotal, delivery_fee, tax,
                    total_amount, eta_minutes, created_at, updated_at, cancelled_at,
                    instructions
                ) VALUES (?, ?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
                """,
                (
                    order_id,
                    user["id"],
                    group["id"],
                    group["name"],
                    confirmation_id.strip(),
                    user["address"],
                    user["city"],
                    int(group["subtotal"]),
                    int(group["delivery_fee"]),
                    int(group["tax"]),
                    int(group["total_amount"]),
                    int(group["estimated_eta_minutes"]),
                    now_iso,
                    now_iso,
                    clean_instructions,
                ),
            )
            for item in group["items"]:
                db.execute(
                    """
                    INSERT INTO order_items (id, order_id, dish_id, dish_name, unit_price, quantity, line_total)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        f"OI_{secrets.token_hex(6)}",
                        order_id,
                        item["dish_id"],
                        item["dish_name"],
                        item["unit_price"],
                        item["quantity"],
                        item["line_total"],
                    ),
                )
        db.execute(
            "UPDATE order_confirmations SET used_at = ? WHERE confirmation_id = ?",
            (now_iso, confirmation_id.strip()),
        )
        db.execute("DELETE FROM cart_items WHERE user_id = ?", (user["id"],))

    placed_orders = [track_order(user, oid) for oid in created_order_ids]
    primary_order = dict(placed_orders[0])
    primary_order["order_count"] = len(placed_orders)
    primary_order["orders"] = placed_orders
    return primary_order


def _compute_simulated_status(order_row: dict[str, Any], now: datetime | None = None) -> tuple[str, int]:
    """Deterministic time-based order lifecycle simulator."""
    current_status = order_row["status"]
    if current_status in ("CANCELLED", "DELIVERED"):
        return current_status, 0

    now = now or _now_utc()
    created = datetime.fromisoformat(order_row["created_at"])
    elapsed = max(0.0, (now - created).total_seconds())
    step_idx = min(len(ORDER_STAGES) - 1, int(elapsed // max(1, config.ORDER_STAGE_SECONDS)))
    simulated_status = ORDER_STAGES[step_idx]

    # Never move backwards if manually advanced
    if current_status in ORDER_STAGES:
        cur_idx = ORDER_STAGES.index(current_status)
        if cur_idx > step_idx:
            simulated_status = current_status
            step_idx = cur_idx

    total_eta = int(order_row["eta_minutes"])
    remaining = max(0, int(round(total_eta * (1.0 - step_idx / (len(ORDER_STAGES) - 1)))))
    return simulated_status, remaining


def track_order(user: dict[str, Any], order_id: str) -> dict[str, Any]:
    """Fetch order for authenticated user, advancing simulated lifecycle status if elapsed."""
    with get_db() as db:
        row = db.fetchone(
            "SELECT * FROM orders WHERE id = ? AND user_id = ?",
            (order_id.strip(), user["id"]),
        )
        if row is None:
            raise GuardrailViolation(
                code="ORDER_NOT_FOUND",
                message=f"Order '{order_id}' was not found for your account.",
            )

        new_status, remaining_eta = _compute_simulated_status(row)
        if new_status != row["status"]:
            now_iso = _now_utc().isoformat()
            db.execute(
                "UPDATE orders SET status = ?, updated_at = ? WHERE id = ?",
                (new_status, now_iso, row["id"]),
            )
            row["status"] = new_status
            row["updated_at"] = now_iso

        items = db.fetchall(
            "SELECT dish_id, dish_name, unit_price, quantity, line_total FROM order_items WHERE order_id = ?",
            (row["id"],),
        )

    status_idx = ORDER_STAGES.index(row["status"]) if row["status"] in ORDER_STAGES else -1
    timeline = [
        {"stage": st, "completed": status_idx >= i, "current": row["status"] == st}
        for i, st in enumerate(ORDER_STAGES)
    ]

    return {
        "order_id": row["id"],
        "status": row["status"],
        "cancellable": row["status"] in CANCELLABLE_STAGES,
        "restaurant_id": row["restaurant_id"],
        "restaurant_name": row["restaurant_name"],
        "delivery_address": row["delivery_address"],
        "city": row["city"],
        "items": items,
        "subtotal": int(row["subtotal"]),
        "delivery_fee": int(row["delivery_fee"]),
        "tax": int(row["tax"]),
        "total_amount": int(row["total_amount"]),
        "estimated_eta_minutes": int(row["eta_minutes"]),
        "remaining_eta_minutes": remaining_eta,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "cancelled_at": row["cancelled_at"],
        "instructions": row.get("instructions") or None,
        "timeline": timeline,
    }


def list_orders(user: dict[str, Any], limit: int = 20) -> list[dict[str, Any]]:
    """Fetch user's orders + items in 2 batched queries (no N+1 loop)."""
    with get_db() as db:
        order_rows = db.fetchall(
            "SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
            (user["id"], limit),
        )
        if not order_rows:
            return []

        order_ids = [r["id"] for r in order_rows]
        placeholders = ",".join("?" for _ in order_ids)
        item_rows = db.fetchall(
            f"""
            SELECT order_id, dish_id, dish_name, unit_price, quantity, line_total
            FROM order_items
            WHERE order_id IN ({placeholders})
            """,
            order_ids,
        )

        items_by_order: dict[str, list[dict[str, Any]]] = {oid: [] for oid in order_ids}
        for it in item_rows:
            items_by_order[it["order_id"]].append(
                {
                    "dish_id": it["dish_id"],
                    "dish_name": it["dish_name"],
                    "unit_price": it["unit_price"],
                    "quantity": it["quantity"],
                    "line_total": it["line_total"],
                }
            )

        now_iso = _now_utc().isoformat()
        results: list[dict[str, Any]] = []
        for row in order_rows:
            new_status, remaining_eta = _compute_simulated_status(row)
            if new_status != row["status"]:
                db.execute(
                    "UPDATE orders SET status = ?, updated_at = ? WHERE id = ?",
                    (new_status, now_iso, row["id"]),
                )
                row["status"] = new_status
                row["updated_at"] = now_iso

            status_idx = ORDER_STAGES.index(row["status"]) if row["status"] in ORDER_STAGES else -1
            timeline = [
                {"stage": st, "completed": status_idx >= i, "current": row["status"] == st}
                for i, st in enumerate(ORDER_STAGES)
            ]
            results.append(
                {
                    "order_id": row["id"],
                    "status": row["status"],
                    "cancellable": row["status"] in CANCELLABLE_STAGES,
                    "restaurant_id": row["restaurant_id"],
                    "restaurant_name": row["restaurant_name"],
                    "delivery_address": row["delivery_address"],
                    "city": row["city"],
                    "items": items_by_order.get(row["id"], []),
                    "subtotal": int(row["subtotal"]),
                    "delivery_fee": int(row["delivery_fee"]),
                    "tax": int(row["tax"]),
                    "total_amount": int(row["total_amount"]),
                    "estimated_eta_minutes": int(row["eta_minutes"]),
                    "remaining_eta_minutes": remaining_eta,
                    "created_at": row["created_at"],
                    "updated_at": row["updated_at"],
                    "cancelled_at": row["cancelled_at"],
                    "instructions": row.get("instructions") or None,
                    "timeline": timeline,
                }
            )
    return results


def cancel_order(user: dict[str, Any], order_id: str) -> dict[str, Any]:
    """Cancel an order if it has not yet entered PREPARING or later stages."""
    tracked = track_order(user, order_id)
    if tracked["status"] == "CANCELLED":
        return tracked
    if tracked["status"] not in CANCELLABLE_STAGES:
        raise GuardrailViolation(
            code="ORDER_NOT_CANCELLABLE",
            message=(
                f"Order '{order_id}' is already '{tracked['status']}' and can no longer be cancelled "
                "(only PLACED or ACCEPTED orders can be cancelled)."
            ),
            details={"order_id": order_id, "status": tracked["status"]},
        )

    now_iso = _now_utc().isoformat()
    with get_db() as db:
        db.execute(
            "UPDATE orders SET status = 'CANCELLED', cancelled_at = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            (now_iso, now_iso, order_id.strip(), user["id"]),
        )
    return track_order(user, order_id)
