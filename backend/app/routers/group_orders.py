"""Shared-link Group Orders router.

Additive-only router enabling friends to join a shared restaurant cart link
(`/?group=GRP-XXXX`), add dishes under their name, see a live per-person bill
split, and let the host import the combined order into their live cart for
normal guarded checkout (`preview_order` -> `place_order`).
"""

from __future__ import annotations

import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel, Field

from app import config
from app.auth import authenticate_bearer_header, get_current_user
from app.database import get_db, parse_json_list
from app.guardrails import find_allergen_conflicts, is_diet_compatible, validate_dish_for_user
from app.services import commerce

router = APIRouter(prefix="/api/group-orders", tags=["group-orders"])

GROUP_ORDER_TTL_MINUTES = 60


def _compute_expiry(created_at_iso: str) -> tuple[str, int, bool]:
    """Compute expiry timestamp, seconds remaining, and expired flag (zero DB schema change)."""
    try:
        created = datetime.fromisoformat(created_at_iso.replace("Z", "+00:00"))
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
    except Exception:
        created = datetime.now(timezone.utc)
    expires = created + timedelta(minutes=GROUP_ORDER_TTL_MINUTES)
    remaining = int((expires - datetime.now(timezone.utc)).total_seconds())
    is_expired = remaining <= 0
    return expires.isoformat(), max(0, remaining), is_expired


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _generate_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    suffix = "".join(secrets.choice(alphabet) for _ in range(4))
    return f"GRP-{suffix}"


