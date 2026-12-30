"""Database layer supporting both SQLite (local zero-setup) and PostgreSQL (Neon/Supabase)."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from typing import Any, Generator

from app import config


def _is_postgres(url: str) -> bool:
    return url.startswith("postgres://") or url.startswith("postgresql://")


def _sqlite_path(url: str) -> str:
    if url.startswith("sqlite:///"):
        return url[len("sqlite:///") :]
    return url


class DBConnection:
    """Thin DB-API wrapper normalizing placeholder syntax (? vs %s) and dict rows."""

    def __init__(self, conn: Any, is_pg: bool) -> None:
        self._conn = conn
        self.is_pg = is_pg

    def _adapt_sql(self, sql: str) -> str:
        if self.is_pg:
            return sql.replace("?", "%s")
        return sql

    def execute(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> Any:
        cur = self._conn.cursor()
        cur.execute(self._adapt_sql(sql), tuple(params))
        return cur

    def fetchone(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> dict[str, Any] | None:
        cur = self.execute(sql, params)
        row = cur.fetchone()
        if row is None:
            return None
        if isinstance(row, dict):
            return row
        if isinstance(row, sqlite3.Row):
            return dict(row)
        cols = [d[0] for d in cur.description]
        return dict(zip(cols, row))

    def fetchall(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> list[dict[str, Any]]:
        cur = self.execute(sql, params)
        rows = cur.fetchall()
        if not rows:
            return []
        if isinstance(rows[0], dict):
            return list(rows)
        if isinstance(rows[0], sqlite3.Row):
            return [dict(r) for r in rows]
        cols = [d[0] for d in cur.description]
        return [dict(zip(cols, r)) for r in rows]

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        self._conn.rollback()


def _connect(database_url: str | None = None) -> DBConnection:
    url = database_url or config.DATABASE_URL
    if _is_postgres(url):
        try:
            import psycopg  # type: ignore
            from psycopg.rows import dict_row  # type: ignore

            raw = psycopg.connect(url, row_factory=dict_row)
            return DBConnection(raw, is_pg=True)
        except ImportError:
            import psycopg2  # type: ignore
            import psycopg2.extras  # type: ignore

            raw = psycopg2.connect(url, cursor_factory=psycopg2.extras.RealDictCursor)
            return DBConnection(raw, is_pg=True)
    path = _sqlite_path(url)
    raw = sqlite3.connect(path, check_same_thread=False)
    raw.row_factory = sqlite3.Row
    raw.execute("PRAGMA foreign_keys = ON;")
    return DBConnection(raw, is_pg=False)


@contextmanager
def get_db(database_url: str | None = None) -> Generator[DBConnection, None, None]:
    db = _connect(database_url)
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db._conn.close()


SCHEMA_STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        address TEXT NOT NULL,
        city TEXT NOT NULL,
        lat DOUBLE PRECISION NOT NULL,
        lng DOUBLE PRECISION NOT NULL,
        diet TEXT NOT NULL DEFAULT 'nonveg',
        allergens_json TEXT NOT NULL DEFAULT '[]',
        default_budget INTEGER NOT NULL DEFAULT 500,
        voice_auto_send INTEGER,
        avatar_url TEXT,
        created_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS restaurants (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        city TEXT NOT NULL,
        cuisine TEXT NOT NULL,
        description TEXT NOT NULL,
        lat DOUBLE PRECISION NOT NULL,
        lng DOUBLE PRECISION NOT NULL,
        rating DOUBLE PRECISION NOT NULL,
        open_hours TEXT NOT NULL,
        is_open INTEGER NOT NULL,
        price_band INTEGER NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS dishes (
        id TEXT PRIMARY KEY,
        restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        veg_type TEXT NOT NULL,
        jain_friendly INTEGER NOT NULL,
        spice_level INTEGER NOT NULL,
        allergens_json TEXT NOT NULL DEFAULT '[]',
        price INTEGER NOT NULL,
        prep_minutes INTEGER NOT NULL,
        rating DOUBLE PRECISION NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS cart_items (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
        dish_id TEXT NOT NULL REFERENCES dishes(id),
        quantity INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(user_id, dish_id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS order_confirmations (
        confirmation_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
        cart_hash TEXT NOT NULL,
        subtotal INTEGER NOT NULL,
        delivery_fee INTEGER NOT NULL,
        tax INTEGER NOT NULL,
        total_amount INTEGER NOT NULL,
        eta_minutes INTEGER NOT NULL,
        requires_high_value_reconfirm INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
        restaurant_name TEXT NOT NULL,
        confirmation_id TEXT NOT NULL REFERENCES order_confirmations(confirmation_id),
        status TEXT NOT NULL,
        delivery_address TEXT NOT NULL,
        city TEXT NOT NULL,
        subtotal INTEGER NOT NULL,
        delivery_fee INTEGER NOT NULL,
        tax INTEGER NOT NULL,
        total_amount INTEGER NOT NULL,
        eta_minutes INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        cancelled_at TEXT,
        instructions TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS order_items (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        dish_id TEXT NOT NULL REFERENCES dishes(id),
        dish_name TEXT NOT NULL,
        unit_price INTEGER NOT NULL,
        quantity INTEGER NOT NULL,
        line_total INTEGER NOT NULL
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city)",
    "CREATE INDEX IF NOT EXISTS idx_restaurants_city_lower ON restaurants(LOWER(city))",
    "CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id)",
    "CREATE INDEX IF NOT EXISTS idx_cart_user ON cart_items(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id)",
    """
    CREATE TABLE IF NOT EXISTS chat_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        title_edited INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tool_calls_json TEXT NOT NULL DEFAULT '[]',
        dishes_json TEXT NOT NULL DEFAULT '[]',
        is_error INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS chat_feedback (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        session_id TEXT,
        message_key TEXT NOT NULL,
        rating TEXT NOT NULL,
        snippet TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(user_id, message_key)
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions(user_id, updated_at)",
    "CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, seq)",
    "CREATE INDEX IF NOT EXISTS idx_chat_feedback_user ON chat_feedback(user_id)",
    """
    CREATE TABLE IF NOT EXISTS group_orders (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        host_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        host_name TEXT NOT NULL,
        restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
        restaurant_name TEXT NOT NULL,
        city TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN',
        paid_members_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS group_order_items (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
        member_name TEXT NOT NULL,
        user_id TEXT,
        dish_id TEXT NOT NULL REFERENCES dishes(id),
        dish_name TEXT NOT NULL,
        veg_type TEXT NOT NULL DEFAULT 'veg',
        unit_price INTEGER NOT NULL,
        quantity INTEGER NOT NULL,
        note TEXT,
        created_at TEXT NOT NULL
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_group_orders_code ON group_orders(code)",
    "CREATE INDEX IF NOT EXISTS idx_group_items_group ON group_order_items(group_id)",
]


def _ensure_orders_instructions_column(db: DBConnection) -> None:
    """Safely add nullable instructions column to existing orders tables without touching existing rows."""
    if db.is_pg:
        db.execute("ALTER TABLE orders ADD COLUMN IF NOT EXISTS instructions TEXT")
        return
    cols = db.fetchall("PRAGMA table_info(orders)")
    if not any(c.get("name") == "instructions" for c in cols):
        db.execute("ALTER TABLE orders ADD COLUMN instructions TEXT")


def _ensure_group_items_note_column(db: DBConnection) -> None:
    """Safely add nullable note column to existing group_order_items tables."""
    if db.is_pg:
        db.execute("ALTER TABLE group_order_items ADD COLUMN IF NOT EXISTS note TEXT")
        return
    cols = db.fetchall("PRAGMA table_info(group_order_items)")
    if cols and not any(c.get("name") == "note" for c in cols):
        db.execute("ALTER TABLE group_order_items ADD COLUMN note TEXT")


def _ensure_users_voice_auto_send_column(db: DBConnection) -> None:
    """Safely add nullable voice_auto_send column to existing users tables."""
    if db.is_pg:
        db.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS voice_auto_send INTEGER")
        return
    cols = db.fetchall("PRAGMA table_info(users)")
    if cols and not any(c.get("name") == "voice_auto_send" for c in cols):
        db.execute("ALTER TABLE users ADD COLUMN voice_auto_send INTEGER")


def _ensure_group_orders_paid_column(db: DBConnection) -> None:
    """Safely add nullable paid_members_json column to existing group_orders tables."""
    if db.is_pg:
        db.execute("ALTER TABLE group_orders ADD COLUMN IF NOT EXISTS paid_members_json TEXT")
        return
    cols = db.fetchall("PRAGMA table_info(group_orders)")
    if cols and not any(c.get("name") == "paid_members_json" for c in cols):
        db.execute("ALTER TABLE group_orders ADD COLUMN paid_members_json TEXT")


def _ensure_users_avatar_column(db: DBConnection) -> None:
    """Safely add nullable avatar_url column to existing users tables."""
    if db.is_pg:
        db.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT")
        return
    cols = db.fetchall("PRAGMA table_info(users)")
    if cols and not any(c.get("name") == "avatar_url" for c in cols):
        db.execute("ALTER TABLE users ADD COLUMN avatar_url TEXT")


def init_db(database_url: str | None = None) -> None:
    with get_db(database_url) as db:
        for stmt in SCHEMA_STATEMENTS:
            db.execute(stmt)
        _ensure_orders_instructions_column(db)
        _ensure_group_items_note_column(db)
        _ensure_users_voice_auto_send_column(db)
        _ensure_group_orders_paid_column(db)
        _ensure_users_avatar_column(db)


def parse_json_list(raw: str | list[str] | None) -> list[str]:
    if raw is None:
        return []
    if isinstance(raw, list):
        return [str(x).strip().lower() for x in raw if str(x).strip()]
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return [str(x).strip().lower() for x in parsed if str(x).strip()]
    except Exception:
        pass
    return []
