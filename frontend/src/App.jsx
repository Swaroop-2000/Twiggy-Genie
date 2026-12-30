import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  deleteChatSession,
  fetchCart,
  fetchChatSessions,
  getProfile,
  listMyGroupOrders,
  listOrders,
  renameChatSession,
  setChatSessionPinned,
  updateCartItem,
  upsertChatSession,
} from "./api";
import CartDrawer from "./components/CartDrawer";
import BudgetMealModal from "./components/BudgetMealModal";
import ChatHistoryDrawer from "./components/ChatHistoryDrawer";
import GenieLogo from "./components/GenieLogo";
import GroupOrderModal from "./components/GroupOrderModal";
import LogoutModal from "./components/LogoutModal";
import {
  IconBag,
  IconChat,
  IconClose,
  IconCompass,
  IconReceipt,
  IconSliders,
  IconSparkles,
} from "./components/Icons";
import ProfileModal from "./components/ProfileModal";
import Sidebar from "./components/Sidebar";
import ToastContainer from "./components/Toast";
import AuthPage from "./pages/AuthPage";
import ChatPage from "./pages/ChatPage";
import ExplorePage from "./pages/ExplorePage";
import GroupOrderPage from "./pages/GroupOrderPage";
import OrdersPage from "./pages/OrdersPage";
import ShowcasePage from "./pages/ShowcasePage";
import {
  autoTitleFromMessage,
  createChatSession,
  loadChatSessions,
  saveChatSessions,
  sessionHasUserMessage,
} from "./utils/chatHistory";