def _build_group_snapshot(db: Any, group_row: dict[str, Any], include_menu: bool = True) -> dict[str, Any]:
    items = db.fetchall(
        """
        SELECT gi.id, gi.member_name, gi.user_id, gi.dish_id, gi.dish_name,
               gi.veg_type, gi.unit_price, gi.quantity, gi.note, gi.created_at,
               d.restaurant_id AS restaurant_id,
               r.name AS restaurant_name
        FROM group_order_items gi
        JOIN dishes d ON d.id = gi.dish_id
        JOIN restaurants r ON r.id = d.restaurant_id
        WHERE gi.group_id = ?
        ORDER BY gi.created_at ASC
        """,
        (group_row["id"],),
    )

    subtotal = 0
    members_map: dict[str, dict[str, Any]] = {}
    rest_subtotals: dict[str, int] = {}
    formatted_items: list[dict[str, Any]] = []

    for it in items:
        qty = int(it["quantity"])
        unit = int(it["unit_price"])
        line_total = qty * unit
        subtotal += line_total
        rid = it["restaurant_id"]
        rest_subtotals[rid] = rest_subtotals.get(rid, 0) + line_total
        m_name = it["member_name"]
        if m_name not in members_map:
            members_map[m_name] = {"member_name": m_name, "item_count": 0, "subtotal": 0}
        members_map[m_name]["item_count"] += qty
        members_map[m_name]["subtotal"] += line_total

        formatted_items.append(
            {
                "id": it["id"],
                "member_name": m_name,
                "dish_id": it["dish_id"],
                "dish_name": it["dish_name"],
                "restaurant_id": rid,
                "restaurant_name": it["restaurant_name"],
                "veg_type": it.get("veg_type") or "veg",
                "unit_price": unit,
                "quantity": qty,
                "note": it.get("note") or None,
                "line_total": line_total,
            }
        )

    delivery_fee = 0
    for r_sub in rest_subtotals.values():
        delivery_fee += 0 if r_sub >= config.FREE_DELIVERY_MIN_SUBTOTAL_INR else config.DELIVERY_FEE_INR
    tax = int(round(subtotal * config.TAX_RATE))
    total_amount = subtotal + delivery_fee + tax

    # Fair proportional share of delivery + tax per member
    paid_members = parse_json_list(group_row.get("paid_members_json"))
    paid_set = {m.strip().lower() for m in paid_members}
    members_split: list[dict[str, Any]] = []
    for m in members_map.values():
        share_ratio = (m["subtotal"] / subtotal) if subtotal > 0 else 0
        extra = int(round((delivery_fee + tax) * share_ratio))
        members_split.append(
            {
                **m,
                "estimated_share": m["subtotal"] + extra,
                "is_paid": m["member_name"].strip().lower() in paid_set,
            }
        )
    members_split.sort(key=lambda x: -x["subtotal"])

    # Look up host's safety restrictions so friends only see & add safe dishes
    host_row = db.fetchone(
        "SELECT diet, allergens_json FROM users WHERE id = ?",
        (group_row["host_user_id"],),
    )
    host_diet = (host_row.get("diet") if host_row else None) or "nonveg"
    host_allergens = parse_json_list(host_row.get("allergens_json")) if host_row else []
    hidden_unsafe_count = 0

    restaurants_list: list[dict[str, Any]] = []
    menu_dishes: list[dict[str, Any]] = []
    if include_menu:
        rest_rows = db.fetchall(
            """
            SELECT id, name, city, cuisine, rating, is_open, open_hours
            FROM restaurants
            WHERE LOWER(city) = LOWER(?) AND is_open = 1
            ORDER BY rating DESC, name ASC
            """,
            (group_row["city"],),
        )
        rest_ids = [r["id"] for r in rest_rows]
        safe_count_by_rest: dict[str, int] = {}
        if rest_ids:
            placeholders = ",".join("?" for _ in rest_ids)
            dish_rows = db.fetchall(
                f"""
                SELECT d.id, d.restaurant_id, r.name AS restaurant_name, r.cuisine,
                       d.name, d.veg_type, d.jain_friendly, d.spice_level,
                       d.allergens_json, d.price, d.prep_minutes, d.rating
                FROM dishes d
                JOIN restaurants r ON r.id = d.restaurant_id
                WHERE d.restaurant_id IN ({placeholders})
                ORDER BY d.rating DESC, d.price ASC
                """,
                rest_ids,
            )
            for d in dish_rows:
                d_allergens = parse_json_list(d.get("allergens_json"))
                diet_ok = is_diet_compatible(host_diet, d["veg_type"], bool(d["jain_friendly"]))
                allergen_conflicts = find_allergen_conflicts(host_allergens, d_allergens)
                if not diet_ok or allergen_conflicts:
                    hidden_unsafe_count += 1
                    continue
                safe_count_by_rest[d["restaurant_id"]] = safe_count_by_rest.get(d["restaurant_id"], 0) + 1
                menu_dishes.append(
                    {
                        "id": d["id"],
                        "restaurant_id": d["restaurant_id"],
                        "restaurant_name": d["restaurant_name"],
                        "cuisine": d["cuisine"],
                        "name": d["name"],
                        "veg_type": d["veg_type"],
                        "jain_friendly": bool(d["jain_friendly"]),
                        "spice_level": int(d["spice_level"]),
                        "price": int(d["price"]),
                        "prep_minutes": int(d["prep_minutes"]),
                        "rating": float(d["rating"]),
                    }
                )

        restaurants_list = [
            {
                "id": r["id"],
                "name": r["name"],
                "city": r["city"],
                "cuisine": r["cuisine"],
                "rating": float(r["rating"]),
                "open_hours": r["open_hours"],
                "safe_dish_count": safe_count_by_rest.get(r["id"], 0),
            }
            for r in rest_rows
            if safe_count_by_rest.get(r["id"], 0) > 0
        ]

    expires_at, expires_in_seconds, is_expired = _compute_expiry(group_row["created_at"])
    effective_status = "EXPIRED" if (group_row["status"] == "OPEN" and is_expired) else group_row["status"]

    return {
        "id": group_row["id"],
        "code": group_row["code"],
        "host_user_id": group_row["host_user_id"],
        "host_name": group_row["host_name"],
        "host_diet": host_diet,
        "host_allergens": host_allergens,
        "hidden_unsafe_dish_count": hidden_unsafe_count,
        "restaurant_id": group_row["restaurant_id"],
        "restaurant_name": group_row["restaurant_name"],
        "city": group_row["city"],
        "status": effective_status,
        "is_expired": is_expired,
        "expires_at": expires_at,
        "expires_in_seconds": expires_in_seconds,
        "ttl_minutes": GROUP_ORDER_TTL_MINUTES,
        "created_at": group_row["created_at"],
        "updated_at": group_row["updated_at"],
        "item_count": sum(i["quantity"] for i in formatted_items),
        "subtotal": subtotal,
        "delivery_fee": delivery_fee,
        "tax": tax,
        "total_amount": total_amount,
        "items": formatted_items,
        "members": members_split,
        "paid_members": paid_members,
        "restaurants": restaurants_list,
        "restaurant_count": len(restaurants_list),
        "is_multi_restaurant": len(rest_subtotals) > 1,
        "menu": menu_dishes,
    }


class CreateGroupOrderRequest(BaseModel):
    restaurant_id: str | None = None
    include_cart: bool = True


class GroupItemRequest(BaseModel):
    member_name: str = Field(..., min_length=1, max_length=40)
    dish_id: str = Field(..., min_length=1)
    quantity: int = Field(default=1, ge=0, le=20)
    note: str | None = Field(default=None, max_length=160)
    delta: bool = Field(
        default=False,
        description="If true, adds quantity as a delta to the member's existing dish row.",
    )


