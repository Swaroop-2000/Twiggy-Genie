"""Order preview, placement, tracking, cancellation, and live SSE status stream."""

from __future__ import annotations

import asyncio
import json
from typing import Any, AsyncGenerator

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse

from app.auth import authenticate_bearer_header, get_current_user
from app.database import get_db
from app.schemas import PlaceOrderRequest
from app.services import commerce

router = APIRouter(prefix="/api/orders", tags=["orders"])


@router.post("/preview")
def preview(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return commerce.preview_order(current_user)


@router.post("")
def create_order(
    payload: PlaceOrderRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return commerce.place_order(
        current_user,
        confirmation_id=payload.confirmation_id,
        confirm_high_value=payload.confirm_high_value,
        instructions=payload.instructions,
        restaurant_instructions=payload.restaurant_instructions,
    )


@router.get("")
def get_my_orders(
    limit: int = Query(default=20, ge=1, le=100),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    orders = commerce.list_orders(current_user, limit=limit)
    return {"count": len(orders), "orders": orders}


@router.get("/{order_id}")
def get_order(
    order_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return commerce.track_order(current_user, order_id)


@router.post("/{order_id}/cancel")
def cancel(
    order_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return commerce.cancel_order(current_user, order_id)


@router.delete("/{order_id}")
def delete_past_order(
    order_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Remove a completed (DELIVERED or CANCELLED) order from the user's history."""
    tracked = commerce.track_order(current_user, order_id)
    if tracked["status"] not in ("DELIVERED", "CANCELLED"):
        raise HTTPException(
            status_code=409,
            detail="Only DELIVERED or CANCELLED orders can be removed from history. Cancel active orders first.",
        )
    with get_db() as db:
        db.execute("DELETE FROM order_items WHERE order_id = ?", (tracked["order_id"],))
        db.execute(
            "DELETE FROM orders WHERE id = ? AND user_id = ?",
            (tracked["order_id"], current_user["id"]),
        )
    return {"deleted": True, "order_id": tracked["order_id"]}


@router.get("/{order_id}/stream")
async def stream_order_status(
    order_id: str,
    token: str | None = Query(
        default=None,
        description="Optional bearer token query param for browser EventSource clients.",
    ),
    authorization: str | None = None,
) -> StreamingResponse:
    """Server-Sent Events (SSE) endpoint pushing live order status transitions to React."""
    auth_header = authorization or (f"Bearer {token}" if token else None)
    user = authenticate_bearer_header(auth_header)

    async def event_generator() -> AsyncGenerator[str, None]:
        last_status = None
        for _ in range(120):
            snapshot = commerce.track_order(user, order_id)
            if snapshot["status"] != last_status:
                last_status = snapshot["status"]
                yield f"event: status\ndata: {json.dumps(snapshot)}\n\n"
            if snapshot["status"] in ("DELIVERED", "CANCELLED"):
                break
            await asyncio.sleep(2.0)

    return StreamingResponse(event_generator(), media_type="text/event-stream")
