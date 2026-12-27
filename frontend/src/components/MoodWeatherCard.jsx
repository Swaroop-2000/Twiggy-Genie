import React, { useEffect, useState } from "react";
import {
  buildMoodHeadline,
  fetchCityWeather,
  getTimePeriod,
} from "../utils/moodSuggestions";
import { IconSparkles } from "./Icons";

export default function MoodWeatherCard({
  city,
  busy,
  onSelectChip,
}) {
  const [weather, setWeather] = useState(null);
  const period = getTimePeriod();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const w = await fetchCityWeather(city);
        if (!cancelled) setWeather(w);
      } catch {
        // Gracefully fall back to time-of-day suggestions only
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [city]);

  const mood = buildMoodHeadline(period, weather);

  return (
    <section className="mood-card" aria-label="Time and weather food suggestions">
      <div className="mood-card-top">
        <div className="mood-card-eyebrow">
          <span className="mood-emoji" aria-hidden="true">
            {weather?.emoji || period.emoji}
          </span>
          <span>
            {period.label}
            {weather?.temperatureC !== null && weather?.temperatureC !== undefined
              ? ` · ${weather.temperatureC}°C ${weather.label}`
              : ""}
            {city ? ` · ${city}` : ""}
          </span>
        </div>
        <span className="mood-live-pill">
          <IconSparkles size={10} /> Smart Picks
        </span>
      </div>

      <div className="mood-card-title">{mood.headline}</div>
      <div className="mood-card-sub">{mood.subtitle}</div>

      <div className="mood-chips-row">
        {mood.chips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            className="mood-chip"
            disabled={busy}
            onClick={() => onSelectChip?.(chip)}
          >
            {chip.label}
          </button>
        ))}
      </div>
    </section>
  );
}
