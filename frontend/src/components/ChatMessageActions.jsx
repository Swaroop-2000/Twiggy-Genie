import React, { useState } from "react";
import { IconCheck } from "./Icons";

export default function ChatMessageActions({
  content,
  isLatestAssistant,
  isWelcome,
  busy,
  isSpeaking,
  feedback,
  onToggleSpeak,
  onRegenerate,
  onFeedback,
  onNotify,
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const text = String(content || "").trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for non-HTTPS / restricted clipboard contexts
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        // ignore
      }
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    onNotify?.({ type: "info", message: "Copied to clipboard." });
  };

  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

  return (
    <div className="msg-actions-bar" role="toolbar" aria-label="Message actions">
      {/* Copy */}
      <button
        type="button"
        className={`msg-action-btn ${copied ? "copied" : ""}`}
        onClick={handleCopy}
        title={copied ? "Copied!" : "Copy response"}
        aria-label={copied ? "Copied!" : "Copy response"}
      >
        {copied ? (
          <>
            <IconCheck size={12} />
            <span className="msg-action-label">Copied!</span>
          </>
        ) : (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </svg>
        )}
      </button>

      {/* Read aloud (Text-to-Speech) */}
      {canSpeak && (
        <button
          type="button"
          className={`msg-action-btn ${isSpeaking ? "speaking" : ""}`}
          onClick={onToggleSpeak}
          title={isSpeaking ? "Stop reading" : "Read aloud"}
          aria-label={isSpeaking ? "Stop reading" : "Read aloud"}
          aria-pressed={isSpeaking}
        >
          {isSpeaking ? (
            <>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="6" width="12" height="12" rx="2" />
              </svg>
              <span className="msg-action-label">Stop</span>
            </>
          ) : (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
          )}
        </button>
      )}

      {/* Regenerate (latest non-welcome response) */}
      {isLatestAssistant && !isWelcome && (
        <button
          type="button"
          className="msg-action-btn"
          disabled={busy}
          onClick={onRegenerate}
          title="Regenerate response"
          aria-label="Regenerate response"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
            <path d="M21 3v5h-5" />
            <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
            <path d="M8 16H3v5" />
          </svg>
        </button>
      )}

      {/* Feedback (Thumbs up / down) */}
      {!isWelcome && (
        <>
          <span className="msg-actions-divider" aria-hidden="true" />
          <button
            type="button"
            className={`msg-action-btn ${feedback === "up" ? "fb-up" : ""}`}
            onClick={() => onFeedback("up")}
            title="Helpful response"
            aria-label="Thumbs up"
            aria-pressed={feedback === "up"}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill={feedback === "up" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 10v12" />
              <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
            </svg>
          </button>
          <button
            type="button"
            className={`msg-action-btn ${feedback === "down" ? "fb-down" : ""}`}
            onClick={() => onFeedback("down")}
            title="Needs improvement"
            aria-label="Thumbs down"
            aria-pressed={feedback === "down"}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill={feedback === "down" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 14V2" />
              <path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" />
            </svg>
          </button>
        </>
      )}
    </div>
  );
}
