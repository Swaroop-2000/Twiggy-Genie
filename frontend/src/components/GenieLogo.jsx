import React, { useId } from "react";

/**
 * Twiggy Genie — "G · Sovereign Cloche" animated luxury brand mark.
 * Modes: "idle" | "thinking" | "speaking"
 */
export default function GenieLogo({
  size = 34,
  mode = "idle",
  glow = true,
  className = "",
  label = "Twiggy Genie",
}) {
  const uid = useId().replace(/:/g, "");
  const gradId = `gl-champagne-${uid}`;
  const radius = Math.round(size * 0.3);
  const innerRadius = Math.max(2, radius - 1.5);
  const glyphSize = Math.round(size * 0.58);

  return (
    <span
      className={`genie-logo-badge mode-${mode} ${glow ? "has-glow" : ""} ${className}`}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: `${radius}px`,
      }}
      role="img"
      aria-label={label}
    >
      {glow && <span className="genie-logo-aura" aria-hidden="true" />}
      <span
        className="genie-logo-ring"
        style={{ borderRadius: `${radius}px` }}
        aria-hidden="true"
      >
        <span
          className="genie-logo-core"
          style={{ borderRadius: `${innerRadius}px` }}
        />
      </span>
      <span
        className="genie-logo-sheen-wrap"
        style={{ borderRadius: `${innerRadius}px` }}
        aria-hidden="true"
      >
        <span className="genie-logo-sheen" />
      </span>

      <svg
        className="genie-logo-glyph"
        width={glyphSize}
        height={glyphSize}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id={gradId}
            x1="10"
            y1="12"
            x2="38"
            y2="38"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#fff8eb" />
            <stop offset="48%" stopColor="#f5c16c" />
            <stop offset="100%" stopColor="#d97724" />
          </linearGradient>
        </defs>
        <circle cx="24" cy="14" r="2.2" fill={`url(#${gradId})`} />
        <path
          d="M11 31.5C11 23.8 16.8 17.8 24 17.8C31.2 17.8 37 23.8 37 31.5"
          stroke={`url(#${gradId})`}
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M16.5 29.5C17.4 25 20.3 22.3 24 22.3"
          stroke="#fff8eb"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.62"
        />
        <path
          d="M8.5 34.5H39.5"
          stroke={`url(#${gradId})`}
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <circle
          cx="38"
          cy="12"
          r="1.9"
          fill="#10b981"
          className="genie-logo-dot"
        />
      </svg>
    </span>
  );
}
