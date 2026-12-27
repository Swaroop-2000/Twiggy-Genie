"""Twiggy Commerce API, Genie AI Agent, Voice Transcription & Remote MCP Server entry point."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncGenerator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import config
from app.guardrails import GuardrailViolation
from app.mcp_server import router as mcp_router
from app.routers import auth, cart, chat, chat_history, group_orders, meal_builder, orders, restaurants, voice
from scripts.seed import seed_database


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    seed_database()
    yield


app = FastAPI(
    title="Twiggy Commerce API & MCP Server",
    version="1.1.0",
    description=(
        "Food delivery commerce backend, code-enforced guardrails, "
        "Groq-powered Genie agent & Whisper voice ordering, and Streamable HTTP MCP server."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Mcp-Session-Id"],
)


@app.exception_handler(GuardrailViolation)
async def guardrail_exception_handler(_request: Request, exc: GuardrailViolation) -> JSONResponse:
    status_code = 404 if exc.code.endswith("_NOT_FOUND") else 422
    return JSONResponse(
        status_code=status_code,
        content={"error_code": exc.code, "message": exc.message, "details": exc.details},
    )


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "twiggy-backend"}


app.include_router(auth.router)
app.include_router(restaurants.router)
app.include_router(cart.router)
app.include_router(orders.router)
app.include_router(chat.router)
app.include_router(chat_history.router)
app.include_router(group_orders.router)
app.include_router(meal_builder.router)
app.include_router(voice.router)
app.include_router(mcp_router)