@router.get("")
def list_my_group_orders(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    with get_db() as db:
        rows = db.fetchall(
            """
            SELECT * FROM group_orders
            WHERE host_user_id = ?
            ORDER BY updated_at DESC
            LIMIT 10
            """,
            (current_user["id"],),
        )
        groups = [_build_group_snapshot(db, r, include_menu=False) for r in rows]
    return {"groups": groups}


@router.delete("")
def delete_all_my_group_orders(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Delete all group order rooms owned by the authenticated host."""
    with get_db() as db:
        rows = db.fetchall(
            "SELECT id FROM group_orders WHERE host_user_id = ?",
            (current_user["id"],),
        )
        ids = [r["id"] for r in rows]
        if ids:
            placeholders = ",".join("?" for _ in ids)
            db.execute(f"DELETE FROM group_order_items WHERE group_id IN ({placeholders})", ids)
            db.execute("DELETE FROM group_orders WHERE host_user_id = ?", (current_user["id"],))
    return {"deleted_count": len(ids)}


@router.delete("/{code}")
def delete_group_order(
    code: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Delete a single group order room owned by the authenticated host."""
    clean_code = code.strip().upper()
    with get_db() as db:
        row = db.fetchone(
            "SELECT id, host_user_id FROM group_orders WHERE UPPER(code) = ?",
            (clean_code,),
        )
        if row is None:
            raise HTTPException(status_code=404, detail=f"Group order '{clean_code}' not found.")
        if row["host_user_id"] != current_user["id"]:
            raise HTTPException(status_code=403, detail="Only the host can delete this group order.")
        db.execute("DELETE FROM group_order_items WHERE group_id = ?", (row["id"],))
        db.execute("DELETE FROM group_orders WHERE id = ?", (row["id"],))
    return {"deleted": True, "code": clean_code}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_group_order(
    payload: CreateGroupOrderRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    now_iso = _now_iso()
    cart = commerce.view_cart(current_user)
    target_rest_id = payload.restaurant_id or (
        cart["restaurant"]["id"] if not cart["is_empty"] and cart.get("restaurant") else None
    )
    with get_db() as db:
        if target_rest_id:
            rest = db.fetchone("SELECT * FROM restaurants WHERE id = ?", (target_rest_id,))
        else:
            # Allow creating empty multi-restaurant rooms anytime (satisfies FK cleanly with zero schema change)
            rest = db.fetchone(
                "SELECT * FROM restaurants WHERE LOWER(city) = LOWER(?) AND is_open = 1 ORDER BY rating DESC LIMIT 1",
                (current_user["city"],),
            )
            if rest is None:
                rest = db.fetchone("SELECT * FROM restaurants ORDER BY rating DESC LIMIT 1")
        if rest is None:
            raise HTTPException(status_code=404, detail="No restaurants available.")

        group_id = f"grp_{secrets.token_hex(8)}"
        code = _generate_code()
        while db.fetchone("SELECT id FROM group_orders WHERE code = ?", (code,)) is not None:
            code = _generate_code()

        db.execute(
            """
            INSERT INTO group_orders (
                id, code, host_user_id, host_name, restaurant_id, restaurant_name,
                city, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)
            """,
            (
                group_id,
                code,
                current_user["id"],
                current_user["name"],
                rest["id"],
                rest["name"],
                rest["city"],
                now_iso,
                now_iso,
            ),
        )

        # Pre-seed the host's existing cart items if they belong to this same restaurant
        if payload.include_cart and not cart["is_empty"] and cart.get("restaurant", {}).get("id") == rest["id"]:
            for item in cart.get("items", []):
                db.execute(
                    """
                    INSERT INTO group_order_items (
                        id, group_id, member_name, user_id, dish_id, dish_name,
                        veg_type, unit_price, quantity, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        f"gi_{secrets.token_hex(8)}",
                        group_id,
                        current_user["name"],
                        current_user["id"],
                        item["dish_id"],
                        item["dish_name"],
                        item.get("veg_type") or "veg",
                        int(item["unit_price"]),
                        int(item["quantity"]),
                        now_iso,
                    ),
                )

        group_row = db.fetchone("SELECT * FROM group_orders WHERE id = ?", (group_id,))
        assert group_row is not None
        return _build_group_snapshot(db, group_row, include_menu=True)


@router.get("/{code}")
def get_group_order(code: str) -> dict[str, Any]:
    clean_code = code.strip().upper()
    with get_db() as db:
        group_row = db.fetchone("SELECT * FROM group_orders WHERE UPPER(code) = ?", (clean_code,))
        if group_row is None:
            raise HTTPException(status_code=404, detail=f"Group order '{clean_code}' not found.")
        return _build_group_snapshot(db, group_row, include_menu=True)


@router.post("/{code}/items")
def upsert_group_item(code: str, payload: GroupItemRequest) -> dict[str, Any]:
    clean_code = code.strip().upper()
    member_name = payload.member_name.strip()[:40]
    if not member_name:
        raise HTTPException(status_code=422, detail="Please enter your name.")

    now_iso = _now_iso()
    with get_db() as db:
        group_row = db.fetchone("SELECT * FROM group_orders WHERE UPPER(code) = ?", (clean_code,))
        if group_row is None:
            raise HTTPException(status_code=404, detail=f"Group order '{clean_code}' not found.")
        if group_row["status"] != "OPEN":
            raise HTTPException(status_code=409, detail="This group order is locked and no longer accepting edits.")
        _, _, is_expired = _compute_expiry(group_row["created_at"])
        if is_expired:
            raise HTTPException(status_code=410, detail="This group order link has expired.")

        dish = db.fetchone(
            """
            SELECT d.*, r.is_open, r.city, r.name AS rest_name
            FROM dishes d
            JOIN restaurants r ON r.id = d.restaurant_id
            WHERE d.id = ?
            """,
            (payload.dish_id,),
        )
        if dish is None:
            raise HTTPException(status_code=404, detail="Dish not found.")
        if not bool(dish.get("is_open")):
            raise HTTPException(status_code=409, detail="That restaurant is currently closed.")

        # Enforce the host's diet & allergen safety rules in backend code
        if payload.quantity > 0:
            host_row = db.fetchone(
                "SELECT diet, allergens_json FROM users WHERE id = ?",
                (group_row["host_user_id"],),
            )
            host_diet = (host_row.get("diet") if host_row else None) or "nonveg"
            host_allergens = parse_json_list(host_row.get("allergens_json")) if host_row else []
            dish_data = dict(dish)
            dish_data["allergens"] = parse_json_list(dish.get("allergens_json"))
            rest_data = {"id": dish["restaurant_id"], "name": dish["rest_name"], "is_open": dish["is_open"]}
            validate_dish_for_user(host_diet, host_allergens, dish_data, rest_data)

        existing = db.fetchone(
            """
            SELECT * FROM group_order_items
            WHERE group_id = ? AND LOWER(member_name) = LOWER(?) AND dish_id = ?
            """,
            (group_row["id"], member_name, dish["id"]),
        )

        if payload.delta and existing is not None:
            next_qty = int(existing["quantity"]) + int(payload.quantity)
        else:
            next_qty = int(payload.quantity)

        clean_note = payload.note.strip()[:160] if isinstance(payload.note, str) and payload.note.strip() else None

        if next_qty <= 0:
            if existing is not None:
                db.execute("DELETE FROM group_order_items WHERE id = ?", (existing["id"],))
        elif existing is None:
            db.execute(
                """
                INSERT INTO group_order_items (
                    id, group_id, member_name, user_id, dish_id, dish_name,
                    veg_type, unit_price, quantity, note, created_at
                ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f"gi_{secrets.token_hex(8)}",
                    group_row["id"],
                    member_name,
                    dish["id"],
                    dish["name"],
                    dish["veg_type"],
                    int(dish["price"]),
                    next_qty,
                    clean_note,
                    now_iso,
                ),
            )
        else:
            if payload.note is not None:
                db.execute(
                    "UPDATE group_order_items SET quantity = ?, note = ? WHERE id = ?",
                    (next_qty, clean_note, existing["id"]),
                )
            else:
                db.execute(
                    "UPDATE group_order_items SET quantity = ? WHERE id = ?",
                    (next_qty, existing["id"]),
                )

        db.execute("UPDATE group_orders SET updated_at = ? WHERE id = ?", (now_iso, group_row["id"]))
        return _build_group_snapshot(db, group_row, include_menu=True)


@router.delete("/{code}/items/{item_id}")
def delete_group_item(
    code: str,
    item_id: str,
    member_name: str | None = Query(default=None),
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    """Delete a single dish row from a group order (host can remove any; friend can remove their own)."""
    clean_code = code.strip().upper()
    auth_user = None
    if authorization:
        try:
            auth_user = authenticate_bearer_header(authorization)
        except Exception:
            auth_user = None

    with get_db() as db:
        group_row = db.fetchone("SELECT * FROM group_orders WHERE UPPER(code) = ?", (clean_code,))
        if group_row is None:
            raise HTTPException(status_code=404, detail=f"Group order '{clean_code}' not found.")

        item_row = db.fetchone(
            "SELECT * FROM group_order_items WHERE id = ? AND group_id = ?",
            (item_id, group_row["id"]),
        )
        if item_row is None:
            raise HTTPException(status_code=404, detail="Item not found in this group order.")

        is_host = bool(auth_user and auth_user["id"] == group_row["host_user_id"])
        is_owner_member = bool(
            member_name and item_row["member_name"].strip().lower() == member_name.strip().lower()
        )
        if not is_host and not is_owner_member:
            raise HTTPException(status_code=403, detail="You can only remove your own items.")

        db.execute("DELETE FROM group_order_items WHERE id = ?", (item_id,))
        db.execute("UPDATE group_orders SET updated_at = ? WHERE id = ?", (_now_iso(), group_row["id"]))
        return _build_group_snapshot(db, group_row, include_menu=True)


class GroupPaidRequest(BaseModel):
    member_name: str = Field(..., min_length=1, max_length=40)
    is_paid: bool


@router.patch("/{code}/paid")
def update_group_member_paid(
    code: str,
    payload: GroupPaidRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Host marks a participant as Paid or Pending in the group bill split."""
    clean_code = code.strip().upper()
    target = payload.member_name.strip().lower()
    if not target:
        raise HTTPException(status_code=422, detail="Member name is required.")

    with get_db() as db:
        group_row = db.fetchone("SELECT * FROM group_orders WHERE UPPER(code) = ?", (clean_code,))
        if group_row is None:
            raise HTTPException(status_code=404, detail=f"Group order '{clean_code}' not found.")
        if group_row["host_user_id"] != current_user["id"]:
            raise HTTPException(status_code=403, detail="Only the host can update payment status.")

        paid_set = set(parse_json_list(group_row.get("paid_members_json")))
        if payload.is_paid:
            paid_set.add(target)
        else:
            paid_set.discard(target)

        now_iso = _now_iso()
        db.execute(
            "UPDATE group_orders SET paid_members_json = ?, updated_at = ? WHERE id = ?",
            (json.dumps(sorted(paid_set)), now_iso, group_row["id"]),
        )
        updated = db.fetchone("SELECT * FROM group_orders WHERE id = ?", (group_row["id"],))
        assert updated is not None
        return _build_group_snapshot(db, updated, include_menu=True)


@router.post("/{code}/import")
def import_group_to_host_cart(
    code: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Host loads all combined group items into their personal live cart for guarded checkout."""
    clean_code = code.strip().upper()
    now_iso = _now_iso()
    with get_db() as db:
        group_row = db.fetchone("SELECT * FROM group_orders WHERE UPPER(code) = ?", (clean_code,))
        if group_row is None:
            raise HTTPException(status_code=404, detail=f"Group order '{clean_code}' not found.")
        if group_row["host_user_id"] != current_user["id"]:
            raise HTTPException(status_code=403, detail="Only the group order host can load items into checkout.")

        items = db.fetchall(
            """
            SELECT gi.dish_id, gi.quantity, d.restaurant_id
            FROM group_order_items gi
            JOIN dishes d ON d.id = gi.dish_id
            WHERE gi.group_id = ?
            """,
            (group_row["id"],),
        )
        if not items:
            raise HTTPException(status_code=400, detail="This group order has no items yet.")

        # Aggregate duplicate dishes across members while keeping each dish's true restaurant_id
        totals: dict[str, tuple[str, int]] = {}
        for it in items:
            prev_rid, prev_qty = totals.get(it["dish_id"], (it["restaurant_id"], 0))
            totals[it["dish_id"]] = (prev_rid, prev_qty + int(it["quantity"]))

        # Replace host's cart with the combined multi-restaurant group items
        db.execute("DELETE FROM cart_items WHERE user_id = ?", (current_user["id"],))
        for dish_id, (rest_id, qty) in totals.items():
            db.execute(
                """
                INSERT INTO cart_items (id, user_id, restaurant_id, dish_id, quantity, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    f"ci_{secrets.token_hex(8)}",
                    current_user["id"],
                    rest_id,
                    dish_id,
                    qty,
                    now_iso,
                ),
            )
        db.execute(
            "UPDATE group_orders SET status = 'LOCKED', updated_at = ? WHERE id = ?",
            (now_iso, group_row["id"]),
        )

    cart_snapshot = commerce.view_cart(current_user)
    return {"group_code": clean_code, "status": "LOCKED", "cart": cart_snapshot}
