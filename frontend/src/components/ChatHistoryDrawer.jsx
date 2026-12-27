import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { sessionHasUserMessage } from "../utils/chatHistory";
import { exportChatThread } from "../utils/chatPinExport";
import { IconChat, IconCheck, IconClose, IconSearch } from "./Icons";

function formatRelativeTime(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function getDateGroup(iso) {
  if (!iso) return "Earlier";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "Earlier";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400000;
  const startOfWeek = startOfToday - 6 * 86400000;
  const t = dt.getTime();
  if (t >= startOfToday) return "Today";
  if (t >= startOfYesterday) return "Yesterday";
  if (t >= startOfWeek) return "Last 7 days";
  return "Earlier";
}

function getSnippet(session, queryLower) {
  const msgs = Array.isArray(session?.messages) ? session.messages : [];
  if (queryLower) {
    const match = msgs.find((m) => String(m?.content || "").toLowerCase().includes(queryLower));
    if (match?.content) {
      return String(match.content).replace(/\*\*|\*/g, "").replace(/\s+/g, " ").trim();
    }
  }
  const lastAssistant = [...msgs].reverse().find((m) => m?.role === "assistant" && m?.content);
  if (lastAssistant?.content) {
    return String(lastAssistant.content).replace(/\*\*|\*/g, "").replace(/\s+/g, " ").trim();
  }
  const firstUser = msgs.find((m) => m?.role === "user" && m?.content);
  return firstUser?.content ? String(firstUser.content).trim() : "";
}

const GROUP_ORDER = ["Today", "Yesterday", "Last 7 days", "Earlier"];

export default function ChatHistoryDrawer({
  open,
  sessions = [],
  activeChatId = "",
  onClose,
  onSelectChat,
  onNewChat,
  onRenameChat,
  onTogglePinChat,
  onDeleteChat,
}) {
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState("");
  const [renameDraft, setRenameDraft] = useState("");
  const bodyRef = useRef(null);
  const savedScrollTopRef = useRef(0);

  useEffect(() => {
    if (!open) {
      setEditingId("");
      setRenameDraft("");
      return;
    }
    const restoreId = requestAnimationFrame(() => {
      if (bodyRef.current && savedScrollTopRef.current > 0) {
        bodyRef.current.scrollTop = savedScrollTopRef.current;
      }
    });
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !editingId) onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(restoreId);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, editingId, onClose]);

  const savedSessions = useMemo(
    () =>
      (sessions || [])
        .filter(sessionHasUserMessage)
        .sort((a, b) => {
          const aPin = a.isPinned ? 1 : 0;
          const bPin = b.isPinned ? 1 : 0;
          if (aPin !== bPin) return bPin - aPin;
          return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
        }),
    [sessions]
  );

  const queryLower = query.trim().toLowerCase();

  const filteredSessions = useMemo(() => {
    if (!queryLower) return savedSessions;
    return savedSessions.filter((s) => {
      if (String(s.title || "").toLowerCase().includes(queryLower)) return true;
      return (s.messages || []).some((m) =>
        String(m?.content || "").toLowerCase().includes(queryLower)
      );
    });
  }, [savedSessions, queryLower]);

  const grouped = useMemo(() => {
    const buckets = { Today: [], Yesterday: [], "Last 7 days": [], Earlier: [] };
    filteredSessions.forEach((s) => {
      const label = getDateGroup(s.updatedAt || s.createdAt);
      buckets[label].push(s);
    });
    return GROUP_ORDER.map((label) => ({ label, items: buckets[label] })).filter(
      (g) => g.items.length > 0
    );
  }, [filteredSessions]);

  const startRename = (e, session) => {
    e.stopPropagation();
    setEditingId(session.id);
    setRenameDraft(session.title || "");
  };

  const commitRename = (sessionId) => {
    const clean = renameDraft.trim();
    if (clean) onRenameChat?.(sessionId, clean);
    setEditingId("");
    setRenameDraft("");
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="chd-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Chat History"
        >
          <motion.aside
            className="chd-drawer chd-modal"
            initial={{ opacity: 0, scale: 0.95, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 10 }}
            transition={{ type: "spring", stiffness: 410, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="chd-head">
              <div className="chd-head-title">
                <h2>Chat History</h2>
                <span className="chd-count-pill">{savedSessions.length}</span>
              </div>
              <div className="chd-head-actions">
                <button
                  type="button"
                  className="chd-new-btn"
                  onClick={() => {
                    onNewChat?.();
                    onClose?.();
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  New
                </button>
                <button
                  type="button"
                  className="chd-close-btn"
                  onClick={onClose}
                  aria-label="Close chat history"
                >
                  <IconClose size={16} />
                </button>
              </div>
            </div>

            {/* Gemini-style live search bar */}
            <div className="chd-search-wrap">
              <div className="chd-search-box">
                <IconSearch size={15} />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search chats or messages..."
                  autoFocus
                  aria-label="Search chat history"
                />
                {query && (
                  <button
                    type="button"
                    className="chd-search-clear"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                  >
                    <IconClose size={13} />
                  </button>
                )}
              </div>
            </div>

            {/* Grouped Scrollable Thread List */}
            <div
              ref={bodyRef}
              className="chd-body"
              onScroll={(e) => {
                savedScrollTopRef.current = e.currentTarget.scrollTop;
              }}
            >
              {savedSessions.length === 0 ? (
                <div className="chd-empty">
                  <div className="chd-empty-icon">
                    <IconChat size={22} />
                  </div>
                  <h3>No saved chats yet</h3>
                  <p>Start a conversation with Genie and your threads will appear here.</p>
                  <button
                    type="button"
                    className="chd-empty-btn"
                    onClick={() => {
                      onNewChat?.();
                      onClose?.();
                    }}
                  >
                    Start a new chat
                  </button>
                </div>
              ) : filteredSessions.length === 0 ? (
                <div className="chd-empty">
                  <div className="chd-empty-icon">
                    <IconSearch size={20} />
                  </div>
                  <h3>No matching chats</h3>
                  <p>Nothing matched “{query.trim()}”.</p>
                  <button
                    type="button"
                    className="chd-empty-btn"
                    onClick={() => setQuery("")}
                  >
                    Clear search
                  </button>
                </div>
              ) : (
                grouped.map((group) => (
                  <div key={group.label} className="chd-group">
                    <div className="chd-group-label">{group.label}</div>
                    <div className="chd-list" role="list">
                      {group.items.map((session) => {
                        const isActive = session.id === activeChatId;
                        const isRenaming = editingId === session.id;
                        const snippet = getSnippet(session, queryLower);
                        const turnCount = (session.messages || []).filter(
                          (m) => m?.role === "user"
                        ).length;

                        return (
                          <div
                            key={session.id}
                            role="listitem"
                            className={`chd-item ${isActive ? "active" : ""}`}
                            onClick={() => {
                              if (!isRenaming) {
                                onSelectChat?.(session.id);
                                onClose?.();
                              }
                            }}
                          >
                            {isRenaming ? (
                              <div
                                className="chd-rename-wrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="text"
                                  className="chd-rename-input"
                                  value={renameDraft}
                                  maxLength={60}
                                  autoFocus
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      commitRename(session.id);
                                    } else if (e.key === "Escape") {
                                      setEditingId("");
                                      setRenameDraft("");
                                    }
                                  }}
                                  onBlur={() => commitRename(session.id)}
                                  aria-label="Rename chat title"
                                />
                                <button
                                  type="button"
                                  className="gs-hist-icon-btn confirm"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => commitRename(session.id)}
                                  title="Save title"
                                  aria-label="Save title"
                                >
                                  <IconCheck size={12} />
                                </button>
                                <button
                                  type="button"
                                  className="gs-hist-icon-btn"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => {
                                    setEditingId("");
                                    setRenameDraft("");
                                  }}
                                  title="Cancel"
                                  aria-label="Cancel rename"
                                >
                                  <IconClose size={12} />
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="chd-item-icon">
                                  <IconChat size={14} />
                                </div>
                                <div className="chd-item-main">
                                  <div className="chd-item-top">
                                    <span className="chd-item-title" title={session.title}>
                                      {session.isPinned && (
                                        <span
                                          className="chd-pin-badge"
                                          title="Pinned"
                                          aria-label="Pinned"
                                        >
                                          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
                                            <path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 1 1 0 0 0 1-1V4a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1 1 1 0 0 1 1 1z" />
                                          </svg>
                                        </span>
                                      )}
                                      {session.title}
                                    </span>
                                    <span className="chd-item-time">
                                      {formatRelativeTime(session.updatedAt || session.createdAt)}
                                    </span>
                                  </div>
                                  {snippet && (
                                    <div className="chd-item-snippet">{snippet}</div>
                                  )}
                                  <div className="chd-item-meta">
                                    {turnCount} prompt{turnCount === 1 ? "" : "s"}
                                    {isActive && (
                                      <span className="chd-active-dot">· Active</span>
                                    )}
                                  </div>
                                </div>
                                <div className="chd-item-actions">
                                  <button
                                    type="button"
                                    className={`gs-hist-icon-btn pin ${session.isPinned ? "is-pinned" : ""}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onTogglePinChat?.(session.id);
                                    }}
                                    title={session.isPinned ? "Unpin chat" : "Pin chat"}
                                    aria-label={session.isPinned ? `Unpin ${session.title}` : `Pin ${session.title}`}
                                  >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill={session.isPinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M12 17v5" />
                                      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 1 1 0 0 0 1-1V4a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1 1 1 0 0 1 1 1z" />
                                    </svg>
                                  </button>
                                  <button
                                    type="button"
                                    className="gs-hist-icon-btn export"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      exportChatThread(session);
                                    }}
                                    title="Export chat"
                                    aria-label={`Export ${session.title}`}
                                  >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                      <polyline points="7 10 12 15 17 10" />
                                      <line x1="12" y1="15" x2="12" y2="3" />
                                    </svg>
                                  </button>
                                  <button
                                    type="button"
                                    className="gs-hist-icon-btn rename"
                                    onClick={(e) => startRename(e, session)}
                                    title="Rename chat"
                                    aria-label={`Rename ${session.title}`}
                                  >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                                      <path d="m15 5 4 4" />
                                    </svg>
                                  </button>
                                  <button
                                    type="button"
                                    className="gs-hist-icon-btn delete"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onDeleteChat?.(session.id);
                                    }}
                                    title="Delete chat"
                                    aria-label={`Delete ${session.title}`}
                                  >
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M3 6h18" />
                                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                                      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                      <line x1="10" x2="10" y1="11" y2="17" />
                                      <line x1="14" x2="14" y1="11" y2="17" />
                                    </svg>
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="chd-foot">
              <span className="chd-foot-hint">
                <kbd>Esc</kbd> to close
              </span>
              <span className="chd-foot-hint">
                Click any thread to resume in Genie Chat
              </span>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
