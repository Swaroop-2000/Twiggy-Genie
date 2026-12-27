"""Distance and delivery ETA utilities (prep time + Haversine travel time)."""

from __future__ import annotations

import math

from app import config


def resolve_city_coords(city: str, lat: float | None = None, lng: float | None = None) -> tuple[str, float, float]:
    """Normalize city name and fall back to dataset city center if lat/lng are omitted."""
    key = city.strip().lower()
    canonical = config.CANONICAL_CITIES.get(key, city.strip().title() or "Bengaluru")
    default_lat, default_lng = config.CITY_COORDS.get(key, config.CITY_COORDS["bengaluru"])
    return (
        canonical,
        float(lat) if lat is not None else default_lat,
        float(lng) if lng is not None else default_lng,
    )


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in kilometers between two GPS points."""
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def estimate_travel_minutes(distance_km: float) -> int:
    """Urban delivery travel time: 5 min pickup/handoff + ~3.5 min per km (avg ~17 km/h)."""
    return max(6, math.ceil(5.0 + distance_km * 3.5))


def calculate_delivery_eta(
    prep_minutes: int,
    rest_lat: float,
    rest_lng: float,
    user_lat: float,
    user_lng: float,
) -> tuple[int, float]:
    """Return (total_eta_minutes, distance_km)."""
    dist = haversine_km(rest_lat, rest_lng, user_lat, user_lng)
    eta = int(prep_minutes) + estimate_travel_minutes(dist)
    return eta, round(dist, 2)
