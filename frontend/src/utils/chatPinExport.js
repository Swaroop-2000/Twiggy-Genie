const PINNED_KEY = "twiggy_pinned_chats";

export function getPinnedChatIds() {
  try {
    const raw = localStorage.getItem(PINNED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function togglePinnedChatId(chatId) {
  const current = getPinnedChatIds();
  const exists = current.includes(chatId);
  const next = exists ? current.filter((id) => id !== chatId) : [chatId, ...current];
  try {
    localStorage.setItem(PINNED_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return { pinnedIds: next, isPinned: !exists };
}

export function formatChatForExport(session) {
  const title = session?.title || "Twiggy Genie Chat";
  const updated = session?.updatedAt || session?.createdAt;
  const dateLine = updated ? new Date(updated).toLocaleString() : "";
  const msgs = Array.isArray(session?.messages) ? session.messages : [];
  const body = msgs
    .filter((m) => m && (m.content || "").trim())
    .map((m) => {
      const speaker = m.role === "user" ? "You" : "Genie";
      const text = String(m.content || "").replace(/\*\*|\*/g, "").trim();
      return `${speaker}:\n${text}`;
    })
    .join("\n\n---\n\n");

  return [`Twiggy Genie — ${title}`, dateLine, "", body || "(No messages)"].filter(
    (line, idx) => idx !== 1 || Boolean(line)
  ).join("\n");
}

export async function exportChatThread(session) {
  const text = formatChatForExport(session);
  const safeTitle = String(session?.title || "twiggy-chat")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "twiggy-chat";

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: session?.title || "Twiggy Genie Chat",
        text,
      });
      return "shared";
    } catch (err) {
      if (err?.name === "AbortError") return "cancelled";
      // fall through to file download
    }
  }

  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeTitle}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}
