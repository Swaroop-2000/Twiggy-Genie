"""Per-user cart REST endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from app.auth import get_current_user
from app.schemas import AddToCartRequest
from app.services import commerce

router = APIRouter(prefix="/api/cart", tags=["cart"])


@router.get("")
def get_cart(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return commerce.view_cart(current_user)


@router.post("/items")
def add_item(
    payload: AddToCartRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return commerce.add_to_cart(
        current_user,
        dish_id=payload.dish_id,
        quantity=payload.quantity,
        replace_cart=payload.replace_cart,
        set_exact_quantity=payload.set_exact_quantity,
    )


@router.delete("")
def clear_user_cart(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return commerce.clear_cart(current_user)
