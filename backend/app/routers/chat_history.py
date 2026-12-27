"""Per-user persistent chat sessions, messages, and thumbs-up/down feedback.

Strictly scoped to the authenticated `current_user["id"]`. Additive-only router
that does not modify any existing commerce, MCP, or guardrail endpoints.
"""

from __future__ import annotations

import json
import secrets
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.auth import get_current_user
from app.database import get_db

router = APIRouter(prefix="/api/chat", tags=["chat-history"])


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_json_loads(raw: Any, fallback: Any) -> Any:
    if raw is None:
        return fallback
    if isinstance(raw, (list, dict)):
        return raw
    try:
        return json.loads(raw)
    except Exception:
        return fallback


class ChatMessageIn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(default="", max_length=20000)
    toolCalls: list[dict[str, Any]] = Field(default_factory=list)
    dishes: list[dict[str, Any]] = Field(default_factory=list)
    isError: bool = False
    createdAt: str | None = None


class UpsertSessionRequest(BaseModel):
    title: str = Field(default="New chat", max_length=120)
    titleEdited: bool = False
    createdAt: str | None = None
    updatedAt: str | None = None
    messages: list[ChatMessageIn] = Field(default_factory=list, max_length=200)


class RenameSessionRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)


class PinSessionRequest(BaseModel):
    isPinned: bool


_PIN_COL_CHECKED = False


def _ensure_pin_column(db: Any) -> None:
    global _PIN_COL_CHECKED
    if _PIN_COL_CHECKED:
        return
    try:
        db.execute("SELECT is_pinned FROM chat_sessions LIMIT 1")
        _PIN_COL_CHECKED = True
        return
    except Exception:
        # In PostgreSQL, a failed SELECT aborts the current transaction until rolled back.
        conn = getattr(db, "_conn", None)
        if conn is not None:
            try:
                conn.rollback()
            except Exception:
                pass
    try:
        db.execute("ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS is_pinned INTEGER DEFAULT 0")
        conn = getattr(db, "_conn", None)
        if conn is not None:
            conn.commit()
    except Exception:
        conn = getattr(db, "_conn", None)
        if conn is not None:
            try:
                conn.rollback()
            except Exception:
                pass
        try:
            db.execute("ALTER TABLE chat_sessions ADD COLUMN is_pinned INTEGER DEFAULT 0")
            if conn is not None:
                conn.commit()
        except Exception:
            if conn is not None:
                try:
                    conn.rollback()
                except Exception:
                    pass
    _PIN_COL_CHECKED = True


class FeedbackRequest(BaseModel):
    message_key: str = Field(..., min_length=1, max_length=240)
    session_id: str | None = Field(default=None, max_length=120)
    rating: Literal["up", "down"] | None = None
    snippet: str = Field(default="", max_length=300)


