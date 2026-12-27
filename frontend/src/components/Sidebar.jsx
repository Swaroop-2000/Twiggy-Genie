import React, { useRef, useState } from "react";
import { sessionHasUserMessage } from "../utils/chatHistory";
import { getPinnedChatIds, togglePinnedChatId } from "../utils/chatPinExport";
import ChatActionSheet from "./ChatActionSheet";
import GenieLogo from "./GenieLogo";
import {
  IconCompass,
  IconLogout,
  IconReceipt,
  IconSearch,
  IconShield,
  IconSliders,
  IconSparkles,
} from "./Icons";

const NAV_ITEMS = [
  { id: "explore", label: "Explore Menus", icon: IconCompass },
  { id: "orders", label: "Orders", icon: IconReceipt },
];

export default function Sidebar({
  activeTab,
  onSelectTab,
  user,
  activeOrderCount,
  chatSessions = [],
  activeChatId = "",
  historyOpen = false,
  onNewChat,
  onOpenHistory,
  onSelectChat,
  onRenameChat,
  onTogglePinChat,
  onDeleteChat,
  onOpenProfile,
  onLogout,
  mobileDrawer = false,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [pinnedIds, setPinnedIds] = useState(() => getPinnedChatIds());
  const [actionSession, setActionSession] = useState(null);
  const longPressTimerRef = useRef(null);
  const touchStartRef = useRef({ x: 0, y: 0 });
  const didLongPressRef = useRef(false);

  const isThreadPinned = (t) =>
    typeof t?.isPinned === "boolean" ? t.isPinned : pinnedIds.includes(t?.id);

  const savedThreads = chatSessions.filter(sessionHasUserMessage);
  const orderedThreads = [...savedThreads].sort((a, b) => {
    const aPin = isThreadPinned(a) ? 1 : 0;
    const bPin = isThreadPinned(b) ? 1 : 0;
    if (aPin !== bPin) return bPin - aPin;
    return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
  });

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleThreadTouchStart = (e, thread) => {
    didLongPressRef.current = false;
    const t = e.touches?.[0];
    if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      didLongPressRef.current = true;
      navigator.vibrate?.(12);
      setActionSession(thread);
    }, 450);
  };

  const handleThreadTouchMove = (e) => {
    const t = e.touches?.[0];
    if (!t) return;
    if (
      Math.abs(t.clientX - touchStartRef.current.x) > 8 ||
      Math.abs(t.clientY - touchStartRef.current.y) > 8
    ) {
      clearLongPress();
    }
  };

  const handleTogglePin = (chatId) => {
    if (onTogglePinChat) {
      onTogglePinChat(chatId);
      return;
    }
    const { pinnedIds: next } = togglePinnedChatId(chatId);
    setPinnedIds(next);
  };

  const dietLabel =
    user.diet === "nonveg"
      ? "Non-Veg"
      : user.diet.charAt(0).toUpperCase() + user.diet.slice(1);

  return (
    <aside className={`glass-sidebar-wrap ${collapsed ? "is-collapsed" : ""}`}>
      <div className={`glass-sidebar ${collapsed ? "collapsed" : ""}`}>
        {/* Floating circular collapse/expand chevron on the outer edge (matches reference) */}
        <button
          type="button"
          className="gs-collapse-btn"
          onClick={() => setCollapsed((c) => !c)}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
              transform: collapsed ? "rotate(180deg)" : "rotate(0deg)",
              transition: "transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>

        {/* Brand Lockup */}
        <div className="gs-brand">
          <div className="brand-mark gs-brand-mark is-genie-logo">
            <GenieLogo size={36} mode="idle" glow={false} />
          </div>
          {!collapsed && (
            <div className="gs-brand-text">
              <div className="gs-brand-name">Twiggy Genie</div>
              <div className="gs-brand-sub">AI Food Commerce</div>
            </div>
          )}
        </div>

        {/* Glowing AI Quick-Prompt Pill (starts a fresh Genie Chat) */}
        <button
          type="button"
          className="gs-ai-pill"
          onClick={() => (onNewChat ? onNewChat() : onSelectTab("chat"))}
          title="Start a new chat with Genie"
        >
          <span className="gs-ai-orb" aria-hidden="true">
            <IconSparkles size={12} />
          </span>
          {!collapsed && <span className="gs-ai-label">Ask Genie anything…</span>}
        </button>

        {/* Navigation Links + New Chat + Scrollable Chat History */}
        <nav className="gs-nav" aria-label="Primary navigation">
          {!collapsed && <div className="gs-section-label">{mobileDrawer ? "Chats" : "Menu"}</div>}

          {!mobileDrawer && (
            <button
              type="button"
              className={`gs-nav-item ${activeTab === "showcase" ? "active" : ""}`}
              onClick={() => {
                onSelectTab("showcase");
                window.scrollTo({ top: 0, behavior: "instant" });
              }}
              title={collapsed ? "Home" : undefined}
            >
              <span className="gs-nav-icon">
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 10.5 12 3l9 7.5" />
                  <path d="M5 9.8V20a1 1 0 0 0 1 1h4.5v-5.5a1.5 1.5 0 0 1 3 0V21H18a1 1 0 0 0 1-1V9.8" />
                </svg>
              </span>
              {!collapsed && <span className="gs-nav-label">Home</span>}
            </button>
          )}

          <button
            type="button"
            className={`gs-nav-item gs-newchat-btn ${historyOpen ? "active" : ""}`}
            onClick={() => onOpenHistory?.()}
            title={collapsed ? "Search Chats" : undefined}
          >
            <span className="gs-nav-icon">
              <IconSearch size={16} />
              {collapsed && savedThreads.length > 0 && (
                <span className="gs-dot-badge">{savedThreads.length}</span>
              )}
            </span>
            {!collapsed && <span className="gs-nav-label">Search Chats</span>}
            {!collapsed && savedThreads.length > 0 && (
              <span className="gs-pill-badge subtle">{savedThreads.length}</span>
            )}
          </button>

          {mobileDrawer && (
            <div className="gs-mobile-threads" role="list" aria-label="Recent chats">
              {orderedThreads.length > 0 ? (
                <>
                  <div className="gs-section-label gs-recent-label">
                    Recent · Hold for options
                  </div>
                  {orderedThreads.map((t) => {
                    const isActive = t.id === activeChatId && activeTab === "chat";
                    const isPinned = isThreadPinned(t);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="listitem"
                        className={`gs-mobile-thread-item ${isActive ? "active" : ""} ${
                          isPinned ? "pinned" : ""
                        }`}
                        onTouchStart={(e) => handleThreadTouchStart(e, t)}
                        onTouchMove={handleThreadTouchMove}
                        onTouchEnd={clearLongPress}
                        onTouchCancel={clearLongPress}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setActionSession(t);
                        }}
                        onClick={() => {
                          if (didLongPressRef.current) {
                            didLongPressRef.current = false;
                            return;
                          }
                          onSelectChat?.(t.id);
                        }}
                        title={t.title || "Untitled chat"}
                      >
                        {isPinned ? (
                          <span className="gs-pin-icon" aria-label="Pinned">
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 1 1 0 0 0 1-1V4a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1 1 1 0 0 1 1 1z" />
                            </svg>
                          </span>
                        ) : (
                          <span className="gs-thread-dot" aria-hidden="true" />
                        )}
                        <span className="gs-thread-title">{t.title || "Untitled chat"}</span>
                      </button>
                    );
                  })}
                </>
              ) : (
                <div className="gs-mobile-threads-empty">
                  No saved chats yet — tap above to start asking Genie.
                </div>
              )}
            </div>
          )}

          {!mobileDrawer &&
            NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`gs-nav-item ${isActive ? "active" : ""}`}
                  onClick={() => onSelectTab(id)}
                  title={collapsed ? label : undefined}
                >
                  <span className="gs-nav-icon">
                    <Icon size={17} />
                    {collapsed && id === "orders" && activeOrderCount > 0 && (
                      <span className="gs-dot-badge">{activeOrderCount}</span>
                    )}
                  </span>
                  {!collapsed && <span className="gs-nav-label">{label}</span>}
                  {!collapsed && id === "orders" && activeOrderCount > 0 && (
                    <span className="gs-pill-badge">{activeOrderCount}</span>
                  )}
                </button>
              );
            })}
        </nav>

        {/* Footer: Existing Guardrails Active Card + User Row */}
        <div className="gs-footer">
          {collapsed ? (
            <button
              type="button"
              className="gs-safety-mini"
              onClick={onOpenProfile}
              title={`Guardrails Active: ${dietLabel}, ₹${user.default_budget} cap${
                user.allergens?.length ? `, blocking ${user.allergens.join(", ")}` : ""
              }`}
              aria-label="Edit safety profile"
            >
              <IconShield size={16} />
            </button>
          ) : (
            <div className="gs-safety-card">
              <div className="gs-safety-head">
                <IconShield size={13} />
                <span>Guardrails Active</span>
              </div>
              <div className="gs-safety-meta">
                <span className="gs-tag emerald">{dietLabel}</span>
                <span className="gs-tag neutral">₹{user.default_budget} cap</span>
              </div>
              {user.allergens?.length > 0 ? (
                <div className="gs-safety-allergens">
                  Blocking: {user.allergens.join(", ")}
                </div>
              ) : (
                <div className="gs-safety-allergens muted">No blocked allergens</div>
              )}
              <button
                type="button"
                className="gs-safety-btn"
                onClick={onOpenProfile}
              >
                <IconSliders size={12} />
                Edit profile
              </button>
            </div>
          )}

          <div className={`gs-user-row ${collapsed ? "compact" : ""}`}>
            <button
              type="button"
              className="gs-user-profile-btn"
              onClick={onOpenProfile}
              title={collapsed ? `${user.name} · Edit profile` : "Open profile"}
              aria-label="Open profile"
            >
              <div className="gs-avatar">
                {user.avatar_url && !avatarFailed ? (
                  <img
                    key={user.avatar_url}
                    src={user.avatar_url}
                    alt={user.name || "Profile photo"}
                    onError={() => setAvatarFailed(true)}
                  />
                ) : (
                  (user.name || "U").slice(0, 1).toUpperCase()
                )}
              </div>
              {!collapsed && (
                <div className="gs-user-meta">
                  <div className="gs-user-name">{user.name}</div>
                  <div className="gs-user-city">{user.city}</div>
                </div>
              )}
            </button>
            <button
              type="button"
              className="gs-logout-btn"
              onClick={onLogout}
              title="Log out"
              aria-label="Log out"
            >
              <IconLogout size={15} />
            </button>
          </div>
        </div>
      </div>

      {mobileDrawer && (
        <ChatActionSheet
          session={actionSession}
          isPinned={Boolean(actionSession && isThreadPinned(actionSession))}
          onClose={() => setActionSession(null)}
          onTogglePin={handleTogglePin}
          onRename={onRenameChat}
          onDelete={onDeleteChat}
        />
      )}
    </aside>
  );
}
