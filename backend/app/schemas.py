"""Pydantic request and response schemas for Twiggy API."""

from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field, field_validator

DietType = Literal["veg", "jain", "eggetarian", "nonveg"]


def normalize_diet(value: str) -> str:
    v = value.strip().lower().replace("-", "").replace("_", "").replace(" ", "")
    mapping = {
        "veg": "veg",
        "vegetarian": "veg",
        "jain": "jain",
        "eggetarian": "eggetarian",
        "egg": "eggetarian",
        "nonveg": "nonveg",
    }
    if v not in mapping:
        raise ValueError(f"Unsupported diet '{value}'. Must be one of: veg, jain, eggetarian, nonveg.")
    return mapping[v]


class SignupRequest(BaseModel):
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=6)
    name: str = Field(..., min_length=1)
    address: str = Field(default="MG Road, City Center")
    city: str = Field(default="Bengaluru")
    lat: float | None = None
    lng: float | None = None
    diet: DietType = Field(default="nonveg")
    allergens: list[str] = Field(default_factory=list)
    default_budget: int = Field(default=500, ge=50, le=50000)

    @field_validator("diet", mode="before")
    @classmethod
    def _norm_diet(cls, v: str) -> str:
        return normalize_diet(v)


class LoginRequest(BaseModel):
    email: str
    password: str


class ForgotPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3)


class ResetPasswordRequest(BaseModel):
    email: str = Field(..., min_length=3)
    otp: str = Field(..., min_length=6, max_length=6)
    new_password: str = Field(..., min_length=6)


class GoogleAuthRequest(BaseModel):
    credential: str | None = Field(default=None, description="Google Identity Services ID token (JWT).")
    access_token: str | None = Field(default=None, description="Google OAuth2 access token from initTokenClient popup.")
    city: str = Field(default="Bengaluru")
    address: str | None = None
    diet: DietType = Field(default="veg")
    allergens: list[str] = Field(default_factory=list)
    default_budget: int = Field(default=500, ge=50, le=50000)

    @field_validator("diet", mode="before")
    @classmethod
    def _norm_diet(cls, v: str) -> str:
        return normalize_diet(v)


class EvalTokenRequest(BaseModel):
    """Required automated-eval contract: POST /api/eval/token."""

    diet: DietType = Field(default="nonveg")
    allergens: list[str] = Field(default_factory=list)
    city: str = Field(default="Bengaluru")
    budget: int = Field(default=500, ge=1)
    address: str | None = None
    lat: float | None = None
    lng: float | None = None
    name: str | None = None

    @field_validator("diet", mode="before")
    @classmethod
    def _norm_diet(cls, v: str) -> str:
        return normalize_diet(v)


class ProfileUpdateRequest(BaseModel):
    name: str | None = None
    email: str | None = None
    avatar_url: str | None = None
    address: str | None = None
    city: str | None = None
    lat: float | None = None
    lng: float | None = None
    diet: DietType | None = None
    allergens: list[str] | None = None
    default_budget: int | None = Field(default=None, ge=50, le=50000)
    voice_auto_send: bool | None = None

    @field_validator("diet", mode="before")
    @classmethod
    def _norm_diet(cls, v: str | None) -> str | None:
        return normalize_diet(v) if v is not None else None


class UserProfile(BaseModel):
    id: str
    email: str
    name: str
    address: str
    city: str
    lat: float
    lng: float
    diet: DietType
    allergens: list[str]
    default_budget: int
    voice_auto_send: bool = True
    avatar_url: str | None = None


class AuthResponse(BaseModel):
    token: str
    user: UserProfile
    is_new_user: bool = False


class AddToCartRequest(BaseModel):
    dish_id: str
    quantity: int = Field(default=1, ge=0, le=50)
    replace_cart: bool = Field(
        default=False,
        description="If true, clears existing items from another restaurant before adding.",
    )
    set_exact_quantity: bool = Field(
        default=False,
        description="If true, sets the dish quantity directly (0 removes the dish).",
    )


class PlaceOrderRequest(BaseModel):
    confirmation_id: str = Field(..., min_length=4)
    confirm_high_value: bool = Field(
        default=False,
        description="Must be true when order total exceeds ₹2,000 after explicit user re-confirmation.",
    )
    instructions: str | None = Field(
        default=None,
        max_length=300,
        description="Optional cooking or delivery instructions for this order.",
    )
    restaurant_instructions: dict[str, str] | None = Field(
        default=None,
        description="Optional per-restaurant cooking/delivery instructions keyed by restaurant_id.",
    )