@router.get("/sessions")
def list_chat_sessions(
    limit: int = 30,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    safe_limit = max(1, min(limit, 100))
    with get_db() as db:
        _ensure_pin_column(db)
        sessions = db.fetchall(
            """
            SELECT id, title, title_edited, COALESCE(is_pinned, 0) AS is_pinned, created_at, updated_at
            FROM chat_sessions
            WHERE user_id = ?
            ORDER BY COALESCE(is_pinned, 0) DESC, updated_at DESC
            LIMIT ?
            """,
            (current_user["id"], safe_limit),
        )
        if not sessions:
            return {"sessions": []}

        session_ids = [s["id"] for s in sessions]
        placeholders = ",".join("?" for _ in session_ids)
        msg_rows = db.fetchall(
            f"""
            SELECT session_id, seq, role, content, tool_calls_json, dishes_json, is_error, created_at
            FROM chat_messages
            WHERE user_id = ? AND session_id IN ({placeholders})
            ORDER BY seq ASC
            """,
            [current_user["id"], *session_ids],
        )

    msgs_by_session: dict[str, list[dict[str, Any]]] = {sid: [] for sid in session_ids}
    for m in msg_rows:
        msgs_by_session[m["session_id"]].append(
            {
                "role": m["role"],
                "content": m["content"],
                "toolCalls": _safe_json_loads(m.get("tool_calls_json"), []),
                "dishes": _safe_json_loads(m.get("dishes_json"), []),
                "isError": bool(m.get("is_error")),
                "createdAt": m["created_at"],
            }
        )

    result = [
        {
            "id": s["id"],
            "title": s["title"],
            "titleEdited": bool(s["title_edited"]),
            "isPinned": bool(s.get("is_pinned")),
            "createdAt": s["created_at"],
            "updatedAt": s["updated_at"],
            "messages": msgs_by_session.get(s["id"], []),
        }
        for s in sessions
    ]
    return {"sessions": result}


@router.put("/sessions/{session_id}")
def upsert_chat_session(
    session_id: str,
    payload: UpsertSessionRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    now_iso = _now_iso()
    created_at = payload.createdAt or now_iso
    updated_at = payload.updatedAt or now_iso
    title = payload.title.strip()[:120] or "New chat"

    with get_db() as db:
        existing = db.fetchone(
            "SELECT id, user_id FROM chat_sessions WHERE id = ?",
            (session_id,),
        )
        if existing is not None and existing["user_id"] != current_user["id"]:
            raise HTTPException(status_code=403, detail="Cannot modify another user's chat session.")

        if existing is None:
            db.execute(
                """
                INSERT INTO chat_sessions (id, user_id, title, title_edited, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (session_id, current_user["id"], title, int(payload.titleEdited), created_at, updated_at),
            )
        else:
            db.execute(
                """
                UPDATE chat_sessions
                SET title = ?, title_edited = ?, updated_at = ?
                WHERE id = ? AND user_id = ?
                """,
                (title, int(payload.titleEdited), updated_at, session_id, current_user["id"]),
            )

        # Replace message snapshot cleanly so edits/regenerations/turn-deletes stay in sync
        db.execute(
            "DELETE FROM chat_messages WHERE session_id = ? AND user_id = ?",
            (session_id, current_user["id"]),
        )
        for seq, msg in enumerate(payload.messages):
            db.execute(
                """
                INSERT INTO chat_messages (
                    id, session_id, user_id, seq, role, content,
                    tool_calls_json, dishes_json, is_error, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f"cm_{secrets.token_hex(8)}",
                    session_id,
                    current_user["id"],
                    seq,
                    msg.role,
                    msg.content,
                    json.dumps(msg.toolCalls, ensure_ascii=False),
                    json.dumps(msg.dishes, ensure_ascii=False),
                    int(msg.isError),
                    msg.createdAt or now_iso,
                ),
            )

    return {"id": session_id, "title": title, "updatedAt": updated_at}


@router.patch("/sessions/{session_id}")
def rename_chat_session(
    session_id: str,
    payload: RenameSessionRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    title = payload.title.strip()[:120]
    if not title:
        raise HTTPException(status_code=422, detail="Chat title cannot be empty.")
    now_iso = _now_iso()
    with get_db() as db:
        existing = db.fetchone(
            "SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?",
            (session_id, current_user["id"]),
        )
        if existing is None:
            raise HTTPException(status_code=404, detail="Chat session not found.")
        db.execute(
            "UPDATE chat_sessions SET title = ?, title_edited = 1, updated_at = ? WHERE id = ? AND user_id = ?",
            (title, now_iso, session_id, current_user["id"]),
        )
    return {"id": session_id, "title": title, "titleEdited": True, "updatedAt": now_iso}


@router.patch("/sessions/{session_id}/pin")
def set_chat_session_pin(
    session_id: str,
    payload: PinSessionRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    with get_db() as db:
        _ensure_pin_column(db)
        existing = db.fetchone(
            "SELECT id FROM chat_sessions WHERE id = ? AND user_id = ?",
            (session_id, current_user["id"]),
        )
        if existing is None:
            raise HTTPException(status_code=404, detail="Chat session not found.")
        pin_val = 1 if payload.isPinned else 0
        db.execute(
            "UPDATE chat_sessions SET is_pinned = ? WHERE id = ? AND user_id = ?",
            (pin_val, session_id, current_user["id"]),
        )
    return {"id": session_id, "isPinned": bool(payload.isPinned)}


@router.delete("/sessions/{session_id}")
def delete_chat_session(
    session_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    with get_db() as db:
        db.execute(
            "DELETE FROM chat_messages WHERE session_id = ? AND user_id = ?",
            (session_id, current_user["id"]),
        )
        db.execute(
            "DELETE FROM chat_feedback WHERE session_id = ? AND user_id = ?",
            (session_id, current_user["id"]),
        )
        db.execute(
            "DELETE FROM chat_sessions WHERE id = ? AND user_id = ?",
            (session_id, current_user["id"]),
        )
    return {"deleted": True, "id": session_id}


@router.get("/feedback")
def list_chat_feedback(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    with get_db() as db:
        rows = db.fetchall(
            """
            SELECT message_key, session_id, rating, snippet, created_at, updated_at
            FROM chat_feedback
            WHERE user_id = ?
            ORDER BY updated_at DESC
            """,
            (current_user["id"],),
        )
    feedback_map = {
        r["message_key"]: {
            "rating": r["rating"],
            "session_id": r["session_id"],
            "snippet": r["snippet"],
            "timestamp": r["updated_at"],
        }
        for r in rows
    }
    return {"feedback": feedback_map}


@router.put("/feedback")
def save_chat_feedback(
    payload: FeedbackRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    now_iso = _now_iso()
    with get_db() as db:
        if payload.rating is None:
            db.execute(
                "DELETE FROM chat_feedback WHERE user_id = ? AND message_key = ?",
                (current_user["id"], payload.message_key),
            )
            return {"message_key": payload.message_key, "rating": None}

        existing = db.fetchone(
            "SELECT id FROM chat_feedback WHERE user_id = ? AND message_key = ?",
            (current_user["id"], payload.message_key),
        )
        snippet = payload.snippet.strip()[:280]
        if existing is None:
            db.execute(
                """
                INSERT INTO chat_feedback (
                    id, user_id, session_id, message_key, rating, snippet, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f"cf_{secrets.token_hex(8)}",
                    current_user["id"],
                    payload.session_id,
                    payload.message_key,
                    payload.rating,
                    snippet,
                    now_iso,
                    now_iso,
                ),
            )
        else:
            db.execute(
                """
                UPDATE chat_feedback
                SET rating = ?, snippet = ?, session_id = ?, updated_at = ?
                WHERE user_id = ? AND message_key = ?
                """,
                (payload.rating, snippet, payload.session_id, now_iso, current_user["id"], payload.message_key),
            )

    return {
        "message_key": payload.message_key,
        "rating": payload.rating,
        "timestamp": now_iso,
    }
