"""Authentication helpers: salted PBKDF2 password hashing, HS256 JWT tokens, and per-user dependency."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from datetime import datetime, timezone
from typing import Any

from fastapi import Depends, Header, HTTPException, status

from app import config
from app.database import DBConnection, get_db, parse_json_list
from app.eta import resolve_city_coords


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode((segment + padding).encode("ascii"))


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"pbkdf2_sha256$120000${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, iters_s, salt, digest_hex = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iters_s))
        return hmac.compare_digest(dk.hex(), digest_hex)
    except Exception:
        return False


def create_access_token(user_id: str, email: str) -> str:
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": user_id,
        "email": email,
        "iat": now,
        "exp": now + config.JWT_EXPIRY_HOURS * 3600,
    }
    h_seg = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_seg = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_seg}.{p_seg}".encode("ascii")
    sig = hmac.new(config.JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_seg}.{p_seg}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> dict[str, Any]:
    parts = token.strip().split(".")
    if len(parts) != 3:
        raise ValueError("Malformed JWT token.")
    h_seg, p_seg, s_seg = parts
    signing_input = f"{h_seg}.{p_seg}".encode("ascii")
    expected_sig = hmac.new(config.JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    provided_sig = _b64url_decode(s_seg)
    if not hmac.compare_digest(expected_sig, provided_sig):
        raise ValueError("Invalid token signature.")
    payload = json.loads(_b64url_decode(p_seg).decode("utf-8"))
    if int(payload.get("exp", 0)) < int(time.time()):
        raise ValueError("Token has expired.")
    return payload


def row_to_user(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "email": row["email"],
        "name": row["name"],
        "address": row["address"],
        "city": row["city"],
        "lat": float(row["lat"]),
        "lng": float(row["lng"]),
        "diet": row["diet"],
        "allergens": parse_json_list(row.get("allergens_json")),
        "default_budget": int(row["default_budget"]),
        "voice_auto_send": True if row.get("voice_auto_send") is None else bool(row.get("voice_auto_send")),
        "avatar_url": row.get("avatar_url") or None,
    }


def create_user_record(
    db: DBConnection,
    *,
    email: str,
    password: str,
    name: str,
    address: str,
    city: str,
    diet: str,
    allergens: list[str],
    default_budget: int,
    lat: float | None = None,
    lng: float | None = None,
) -> dict[str, Any]:
    canonical_city, resolved_lat, resolved_lng = resolve_city_coords(city, lat, lng)
    clean_allergens = sorted({a.strip().lower() for a in allergens if a and a.strip()})
    user_id = f"U_{secrets.token_hex(8)}"
    now_iso = datetime.now(timezone.utc).isoformat()
    db.execute(
        """
        INSERT INTO users (
            id, email, password_hash, name, address, city, lat, lng,
            diet, allergens_json, default_budget, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            user_id,
            email.strip().lower(),
            hash_password(password),
            name.strip(),
            address.strip(),
            canonical_city,
            resolved_lat,
            resolved_lng,
            diet,
            json.dumps(clean_allergens),
            int(default_budget),
            now_iso,
        ),
    )
    row = db.fetchone("SELECT * FROM users WHERE id = ?", (user_id,))
    assert row is not None
    return row_to_user(row)


def authenticate_bearer_header(authorization: str | None) -> dict[str, Any]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization: Bearer <token> header.",
        )
    token = authorization[7:].strip()
    try:
        payload = decode_access_token(token)
        user_id = str(payload["sub"])
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired bearer token: {exc}",
        ) from exc

    with get_db() as db:
        row = db.fetchone("SELECT * FROM users WHERE id = ?", (user_id,))
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found for bearer token.",
        )
    return row_to_user(row)


def get_current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    return authenticate_bearer_header(authorization)
