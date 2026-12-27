"""Restaurant discovery and menu REST endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query

from app.auth import get_current_user
from app.services import commerce

router = APIRouter(prefix="/api/restaurants", tags=["restaurants"])


@router.get("")
def list_restaurants(
    city: str | None = Query(default=None),
    q: str | None = Query(default=None, alias="q"),
    cuisine: str | None = Query(default=None),
    diet: str | None = Query(default=None),
    max_price: int | None = Query(default=None, ge=1),
    min_rating: float | None = Query(default=None, ge=0.0, le=5.0),
    max_eta_minutes: int | None = Query(default=None, ge=5),
    min_spice_level: int | None = Query(default=None, ge=0, le=5),
    max_spice_level: int | None = Query(default=None, ge=0, le=5),
    open_only: bool = Query(default=True),
    limit: int = Query(default=15, ge=1, le=50),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return commerce.search_restaurants(
        current_user,
        city=city,
        query=q,
        cuisine=cuisine,
        diet=diet,
        max_price=max_price,
        min_rating=min_rating,
        max_eta_minutes=max_eta_minutes,
        min_spice_level=min_spice_level,
        max_spice_level=max_spice_level,
        open_only=open_only,
        limit=limit,
    )


@router.get("/{restaurant_id}/menu")
def fetch_menu(
    restaurant_id: str,
    safe_only: bool = Query(default=True),
    max_price: int | None = Query(default=None, ge=1),
    min_spice_level: int | None = Query(default=None, ge=0, le=5),
    max_spice_level: int | None = Query(default=None, ge=0, le=5),
    max_eta_minutes: int | None = Query(default=None, ge=5),
    q: str | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return commerce.get_menu(
        current_user,
        restaurant_id,
        safe_only=safe_only,
        max_price=max_price,
        min_spice_level=min_spice_level,
        max_spice_level=max_spice_level,
        max_eta_minutes=max_eta_minutes,
        query=q,
    )
