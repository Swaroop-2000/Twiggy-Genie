const FEEDBACK_KEY = "twiggy_chat_feedback_v1";

function readAllFeedback() {
  try {
    const raw = localStorage.getItem(FEEDBACK_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function getFeedbackForMessage(key) {
  if (!key) return null;
  const map = readAllFeedback();
  return map[key]?.rating || null;
}

export function saveFeedbackForMessage(key, rating, contentSnippet = "") {
  if (!key) return;
  try {
    const map = readAllFeedback();
    if (!rating) {
      delete map[key];
    } else {
      map[key] = {
        rating, // "up" | "down"
        snippet: String(contentSnippet || "").slice(0, 140),
        timestamp: new Date().toISOString(),
      };
    }
    localStorage.setItem(FEEDBACK_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function stripMarkdownForSpeech(text) {
  return String(text || "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/`(.*?)`/g, "$1")
    .replace(/[#_~>]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