const TOKEN_KEY = "twiggy_token";

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || "");
  const [user, setUser] = useState(null);
  const [activeTab, setActiveTab] = useState("showcase");
  const [cart, setCart] = useState({ is_empty: true, items: [] });
  const [cartLoading, setCartLoading] = useState(false);
  const [latestOrder, setLatestOrder] = useState(null);
  const [activeOrderCount, setActiveOrderCount] = useState(0);
  const [showProfile, setShowProfile] = useState(false);
  const [needsSafetySetup, setNeedsSafetySetup] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showChatHistory, setShowChatHistory] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showGroupOrder, setShowGroupOrder] = useState(false);
  const [minimizedGroup, setMinimizedGroup] = useState(null);
  const [showBudgetBuilder, setShowBudgetBuilder] = useState(false);
  const [openGroupRoomsCount, setOpenGroupRoomsCount] = useState(0);
  const [cachedGroupRooms, setCachedGroupRooms] = useState([]);
  const [groupCode, setGroupCode] = useState(() => {
    try {
      return (new URLSearchParams(window.location.search).get("group") || "").trim().toUpperCase();
    } catch {
      return "";
    }
  });

  const refreshOpenGroupCount = useCallback(async () => {
    if (!token) {
      setOpenGroupRoomsCount(0);
      setCachedGroupRooms([]);
      return;
    }
    try {
      const res = await listMyGroupOrders(token);
      const list = Array.isArray(res?.groups) ? res.groups : [];
      setCachedGroupRooms(list);
      setOpenGroupRoomsCount(list.filter((g) => g.status === "OPEN").length);
    } catch {
      // ignore
    }
  }, [token]);

  useEffect(() => {
    refreshOpenGroupCount();
  }, [refreshOpenGroupCount, showGroupOrder]);
  const [loadingSession, setLoadingSession] = useState(Boolean(token));
  const [chatSessions, setChatSessions] = useState([]);
  const [activeChatId, setActiveChatId] = useState("");
  const [toasts, setToasts] = useState([]);
  const toastSeq = useRef(0);
  const syncTimerRef = useRef(null);
  const hydratedUserRef = useRef("");

  const notify = useCallback(({ type = "info", title, message }) => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-3), { id, type, title, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Hydrate per-user chat history from Neon/DB (with localStorage fallback)
  useEffect(() => {
    if (!user?.id || !token) {
      setChatSessions([]);
      setActiveChatId("");
      hydratedUserRef.current = "";
      return;
    }
    let cancelled = false;
    (async () => {
      let saved = [];
      try {
        const res = await fetchChatSessions(token, 30);
        saved = Array.isArray(res?.sessions) ? res.sessions : [];
      } catch {
        saved = loadChatSessions(user.id);
      }
      if (cancelled) return;
      const fresh = createChatSession(user);
      if (saved.length > 0) {
        setChatSessions([fresh, ...saved]);
      } else {
        setChatSessions([fresh]);
      }
      setActiveChatId(fresh.id);
      hydratedUserRef.current = user.id;
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, token]);

  // Persist non-empty chat sessions locally and debounce sync active session to DB
  useEffect(() => {
    if (!user?.id || chatSessions.length === 0 || hydratedUserRef.current !== user.id) return;
    saveChatSessions(user.id, chatSessions);

    const active = chatSessions.find((s) => s.id === activeChatId);
    if (!token || !active || !sessionHasUserMessage(active)) return;
    const isStreaming = (active.messages || []).some((m) => m?.streaming);
    if (isStreaming) return;

    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      upsertChatSession(token, active).catch(() => {
        // Keep local copy safe even if network hiccups
      });
    }, 550);

    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [user?.id, token, chatSessions, activeChatId]);

  const handleNewChat = useCallback(() => {
    if (!user) return;
    setChatSessions((prev) => {
      const existingBlank = prev.find((s) => !sessionHasUserMessage(s));
      if (existingBlank) {
        setActiveChatId(existingBlank.id);
        return prev;
      }
      const fresh = createChatSession(user);
      setActiveChatId(fresh.id);
      return [fresh, ...prev];
    });
    setActiveTab("chat");
  }, [user]);

  const handleSelectChat = useCallback((id) => {
    setActiveChatId(id);
    setActiveTab("chat");
  }, []);

  const handleRenameChat = useCallback(
    (id, nextTitle) => {
      const clean = String(nextTitle || "").trim();
      if (!clean) return;
      const truncated = clean.slice(0, 60);
      setChatSessions((prev) =>
        prev.map((s) =>
          s.id === id
            ? { ...s, title: truncated, titleEdited: true, updatedAt: new Date().toISOString() }
            : s
        )
      );
      if (token) {
        renameChatSession(token, id, truncated).catch(() => {
          // If session wasn't synced yet, next upsert persists the new title
        });
      }
    },
    [token]
  );

  const handleTogglePinChat = useCallback(
    (id) => {
      let nextPinned = false;
      setChatSessions((prev) =>
        prev.map((s) => {
          if (s.id !== id) return s;
          nextPinned = !Boolean(s.isPinned);
          return { ...s, isPinned: nextPinned };
        })
      );
      if (token) {
        setChatSessionPinned(token, id, nextPinned).catch(() => {
          setChatSessions((prev) =>
            prev.map((s) => (s.id === id ? { ...s, isPinned: !nextPinned } : s))
          );
          notify?.({ type: "error", title: "Pin failed", message: "Could not sync pin status." });
        });
      }
    },
    [token, notify]
  );

  const handleDeleteChat = useCallback(
    (id) => {
      setChatSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== id);
        if (remaining.length === 0 && user) {
          const fresh = createChatSession(user);
          setActiveChatId(fresh.id);
          return [fresh];
        }
        if (activeChatId === id && remaining.length > 0) {
          setActiveChatId(remaining[0].id);
        }
        return remaining;
      });
      if (token) {
        deleteChatSession(token, id).catch(() => {
          // ignore if session was only local
        });
      }
      notify({ type: "info", message: "Chat deleted." });
    },
    [activeChatId, token, user, notify]
  );

  const handleUpdateChatMessages = useCallback((sessionId, updater) => {
    setChatSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const nextMessages =
          typeof updater === "function" ? updater(s.messages) : updater;
        const firstUser = nextMessages.find((m) => m?.role === "user" && m?.content);
        const shouldAutoTitle = !s.titleEdited && s.title === "New chat" && firstUser;
        return {
          ...s,
          messages: nextMessages,
          title: shouldAutoTitle ? autoTitleFromMessage(firstUser.content) : s.title,
          updatedAt: new Date().toISOString(),
        };
      })
    );
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken("");
    setUser(null);
    setCart({ is_empty: true, items: [] });
    setLatestOrder(null);
    setActiveOrderCount(0);
    setChatSessions([]);
    setActiveChatId("");
    setActiveTab("showcase");
  }, []);

  useEffect(() => {
    if (!token) {
      setLoadingSession(false);
      return;
    }
    let cancelled = false;
    setCartLoading(true);
    (async () => {
      try {
        const [prof, currentCart, ordersResp] = await Promise.all([
          getProfile(token),
          fetchCart(token),
          listOrders(token),
        ]);
        if (cancelled) return;
        setUser(prof);
        setCart(currentCart);
        try {
          if (localStorage.getItem(`twiggy_needs_safety_setup_${prof.id}`) === "true") {
            setNeedsSafetySetup(true);
          }
        } catch {
          // ignore storage errors
        }
        const allOrders = ordersResp.orders || [];
        setActiveOrderCount(
          allOrders.filter((o) => !["DELIVERED", "CANCELLED"].includes(o.status)).length
        );
        if (allOrders.length) setLatestOrder(allOrders[0]);
      } catch {
        if (!cancelled) logout();
      } finally {
        if (!cancelled) {
          setLoadingSession(false);
          setCartLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, logout]);

  const handleAuthSuccess = (newToken, newUser, meta = {}) => {
    localStorage.setItem(TOKEN_KEY, newToken);
    setToken(newToken);
    setUser(newUser);
    setActiveTab("showcase");
    if (meta?.isNewUser && newUser?.id) {
      try {
        localStorage.setItem(`twiggy_needs_safety_setup_${newUser.id}`, "true");
      } catch {
        // ignore storage errors
      }
      setNeedsSafetySetup(true);
      notify({
        type: "info",
        title: `Welcome, ${newUser.name}!`,
        message: "Please complete your safety profile to get started.",
      });
    } else {
      notify({
        type: "success",
        title: `Welcome, ${newUser.name}!`,
        message: `Safety rules active for ${newUser.diet} diet in ${newUser.city}.`,
      });
    }
  };

  const handleCompleteSafetySetup = (updatedUser) => {
    setUser(updatedUser);
    setNeedsSafetySetup(false);
    try {
      if (updatedUser?.id) {
        localStorage.removeItem(`twiggy_needs_safety_setup_${updatedUser.id}`);
      }
    } catch {
      // ignore storage errors
    }
  };

  const handleShowcaseAddDish = useCallback(
    async (dish) => {
      try {
        const updatedCart = await updateCartItem(token, dish.id, 1);
        setCart(updatedCart);
        notify({
          type: "success",
          title: "Added to cart",
          message: `${dish.name} (₹${dish.price})`,
        });
        setActiveTab("explore");
      } catch (err) {
        notify({
          type: "error",
          title: err.code === "MIXED_RESTAURANT_CART" ? "Single-restaurant cart" : "Blocked by guardrail",
          message: err.message,
        });
      }
    },
    [token, notify]
  );

  const handleOrderPlaced = useCallback((order) => {
    setLatestOrder(order);
    setActiveOrderCount((c) => c + 1);
    setActiveTab("orders");
  }, []);

  if (groupCode) {
    return (
      <>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        <GroupOrderPage
          code={groupCode}
          user={user}
          onNotify={notify}
          onExit={() => {
            const url = new URL(window.location.href);
            const wasHost = url.searchParams.get("as") === "host";
            url.searchParams.delete("group");
            url.searchParams.delete("as");
            window.history.replaceState({}, "", url.toString());
            setGroupCode("");
            if (wasHost) {
              setActiveTab((prev) => (prev === "showcase" ? "chat" : prev));
              setShowGroupOrder(true);
            }
          }}
        />
      </>
    );
  }

  if (loadingSession) {
    return (
      <div className="boot-screen">
        <div className="boot-card">
          <div className="brand-mark lg is-genie-logo">
            <GenieLogo size={54} mode="thinking" />
          </div>
          <span className="muted">Loading Twiggy Genie...</span>
        </div>
      </div>
    );
  }

  if (!token || !user) {
    return (
      <>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        <AuthPage onAuthSuccess={handleAuthSuccess} />
      </>
    );
  }

  const cartCount = (cart?.items || []).reduce((s, it) => s + (it.quantity || 0), 0);

  // Full-bleed cinematic Showcase landing right after Sign in / Create account (NO sidebar or cart rail)
  if (activeTab === "showcase") {
    return (
      <>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        <ShowcasePage
          token={token}
          user={user}
          cartCount={cartCount}
          activeOrderCount={activeOrderCount}
          onNavigate={setActiveTab}
          onAddDish={handleShowcaseAddDish}
          onOpenLogout={() => setShowLogoutConfirm(true)}
        />
        <LogoutModal
          open={showLogoutConfirm}
          user={user}
          onCancel={() => setShowLogoutConfirm(false)}
          onConfirm={() => {
            setShowLogoutConfirm(false);
            logout();
          }}
        />
        <AnimatePresence>
          {needsSafetySetup && (
            <ProfileModal
              key="required-safety-modal-showcase"
              token={token}
              user={user}
              required={true}
              onSaved={handleCompleteSafetySetup}
              onNotify={notify}
            />
          )}
        </AnimatePresence>
      </>
    );
  }

  return (
    <div className="saas-shell">
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      {/* Mobile Header */}
      <header className="mobile-topbar">
        <div className="row-gap-sm">
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setShowMobileMenu(true)}
            aria-label="Open menu"
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="4" y1="6.5" x2="20" y2="6.5" />
              <line x1="4" y1="12" x2="20" y2="12" />
              <line x1="4" y1="17.5" x2="15" y2="17.5" />
            </svg>
          </button>
          <div className="brand-mark is-genie-logo">
            <GenieLogo size={30} mode="idle" glow={false} />
          </div>
          <strong>Twiggy Genie</strong>
          <span className="pill emerald">{user.diet}</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setShowProfile(true)}
          aria-label="Edit safety profile"
        >
          <IconSliders size={18} />
        </button>
      </header>

      {/* Mobile Slide-Out Sidebar Drawer (100% parity with desktop Sidebar) */}
      <AnimatePresence>
        {showMobileMenu && (
          <motion.div
            className="mobile-sidebar-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setShowMobileMenu(false)}
          >
            <motion.div
              className="mobile-sidebar-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="Navigation menu"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="mobile-sidebar-close"
                onClick={() => setShowMobileMenu(false)}
                aria-label="Close menu"
              >
                <IconClose size={16} />
              </button>
              <Sidebar
                mobileDrawer
                activeTab={activeTab}
                onSelectTab={(tab) => {
                  setActiveTab(tab);
                  setShowMobileMenu(false);
                }}
                user={user}
                activeOrderCount={activeOrderCount}
                chatSessions={chatSessions}
                activeChatId={activeChatId}
                historyOpen={showChatHistory}
                onNewChat={() => {
                  handleNewChat();
                  setShowMobileMenu(false);
                }}
                onOpenHistory={() => {
                  setShowMobileMenu(false);
                  setShowChatHistory(true);
                }}
                onSelectChat={(id) => {
                  handleSelectChat(id);
                  setShowMobileMenu(false);
                }}
                onRenameChat={handleRenameChat}
                onTogglePinChat={handleTogglePinChat}
                onDeleteChat={handleDeleteChat}
                onOpenProfile={() => {
                  setShowMobileMenu(false);
                  setShowProfile(true);
                }}
                onLogout={() => {
                  setShowMobileMenu(false);
                  setShowLogoutConfirm(true);
                }}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Desktop Sidebar */}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        user={user}
        activeOrderCount={activeOrderCount}
        chatSessions={chatSessions}
        activeChatId={activeChatId}
        historyOpen={showChatHistory}
        onNewChat={handleNewChat}
        onOpenHistory={() => setShowChatHistory((v) => !v)}
        onOpenProfile={() => setShowProfile(true)}
        onLogout={() => setShowLogoutConfirm(true)}
      />

      <ChatHistoryDrawer
        open={showChatHistory}
        sessions={chatSessions}
        activeChatId={activeChatId}
        onClose={() => setShowChatHistory(false)}
        onSelectChat={handleSelectChat}
        onNewChat={handleNewChat}
        onRenameChat={handleRenameChat}
        onTogglePinChat={handleTogglePinChat}
        onDeleteChat={handleDeleteChat}
      />

      {/* Main Content */}
      <main className="workspace-main">
        {activeTab === "chat" && (
          <ChatPage
            key={activeChatId || "default-chat"}
            token={token}
            user={user}
            session={chatSessions.find((s) => s.id === activeChatId) || chatSessions[0] || null}
            onUpdateMessages={handleUpdateChatMessages}
            onCartUpdate={setCart}
            onOrderPlaced={handleOrderPlaced}
            onUserUpdate={setUser}
            onOpenBudgetBuilder={() => setShowBudgetBuilder(true)}
            onNotify={notify}
          />
        )}
        {activeTab === "explore" && (
          <ExplorePage
            token={token}
            user={user}
            cart={cart}
            onCartUpdate={setCart}
            onNotify={notify}
          />
        )}
        {activeTab === "orders" && (
          <OrdersPage
            token={token}
            latestOrder={latestOrder}
            onCartUpdate={setCart}
            onNotify={notify}
            onNavigateChat={() => setActiveTab("chat")}
          />
        )}
        {activeTab === "cart" && (
          <CartDrawer
            token={token}
            cart={cart}
            loading={cartLoading}
            onCartUpdate={setCart}
            onOrderPlaced={handleOrderPlaced}
            onNotify={notify}
            onNavigateExplore={() => setActiveTab("explore")}
            onOpenGroupOrder={() => setShowGroupOrder(true)}
            openGroupRoomsCount={openGroupRoomsCount}
            minimizedGroup={minimizedGroup}
            className="mobile-visible"
          />
        )}
      </main>

      {/* Desktop Persistent Cart Rail */}
      <CartDrawer
        token={token}
        cart={cart}
        loading={cartLoading}
        onCartUpdate={setCart}
        onOrderPlaced={handleOrderPlaced}
        onNotify={notify}
        onNavigateExplore={() => setActiveTab("explore")}
        onOpenGroupOrder={() => setShowGroupOrder(true)}
        openGroupRoomsCount={openGroupRoomsCount}
        minimizedGroup={minimizedGroup}
      />

      <BudgetMealModal
        open={showBudgetBuilder}
        token={token}
        user={user}
        onClose={() => setShowBudgetBuilder(false)}
        onCartUpdate={setCart}
        onNotify={notify}
      />

      <GroupOrderModal
        open={showGroupOrder}
        token={token}
        cart={cart}
        initialRooms={cachedGroupRooms}
        onRoomsChange={(nextRooms) => {
          setCachedGroupRooms(nextRooms);
          setOpenGroupRoomsCount(nextRooms.filter((g) => g.status === "OPEN").length);
        }}
        onOpenRoom={(code) => {
          const url = new URL(window.location.href);
          url.searchParams.set("group", code);
          url.searchParams.set("as", "host");
          window.history.replaceState({}, "", url.toString());
          setShowGroupOrder(false);
          setGroupCode(code);
        }}
        onMinimizedChange={setMinimizedGroup}
        onClose={() => {
          setShowGroupOrder(false);
          refreshOpenGroupCount();
        }}
        onCartUpdate={setCart}
        onNotify={notify}
      />

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button
          type="button"
          className={activeTab === "showcase" ? "active" : ""}
          onClick={() => {
            setActiveTab("showcase");
            window.scrollTo({ top: 0, behavior: "instant" });
          }}
        >
          <svg
            width="19"
            height="19"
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
          <span>Home</span>
        </button>
        <button
          type="button"
          className={activeTab === "chat" ? "active" : ""}
          onClick={() => setActiveTab("chat")}
        >
          <IconChat size={19} />
          <span>Genie</span>
        </button>
        <button
          type="button"
          className={activeTab === "explore" ? "active" : ""}
          onClick={() => setActiveTab("explore")}
        >
          <IconCompass size={19} />
          <span>Explore</span>
        </button>
        <button
          type="button"
          className={activeTab === "cart" ? "active" : ""}
          onClick={() => setActiveTab("cart")}
        >
          <IconBag size={19} />
          <span>Cart</span>
          {cartCount > 0 && <span className="mobile-badge">{cartCount}</span>}
        </button>
        <button
          type="button"
          className={activeTab === "orders" ? "active" : ""}
          onClick={() => setActiveTab("orders")}
        >
          <IconReceipt size={19} />
          <span>Orders</span>
          {activeOrderCount > 0 && <span className="mobile-badge orders">{activeOrderCount}</span>}
        </button>
      </nav>

      <AnimatePresence>
        {(showProfile || needsSafetySetup) && (
          <ProfileModal
            key="profile-modal"
            token={token}
            user={user}
            required={needsSafetySetup}
            onClose={() => {
              if (!needsSafetySetup) setShowProfile(false);
            }}
            onSaved={(u) => {
              if (needsSafetySetup) handleCompleteSafetySetup(u);
              else setUser(u);
            }}
            onNotify={notify}
          />
        )}
      </AnimatePresence>

      <LogoutModal
        open={showLogoutConfirm}
        user={user}
        onCancel={() => setShowLogoutConfirm(false)}
        onConfirm={() => {
          setShowLogoutConfirm(false);
          logout();
        }}
      />
    </div>
  );
}
