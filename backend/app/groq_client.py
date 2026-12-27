"""Server-side Groq SDK client factory. Keeps GROQ_API_KEY strictly on the backend."""

from __future__ import annotations

import os
from typing import Any

from fastapi import HTTPException, status

from app import config

_cached_client: Any = None
_cached_key: str | None = None


def get_groq_api_key() -> str:
    """Read GROQ_API_KEY from environment or config at runtime."""
    return (os.getenv("GROQ_API_KEY") or config.GROQ_API_KEY or "").strip()


def get_groq_client() -> Any:
    """Return a configured Groq client instance, or raise 503 if the key is missing."""
    global _cached_client, _cached_key

    api_key = get_groq_api_key()
    if not api_key or api_key == "your_groq_api_key_here":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GROQ_API_KEY is not configured on the server. Add it to your .env file and restart.",
        )

    try:
        from groq import Groq  # type: ignore
    except ImportError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Groq SDK is not installed. Run `pip install groq`.",
        ) from exc

    if _cached_client is None or _cached_key != api_key:
        _cached_client = Groq(api_key=api_key)
        _cached_key = api_key

    return _cached_client
