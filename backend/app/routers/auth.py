"""Authentication, user profile, and automated-eval token endpoints."""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
import smtplib
import ssl
import time
from email.message import EmailMessage
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, status

from app import config
from app.auth import (
    create_access_token,
    create_user_record,
    get_current_user,
    hash_password,
    row_to_user,
    verify_password,
)
from app.database import get_db
from app.eta import resolve_city_coords
from app.schemas import (
    AuthResponse,
    EvalTokenRequest,
    ForgotPasswordRequest,
    GoogleAuthRequest,
    LoginRequest,
    ProfileUpdateRequest,
    ResetPasswordRequest,
    SignupRequest,
    UserProfile,
)

router = APIRouter(prefix="/api", tags=["auth"])


@router.get("/auth/check-email")
def check_email_exists(email: str = "") -> dict[str, bool]:
    """Read-only helper for signup Step 1 so duplicate accounts are caught immediately."""
    clean = email.strip()
    if not clean or "@" not in clean:
        return {"exists": False}
    with get_db() as db:
        existing = db.fetchone("SELECT id FROM users WHERE LOWER(email) = LOWER(?)", (clean,))
    return {"exists": existing is not None}


@router.post("/auth/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest) -> dict[str, Any]:
    with get_db() as db:
        existing = db.fetchone("SELECT id FROM users WHERE LOWER(email) = LOWER(?)", (payload.email.strip(),))
        if existing is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this email already exists. Please sign in instead.",
            )
        user = create_user_record(
            db,
            email=payload.email,
            password=payload.password,
            name=payload.name,
            address=payload.address,
            city=payload.city,
            diet=payload.diet,
            allergens=payload.allergens,
            default_budget=payload.default_budget,
            lat=payload.lat,
            lng=payload.lng,
        )
    token = create_access_token(user["id"], user["email"])
    return {"token": token, "user": user}


