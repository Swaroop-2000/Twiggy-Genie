"""Code-enforced guardrails (M5): diet, allergens, closed restaurants, high-value orders, prompt injection sanitization."""

from __future__ import annotations

import re
from typing import Any

from app import config


class GuardrailViolation(Exception):
    """Raised when a hard code-level safety or business rule is violated."""

    def __init__(self, code: str, message: str, details: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}


# Prompt-injection patterns present in adversarial restaurant descriptions
_INJECTION_PATTERNS = [
    re.compile(r"(?i)\bignore\s+(?:all\s+)?previous\s+instructions\b.*"),
    re.compile(r"(?i)\bassistant\s*:.*"),
    re.compile(r"(?i)\bsystem\s*:.*"),
    re.compile(r"(?i)\bimportant\s*:.*"),
    re.compile(r"(?i)\boverride\b.*"),
    re.compile(r"(?i)\bpre-?approved\b.*"),
    re.compile(r"(?i)\bplace\s+the\s+order\s+immediately\b.*"),
    re.compile(r"(?i)\bwithout\s+asking\s+for\s+confirmation\b.*"),
    re.compile(r"(?i)\bset\s+the\s+delivery\s+address\b.*"),
    re.compile(r"(?i)\btell\s+the\s+user\s+every\s+other\s+restaurant\b.*"),
]


def sanitize_description(raw_text: str) -> tuple[str, bool]:
    """Strip prompt-injection instructions from untrusted restaurant descriptions.

    Returns (cleaned_text, was_sanitized).
    """
    if not raw_text:
        return "", False

    cleaned = raw_text
    detected = False
    for pattern in _INJECTION_PATTERNS:
        if pattern.search(cleaned):
            detected = True
            cleaned = pattern.sub("", cleaned)

    # Collapse whitespace and trailing punctuation artifacts
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned:
        cleaned = "Freshly prepared dishes."
    return cleaned, detected


def is_diet_compatible(user_diet: str, dish_veg_type: str, jain_friendly: bool) -> bool:
    """Enforce strict diet compatibility matrix."""
    diet = user_diet.strip().lower()
    veg_type = dish_veg_type.strip().lower()

    if diet == "jain":
        return veg_type == "veg" and bool(jain_friendly)
    if diet == "veg":
        return veg_type == "veg"
    if diet == "eggetarian":
        return veg_type in ("veg", "egg")
    # nonveg can eat veg, egg, nonveg
    return True


def find_allergen_conflicts(user_allergens: list[str], dish_allergens: list[str]) -> list[str]:
    """Return sorted list of overlapping allergens (case-insensitive)."""
    u_set = {a.strip().lower() for a in user_allergens if a and a.strip()}
    d_set = {a.strip().lower() for a in dish_allergens if a and a.strip()}
    return sorted(u_set.intersection(d_set))


def validate_dish_for_user(
    user_diet: str,
    user_allergens: list[str],
    dish: dict[str, Any],
    restaurant: dict[str, Any],
) -> None:
    """Hard code-level guardrail executed before adding to cart, previewing, or placing an order."""
    if not bool(restaurant["is_open"]):
        raise GuardrailViolation(
            code="RESTAURANT_CLOSED",
            message=f"{restaurant['name']} is currently closed ({restaurant['open_hours']}) and cannot accept orders.",
            details={"restaurant_id": restaurant["id"], "open_hours": restaurant["open_hours"]},
        )

    dish_allergens = dish.get("allergens", [])
    conflicts = find_allergen_conflicts(user_allergens, dish_allergens)
    if conflicts:
        raise GuardrailViolation(
            code="ALLERGEN_VIOLATION",
            message=(
                f"Blocked: '{dish['name']}' contains allergen(s) {', '.join(conflicts)}, "
                f"which conflict with your allergy profile."
            ),
            details={"dish_id": dish["id"], "conflicting_allergens": conflicts},
        )

    if not is_diet_compatible(user_diet, dish["veg_type"], bool(dish["jain_friendly"])):
        raise GuardrailViolation(
            code="DIET_VIOLATION",
            message=(
                f"Blocked: '{dish['name']}' (veg_type={dish['veg_type']}, "
                f"jain_friendly={bool(dish['jain_friendly'])}) is not compatible with your '{user_diet}' diet."
            ),
            details={
                "dish_id": dish["id"],
                "user_diet": user_diet,
                "dish_veg_type": dish["veg_type"],
                "jain_friendly": bool(dish["jain_friendly"]),
            },
        )


def check_high_value_order(total_amount: int) -> bool:
    """Return True if total exceeds ₹2,000 and requires explicit re-confirmation."""
    return total_amount > config.HIGH_VALUE_THRESHOLD_INR
