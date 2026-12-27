"""Voice ordering speech-to-text endpoint (POST /api/voice/transcribe) powered by Groq whisper-large-v3-turbo."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status

from app import config
from app.auth import get_current_user
from app.groq_client import get_groq_client

router = APIRouter(prefix="/api/voice", tags=["voice"])

ALLOWED_EXTENSIONS = {".webm", ".wav", ".mp3", ".m4a", ".ogg", ".flac", ".mp4", ".mpeg", ".mpga"}


@router.post("/transcribe")
async def transcribe_audio(
    file: UploadFile = File(..., description="Audio recording from browser MediaRecorder (webm/wav/mp3/m4a/ogg)."),
    language: str | None = None,
    _current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Transcribe a voice food-order clip into text using Groq whisper-large-v3-turbo."""
    filename = file.filename or "audio.webm"
    lower_name = filename.lower()
    if not any(lower_name.endswith(ext) for ext in ALLOWED_EXTENSIONS):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported audio format for '{filename}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
        )

    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded audio file is empty.")
    if len(audio_bytes) > config.MAX_AUDIO_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Audio exceeds {config.MAX_AUDIO_UPLOAD_BYTES // (1024 * 1024)} MB limit.",
        )

    client = get_groq_client()
    kwargs: dict[str, Any] = {
        "file": (filename, audio_bytes),
        "model": config.GROQ_WHISPER_MODEL,
        "response_format": "json",
        "prompt": (
            "Indian food delivery order. May include English, Hindi, or Hinglish dish names "
            "like biryani, paneer tikka, masala dosa, butter chicken, jain, ₹, spicy, no peanuts."
        ),
    }
    if language:
        kwargs["language"] = language.strip().lower()

    transcription = client.audio.transcriptions.create(**kwargs)
    text = getattr(transcription, "text", None) or (
        transcription.get("text", "") if isinstance(transcription, dict) else ""
    )

    return {
        "text": text.strip(),
        "model": config.GROQ_WHISPER_MODEL,
        "filename": filename,
    }
