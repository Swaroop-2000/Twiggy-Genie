const STORAGE_PREFIX = "twiggy_chat_sessions_v1_";
const MAX_SESSIONS = 30;

export function getWelcomeMessage(user) {
  const allergensText = user?.allergens?.length
    ? ` and free of ${user.allergens.join(", ")}`
    : "";
  return {
    role: "assistant",
    content: `Hi ${user?.name || "there"}! Tell me what you're craving in ${user?.city || "your city"}—I'll keep every suggestion ${user?.diet || "diet"}-safe${allergensText}. Try typing or tapping the mic for Hinglish voice ordering.`,
    toolCalls: [],
  };
}

export function createChatSession(user) {
  const now = new Date().toISOString();
  return {
    id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: "New chat",
    titleEdited: false,
    createdAt: now,
    updatedAt: now,
    messages: [getWelcomeMessage(user)],
  };
}

export function autoTitleFromMessage(text) {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "New chat";
  return clean.length > 42 ? `${clean.slice(0, 42).trim()}…` : clean;
}

export function sessionHasUserMessage(session) {
  return Array.isArray(session?.messages) && session.messages.some((m) => m?.role === "user");
}

function storageKey(userId) {
  return `${STORAGE_PREFIX}${userId || "anon"}`;
}

export function loadChatSessions(userId) {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s) => s && s.id && Array.isArray(s.messages));
  } catch {
    return [];
  }
}

export function saveChatSessions(userId, sessions) {
  try {
    // Only persist threads that actually have user messages (keeps storage tidy)
    const persistable = (sessions || [])
      .filter((s) => s && sessionHasUserMessage(s))
      .slice(0, MAX_SESSIONS);
    localStorage.setItem(storageKey(userId), JSON.stringify(persistable));
  } catch {
    // ignore quota/storage errors
  }
}
