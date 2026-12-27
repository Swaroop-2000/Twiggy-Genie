const CITY_COORDS = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  pune: { lat: 18.5204, lng: 73.8567 },
};

function mapWmoCode(code) {
  if (code === 0) return { label: "Clear", kind: "clear", emoji: "☀️" };
  if ([1, 2, 3].includes(code)) return { label: "Partly Cloudy", kind: "cloudy", emoji: "⛅" };
  if ([45, 48].includes(code)) return { label: "Misty", kind: "cloudy", emoji: "🌫️" };
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99].includes(code)) {
    return { label: "Rainy", kind: "rain", emoji: "🌧️" };
  }
  return { label: "Pleasant", kind: "clear", emoji: "🌤️" };
}

export function getTimePeriod(hour = new Date().getHours()) {
  if (hour >= 5 && hour < 11) {
    return {
      key: "breakfast",
      greeting: "Good morning",
      label: "Breakfast",
      emoji: "🌅",
      chips: [
        { id: "bk_south", label: "South Indian Breakfast", params: { cuisine: "South Indian", max_price: 300, limit: 6 } },
        { id: "bk_healthy", label: "Light & Healthy", params: { cuisine: "Healthy", max_price: 300, limit: 6 } },
        { id: "bk_fast", label: "Quick under 25m", params: { max_eta_minutes: 25, limit: 6 } },
      ],
    };
  }
  if (hour >= 11 && hour < 16) {
    return {
      key: "lunch",
      greeting: "Good afternoon",
      label: "Lunch",
      emoji: "🍽️",
      chips: [
        { id: "ln_biryani", label: "Biryani Bowls", params: { cuisine: "Biryani", limit: 6 } },
        { id: "ln_north", label: "North Indian Thali", params: { cuisine: "North Indian", max_price: 400, limit: 6 } },
        { id: "ln_budget", label: "Lunch under ₹250", params: { max_price: 250, limit: 6 } },
      ],
    };
  }
  if (hour >= 16 && hour < 19) {
    return {
      key: "snacks",
      greeting: "Good evening",
      label: "Evening Snacks",
      emoji: "☕",
      chips: [
        { id: "sn_street", label: "Crispy Street Food", params: { cuisine: "Street Food", max_price: 250, limit: 6 } },
        { id: "sn_spicy", label: "Hot & Spicy Bites", params: { min_spice_level: 3, max_price: 300, limit: 6 } },
        { id: "sn_sweet", label: "Sweet Treats", params: { cuisine: "Desserts", limit: 6 } },
      ],
    };
  }
  if (hour >= 19 && hour < 23) {
    return {
      key: "dinner",
      greeting: "Good evening",
      label: "Dinner",
      emoji: "🌙",
      chips: [
        { id: "dn_comfort", label: "Comfort Dinner", params: { max_spice_level: 2, min_rating: 4.0, limit: 6 } },
        { id: "dn_biryani", label: "Top Biryani", params: { cuisine: "Biryani", min_rating: 4.0, limit: 6 } },
        { id: "dn_chinese", label: "Chinese Night", params: { cuisine: "Chinese", limit: 6 } },
      ],
    };
  }
  return {
    key: "late_night",
    greeting: "Late night craving?",
    label: "Late Night",
    emoji: "🌌",
    chips: [
      { id: "lt_fast", label: "Fastest Delivery", params: { max_eta_minutes: 30, limit: 6 } },
      { id: "lt_spicy", label: "Spicy Cravings", params: { min_spice_level: 3, limit: 6 } },
      { id: "lt_dessert", label: "Midnight Dessert", params: { cuisine: "Desserts", limit: 6 } },
    ],
  };
}

export async function fetchCityWeather(city = "Bengaluru") {
  const key = String(city || "bengaluru").trim().toLowerCase();
  const coords = CITY_COORDS[key] || CITY_COORDS.bengaluru;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,weather_code&timezone=auto`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Weather unavailable");
  const data = await res.json();
  const temp = Math.round(Number(data?.current?.temperature_2m));
  const wmo = Number(data?.current?.weather_code ?? 0);
  const info = mapWmoCode(wmo);
  return {
    temperatureC: Number.isFinite(temp) ? temp : null,
    ...info,
  };
}

export function buildMoodHeadline(period, weather) {
  if (weather?.kind === "rain") {
    return {
      headline: `Rainy ${period.label.toLowerCase()} vibes`,
      subtitle: "Perfect for hot, crispy comfort food delivered fast.",
      chips: [
        { id: "wx_hot", label: "Hot & Spicy", params: { min_spice_level: 3, limit: 6 } },
        { id: "wx_street", label: "Crispy Snacks", params: { cuisine: "Street Food", max_price: 300, limit: 6 } },
        { id: "wx_fast", label: "Fast Comfort", params: { max_eta_minutes: 30, max_price: 350, limit: 6 } },
      ],
    };
  }
  if (weather && Number.isFinite(weather.temperatureC) && weather.temperatureC >= 31) {
    return {
      headline: `Warm ${weather.temperatureC}°C ${period.label.toLowerCase()}`,
      subtitle: "Cool off with refreshing bowls, light meals & chilled treats.",
      chips: [
        { id: "wx_cool", label: "Chilled Desserts", params: { cuisine: "Desserts", limit: 6 } },
        { id: "wx_light", label: "Light & Healthy", params: { cuisine: "Healthy", max_price: 350, limit: 6 } },
        ...period.chips.slice(0, 1),
      ],
    };
  }
  const hasTemp = weather && Number.isFinite(weather.temperatureC);
  return {
    headline: `${period.greeting} — ${period.label} picks`,
    subtitle: `Curated for right now${hasTemp ? ` (${weather.temperatureC}°C, ${weather.label})` : ""}.`,
    chips: period.chips,
  };
}