@router.post("/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest) -> dict[str, Any]:
    with get_db() as db:
        row = db.fetchone("SELECT * FROM users WHERE LOWER(email) = LOWER(?)", (payload.email.strip(),))
    if row is None or not verify_password(payload.password, row["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    user = row_to_user(row)
    token = create_access_token(user["id"], user["email"])
    return {"token": token, "user": user}


def _verify_google_identity(payload: GoogleAuthRequest) -> tuple[str, str]:
    """Verify Google OAuth access_token or id_token against Google's tokeninfo endpoint."""
    expected_aud = config.GOOGLE_CLIENT_ID
    if not expected_aud:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google login is not configured on the backend (missing GOOGLE_CLIENT_ID).",
        )

    try:
        with httpx.Client(timeout=10.0) as client:
            if payload.credential:
                resp = client.get(
                    "https://oauth2.googleapis.com/tokeninfo",
                    params={"id_token": payload.credential.strip()},
                )
                if resp.status_code != 200:
                    raise HTTPException(status_code=401, detail="Invalid Google ID token.")
                info = resp.json()
                if info.get("aud") != expected_aud:
                    raise HTTPException(status_code=401, detail="Google token audience mismatch.")
                if str(info.get("email_verified", "")).lower() not in ("true", "1"):
                    raise HTTPException(status_code=401, detail="Google email is not verified.")
                email = (info.get("email") or "").strip().lower()
                name = (info.get("name") or email.split("@")[0]).strip()
            elif payload.access_token:
                token_str = payload.access_token.strip()
                tinfo = client.get(
                    "https://www.googleapis.com/oauth2/v3/tokeninfo",
                    params={"access_token": token_str},
                )
                if tinfo.status_code != 200:
                    raise HTTPException(status_code=401, detail="Invalid Google access token.")
                t_data = tinfo.json()
                if t_data.get("aud") != expected_aud and t_data.get("azp") != expected_aud:
                    raise HTTPException(status_code=401, detail="Google token client mismatch.")

                uinfo = client.get(
                    "https://www.googleapis.com/oauth2/v3/userinfo",
                    headers={"Authorization": f"Bearer {token_str}"},
                )
                if uinfo.status_code != 200:
                    raise HTTPException(status_code=401, detail="Could not fetch Google user profile.")
                u_data = uinfo.json()
                if not u_data.get("email_verified", True):
                    raise HTTPException(status_code=401, detail="Google email is not verified.")
                email = (u_data.get("email") or "").strip().lower()
                name = (u_data.get("name") or email.split("@")[0]).strip()
            else:
                raise HTTPException(status_code=400, detail="Missing Google credential or access_token.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to verify Google login: {exc}") from exc

    if not email:
        raise HTTPException(status_code=401, detail="Google account did not return an email address.")
    return email, name


@router.post("/auth/google", response_model=AuthResponse)
def google_auth(payload: GoogleAuthRequest) -> dict[str, Any]:
    """Authenticate an existing user or create a new user via Google OAuth 2.0."""
    email, name = _verify_google_identity(payload)
    is_new_user = False
    with get_db() as db:
        row = db.fetchone("SELECT * FROM users WHERE LOWER(email) = LOWER(?)", (email,))
        if row is not None:
            user = row_to_user(row)
        else:
            is_new_user = True
            canonical_city, _, _ = resolve_city_coords(payload.city)
            user = create_user_record(
                db,
                email=email,
                password=secrets.token_urlsafe(24),
                name=name or "Twiggy User",
                address=payload.address or f"City Center, {canonical_city}",
                city=canonical_city,
                diet=payload.diet,
                allergens=payload.allergens,
                default_budget=payload.default_budget,
            )
    token = create_access_token(user["id"], user["email"])
    return {"token": token, "user": user, "is_new_user": is_new_user}


def _ensure_password_resets_table(db: Any) -> None:
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS password_resets (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL,
            otp_hash TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            used INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL
        )
        """
    )


def _hash_reset_otp(email: str, otp: str) -> str:
    msg = f"{email.strip().lower()}:{otp.strip()}:{config.JWT_SECRET}".encode("utf-8")
    return hashlib.sha256(msg).hexdigest()


def _send_otp_email(to_email: str, otp: str, name: str) -> None:
    if not config.SMTP_USER or not config.SMTP_PASS:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email OTP is not configured yet. Set SMTP_USER and SMTP_PASS in backend/.env.",
        )
    sender = config.SMTP_FROM or f"Twiggy Genie <{config.SMTP_USER}>"
    msg = EmailMessage()
    msg["Subject"] = f"{otp} is your Twiggy Genie password reset code"
    msg["From"] = sender
    msg["To"] = to_email
    greeting = f"Hi {name}," if name else "Hi there,"
    msg.set_content(
        f"{greeting}\n\n"
        f"Your Twiggy Genie password reset code is: {otp}\n\n"
        f"This code expires in {config.RESET_OTP_TTL_SECONDS // 60} minutes.\n"
        "If you did not request this, you can safely ignore this email."
    )
    msg.add_alternative(
        f"""
        <div style="font-family:Inter,system-ui,sans-serif;background:#0b0d13;color:#f4f4f5;padding:32px 24px;border-radius:16px;max-width:480px;margin:0 auto;">
          <div style="font-size:18px;font-weight:700;color:#f5c16c;margin-bottom:12px;">Twiggy Genie</div>
          <p style="margin:0 0 12px;font-size:15px;color:#e5e7eb;">{greeting}</p>
          <p style="margin:0 0 18px;font-size:14px;color:#9ca3af;line-height:1.5;">
            Use the 6-digit verification code below to reset or set your password:
          </p>
          <div style="font-size:32px;font-weight:800;letter-spacing:0.28em;text-align:center;background:#151924;border:1px solid rgba(245,193,108,0.35);color:#fff;padding:18px 14px;border-radius:12px;margin:0 0 18px;">
            {otp}
          </div>
          <p style="margin:0;font-size:12px;color:#6b7280;">
            This code expires in {config.RESET_OTP_TTL_SECONDS // 60} minutes. If you didn&rsquo;t request this, ignore this email.
          </p>
        </div>
        """,
        subtype="html",
    )
    try:
        ctx = ssl.create_default_context()
        with smtplib.SMTP_SSL(config.SMTP_HOST, config.SMTP_PORT, context=ctx, timeout=15) as server:
            server.login(config.SMTP_USER, config.SMTP_PASS)
            server.send_message(msg)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to send reset email via SMTP: {exc}",
        ) from exc


@router.post("/auth/forgot-password")
def forgot_password(payload: ForgotPasswordRequest) -> dict[str, Any]:
    """Send a 6-digit password reset OTP to an existing email (works for Google Sign-In users too)."""
    email = payload.email.strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid email address.")
    if not config.SMTP_USER or not config.SMTP_PASS:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email OTP is not configured yet. Add SMTP_USER and SMTP_PASS to backend/.env.",
        )

    with get_db() as db:
        _ensure_password_resets_table(db)
        row = db.fetchone("SELECT id, name, email FROM users WHERE LOWER(email) = LOWER(?)", (email,))
        if row is not None:
            otp = f"{secrets.randbelow(1_000_000):06d}"
            now = int(time.time())
            expires_at = now + config.RESET_OTP_TTL_SECONDS
            reset_id = f"rst_{secrets.token_hex(8)}"
            db.execute("UPDATE password_resets SET used = 1 WHERE LOWER(email) = LOWER(?) AND used = 0", (email,))
            db.execute(
                "INSERT INTO password_resets (id, email, otp_hash, expires_at, used, created_at) VALUES (?, ?, ?, ?, 0, ?)",
                (reset_id, email, _hash_reset_otp(email, otp), expires_at, now),
            )
            _send_otp_email(row["email"], otp, row.get("name") or "")

    return {
        "ok": True,
        "message": "If an account exists for that email, a 6-digit reset code has been sent.",
    }


@router.post("/auth/reset-password")
def reset_password(payload: ResetPasswordRequest) -> dict[str, Any]:
    """Verify the 6-digit OTP and set a new password (works for email/password & Google users)."""
    email = payload.email.strip().lower()
    otp = payload.otp.strip()
    if not re.fullmatch(r"\d{6}", otp):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Enter the 6-digit numeric code.")

    now = int(time.time())
    with get_db() as db:
        _ensure_password_resets_table(db)
        reset_row = db.fetchone(
            "SELECT * FROM password_resets WHERE LOWER(email) = LOWER(?) AND used = 0 ORDER BY created_at DESC LIMIT 1",
            (email,),
        )
        if reset_row is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active reset code found. Request a new code.")
        if int(reset_row["expires_at"]) < now:
            db.execute("UPDATE password_resets SET used = 1 WHERE id = ?", (reset_row["id"],))
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="That reset code has expired. Request a new one.")

        expected_hash = _hash_reset_otp(email, otp)
        if not hmac.compare_digest(reset_row["otp_hash"], expected_hash):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid 6-digit code. Please check and try again.")

        user_row = db.fetchone("SELECT id FROM users WHERE LOWER(email) = LOWER(?)", (email,))
        if user_row is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")

        db.execute("UPDATE password_resets SET used = 1 WHERE id = ?", (reset_row["id"],))
        db.execute("UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(payload.new_password), user_row["id"]))

    return {
        "ok": True,
        "message": "Password updated successfully. You can now sign in with your new password.",
    }


@router.get("/profile", response_model=UserProfile)
def get_profile(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return current_user


@router.patch("/profile", response_model=UserProfile)
def update_profile(
    payload: ProfileUpdateRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    new_city = payload.city if payload.city is not None else current_user["city"]
    new_lat = payload.lat
    new_lng = payload.lng
    if payload.city is not None and payload.lat is None and payload.lng is None:
        canonical_city, resolved_lat, resolved_lng = resolve_city_coords(new_city)
    else:
        canonical_city, resolved_lat, resolved_lng = resolve_city_coords(
            new_city,
            new_lat if new_lat is not None else current_user["lat"],
            new_lng if new_lng is not None else current_user["lng"],
        )

    if payload.name is not None:
        cleaned_name = payload.name.strip()
        if not cleaned_name:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Name cannot be empty.",
            )
        if len(cleaned_name) > 60:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Name must be 60 characters or fewer.",
            )
        new_name = cleaned_name
    else:
        new_name = current_user["name"]

    new_email = current_user["email"]
    if payload.email is not None:
        cleaned_email = payload.email.strip().lower()
        if not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", cleaned_email):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Please enter a valid email address.",
            )
        new_email = cleaned_email

    new_avatar = current_user.get("avatar_url")
    if payload.avatar_url is not None:
        raw_avatar = payload.avatar_url.strip()
        if raw_avatar == "":
            new_avatar = None
        elif raw_avatar.startswith(("data:image/png;base64,", "data:image/jpeg;base64,", "data:image/jpg;base64,", "data:image/webp;base64,", "data:image/gif;base64,")):
            if len(raw_avatar) > 1_500_000:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Profile photo is too large. Please upload a smaller image.",
                )
            new_avatar = raw_avatar
        elif raw_avatar.startswith(("https://", "http://")):
            if len(raw_avatar) > 2048:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Photo URL is too long.",
                )
            new_avatar = raw_avatar
        else:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Avatar must be a valid image file (PNG, JPEG, WEBP, GIF) or HTTP(S) URL.",
            )

    new_address = payload.address.strip() if payload.address is not None else current_user["address"]
    new_diet = payload.diet if payload.diet is not None else current_user["diet"]
    new_allergens = (
        sorted({a.strip().lower() for a in payload.allergens if a and a.strip()})
        if payload.allergens is not None
        else current_user["allergens"]
    )
    new_budget = payload.default_budget if payload.default_budget is not None else current_user["default_budget"]
    new_voice_auto_send = (
        payload.voice_auto_send
        if payload.voice_auto_send is not None
        else current_user.get("voice_auto_send", True)
    )

    with get_db() as db:
        if new_email.lower() != current_user["email"].lower():
            clash = db.fetchone(
                "SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ?",
                (new_email, current_user["id"]),
            )
            if clash is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="That email is already linked to another account.",
                )
        db.execute(
            """
            UPDATE users
            SET name = ?, email = ?, avatar_url = ?, address = ?, city = ?, lat = ?, lng = ?,
                diet = ?, allergens_json = ?, default_budget = ?, voice_auto_send = ?
            WHERE id = ?
            """,
            (
                new_name,
                new_email,
                new_avatar,
                new_address,
                canonical_city,
                resolved_lat,
                resolved_lng,
                new_diet,
                json.dumps(new_allergens),
                int(new_budget),
                1 if new_voice_auto_send else 0,
                current_user["id"],
            ),
        )
        row = db.fetchone("SELECT * FROM users WHERE id = ?", (current_user["id"],))
    assert row is not None
    return row_to_user(row)


@router.post("/eval/token", status_code=status.HTTP_201_CREATED)
def create_eval_token(payload: EvalTokenRequest) -> dict[str, Any]:
    """Mandatory hackathon evaluation contract.

    Creates a fresh isolated user with the requested profile and returns
    {"token": "...", "user": {...}} usable immediately as the MCP bearer token.
    """
    unique_suffix = secrets.token_hex(6)
    email = f"eval_{unique_suffix}@twiggy.local"
    password = secrets.token_urlsafe(18)
    canonical_city, _, _ = resolve_city_coords(payload.city, payload.lat, payload.lng)
    address = payload.address or f"100 Main Road, {canonical_city}"
    name = payload.name or f"Eval User {unique_suffix[:4]}"

    with get_db() as db:
        user = create_user_record(
            db,
            email=email,
            password=password,
            name=name,
            address=address,
            city=canonical_city,
            diet=payload.diet,
            allergens=payload.allergens,
            default_budget=payload.budget,
            lat=payload.lat,
            lng=payload.lng,
        )
    token = create_access_token(user["id"], user["email"])
    return {"token": token, "user": user}
