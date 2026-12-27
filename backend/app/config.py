"""Application configuration and constants."""

from __future__ import annotations

import os
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.getenv("TWIGGY_DATA_DIR", str(BASE_DIR / "data")))

# Supports sqlite:///./twiggy.db (local default) or postgresql://... (Neon / Supabase)
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{BASE_DIR / 'twiggy.db'}")

# JWT signing secret (override in production via .env)
JWT_SECRET = os.getenv("JWT_SECRET", "twiggy-hackathon-dev-secret-change-in-prod")
JWT_EXPIRY_HOURS = int(os.getenv("JWT_EXPIRY_HOURS", "168"))  # 7 days

# Groq AI configuration (server-side only — never expose GROQ_API_KEY to clients)
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_CHAT_MODEL = os.getenv("GROQ_CHAT_MODEL", "openai/gpt-oss-120b")
GROQ_WHISPER_MODEL = os.getenv("GROQ_WHISPER_MODEL", "whisper-large-v3-turbo")

# Google OAuth 2.0 Web Client ID (public browser identifier)
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "").strip()

# SMTP email settings for Forgot Password / 6-digit OTP emails (Gmail App Password compatible)
SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com").strip()
SMTP_PORT = int(os.getenv("SMTP_PORT", "465"))
SMTP_USER = os.getenv("SMTP_USER", "").strip()
SMTP_PASS = os.getenv("SMTP_PASS", "").strip().replace(" ", "")
SMTP_FROM = os.getenv("SMTP_FROM", "").strip()
RESET_OTP_TTL_SECONDS = int(os.getenv("RESET_OTP_TTL_SECONDS", "600"))  # 10 minutes
MAX_AGENT_TOOL_STEPS = int(os.getenv("MAX_AGENT_TOOL_STEPS", "8"))
MAX_AUDIO_UPLOAD_BYTES = int(os.getenv("MAX_AUDIO_UPLOAD_MB", "10")) * 1024 * 1024

# Business & Guardrail rules
CONFIRMATION_TTL_SECONDS = int(os.getenv("CONFIRMATION_TTL_SECONDS", "300"))  # 5 minutes
HIGH_VALUE_THRESHOLD_INR = int(os.getenv("HIGH_VALUE_THRESHOLD_INR", "2000"))
DELIVERY_FEE_INR = int(os.getenv("DELIVERY_FEE_INR", "30"))
FREE_DELIVERY_MIN_SUBTOTAL_INR = int(os.getenv("FREE_DELIVERY_MIN_SUBTOTAL_INR", "500"))
TAX_RATE = float(os.getenv("TAX_RATE", "0.05"))  # 5% GST

# Order lifecycle simulator interval (seconds per stage transition)
ORDER_STAGE_SECONDS = int(os.getenv("ORDER_STAGE_SECONDS", "15"))

# Default city centers derived from the dataset so ETA works even when only city is given
CITY_COORDS: dict[str, tuple[float, float]] = {
    "bengaluru": (12.9680, 77.5871),
    "bangalore": (12.9680, 77.5871),
    "chennai": (13.0689, 80.2747),
    "delhi": (28.6225, 77.2146),
    "new delhi": (28.6225, 77.2146),
    "hyderabad": (17.3892, 78.4804),
    "mumbai": (19.0590, 72.8782),
    "pune": (18.5116, 73.8745),
}

CANONICAL_CITIES: dict[str, str] = {
    "bengaluru": "Bengaluru",
    "bangalore": "Bengaluru",
    "chennai": "Chennai",
    "delhi": "Delhi",
    "new delhi": "Delhi",
    "hyderabad": "Hyderabad",
    "mumbai": "Mumbai",
    "pune": "Pune",
}

CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:3000,http://localhost:5173,http://127.0.0.1:3000,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]
