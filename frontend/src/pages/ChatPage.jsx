import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  extractDocumentText,
  fetchChatFeedback,
  listOrders,
  saveChatFeedback,
  searchRestaurants,
  streamGenieChat,
  transcribeAudio,
  updateCartItem,
  updateProfile,
} from "../api";
import ChatAttachModal from "../components/ChatAttachModal";
import ChatDishCards from "../components/ChatDishCards";
import ChatMessageActions from "../components/ChatMessageActions";
import ChatOrderTracker from "../components/ChatOrderTracker";
import DishCustomizeModal from "../components/DishCustomizeModal";
import GenieLogo from "../components/GenieLogo";
import MoodWeatherCard from "../components/MoodWeatherCard";
import { computePreferenceMemory } from "../utils/preferenceMemory";
import {
  formatAttachmentsForPrompt,
  processSelectedFiles,
} from "../utils/chatAttachments";
import {
  getFeedbackForMessage,
  saveFeedbackForMessage,
  stripMarkdownForSpeech,
} from "../utils/chatFeedback";
import { reorderPastOrder } from "../utils/reorder";
import { renderRichMarkdown } from "../utils/renderMarkdown";
import {
  IconAlert,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconFlame,
  IconMic,
  IconReceipt,
  IconSend,
  IconSparkles,
  IconStar,
  IconStop,
  IconTool,
} from "../components/Icons";

const QUICK_FILTERS = [
  {
    id: "under_200",
    label: "Under ₹200",
    prompt: "Browse safe dishes under ₹200",
    params: { max_price: 200, open_only: true, limit: 8 },
  },
  {
    id: "pure_veg",
    label: "Pure Veg",
    prompt: "Browse pure veg safe dishes",
    params: { diet: "veg", open_only: true, limit: 8 },
  },
  {
    id: "bestsellers",
    label: "Bestsellers",
    prompt: "Browse top-rated bestsellers",
    params: { min_rating: 4.3, open_only: true, limit: 8 },
    icon: "star",
  },
  {
    id: "spicy",
    label: "Spicy",
    prompt: "Browse spicy dishes near me",
    params: { min_spice_level: 3, open_only: true, limit: 8 },
    icon: "flame",
  },
  {
    id: "fast_30",
    label: "Under 30 min",
    prompt: "Browse fast delivery dishes under 30 min",
    params: { max_eta_minutes: 30, open_only: true, limit: 8 },
  },
];

const QUICK_PROMPTS = [
  "Order something spicy under ₹300 in 30 mins",
  "Suggest a mild comfort meal under ₹400",
  "Preview my order",
];

function getFollowUpSuggestions(message) {
  if (!message || message.role !== "assistant") return [];
  const text = String(message.content || "").toLowerCase();
  const hasDishes = Array.isArray(message.dishes) && message.dishes.length > 0;

  if (message.isError || /blocked|guardrail|allergen|diet_violation|not finding|unavailable/.test(text)) {
    return [
      "Suggest safe alternatives",
      "Show top-rated options under ₹300",
      "Suggest a mild comfort meal",
    ];
  }
  if (/preview|confirmation_id|confirm|₹2,000|high-value/.test(text)) {
    return [
      "Yes, confirm my order",
      "Make it less spicy",
      "Show my cart",
    ];
  }
  if (/added .* to your cart|reordered from/.test(text)) {
    return [
      "Make it two",
      "Add a cold drink or lassi",
      "Preview my order",
    ];
  }
  if (hasDishes) {
    return [
      "Show options under ₹200",
      "Any Jain-friendly picks?",
      "Fastest delivery under 30 min",
    ];
  }
  return [
    "Show top-rated dishes under ₹300",
    "Something spicy in 30 minutes",
    "Preview my order",
  ];
}

function extractDishesFromToolResult(toolName, result) {
  if (!result || typeof result !== "object") return [];
  const extracted = [];

  if (toolName === "search_restaurants" && Array.isArray(result.restaurants)) {
    for (const r of result.restaurants) {
      const restName = r.name || "";
      const cuisine = r.cuisine || "";
      for (const d of r.top_matching_dishes || []) {
        if (!d?.id) continue;
        extracted.push({
          ...d,
          restaurant_id: r.id,
          restaurant_name: restName,
          cuisine,
        });
      }
    }
  } else if (toolName === "get_menu" && Array.isArray(result.dishes)) {
    const restName = result.restaurant?.name || "";
    const restId = result.restaurant?.id || "";
    const cuisine = result.restaurant?.cuisine || "";
    for (const d of result.dishes) {
      if (!d?.id) continue;
      extracted.push({
        ...d,
        restaurant_id: d.restaurant_id || restId,
        restaurant_name: restName,
        cuisine,
      });
    }
  }

  return extracted;
}

function normalizeDishBaseName(name = "") {
  return String(name || "")
    .toLowerCase()
    .replace(/\s*\((?:regular|large|medium|small|mini|half|full|combo|special|single|double|family|jumbo)\)\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mergeUniqueDishes(existing = [], incoming = [], maxCount = 30) {
  const seenIds = new Set(existing.map((d) => d.id));
  const seenBase = new Set(
    existing.map((d) => `${(d.restaurant_name || "").toLowerCase()}::${normalizeDishBaseName(d.name)}`)
  );
  const merged = [...existing];
  for (const d of incoming) {
    if (!d?.id || seenIds.has(d.id)) continue;
    const baseKey = `${(d.restaurant_name || "").toLowerCase()}::${normalizeDishBaseName(d.name)}`;
    if (seenBase.has(baseKey)) continue;
    seenIds.add(d.id);
    seenBase.add(baseKey);
    merged.push(d);
    if (merged.length >= maxCount) break;
  }
  return merged;
}

function syncDishesToReply(pool = [], replyText = "", maxCount = 6) {
  if (!Array.isArray(pool) || pool.length === 0) return [];
  const text = String(replyText || "").toLowerCase();
  if (!text) return pool.slice(0, maxCount);

  const scored = [];
  for (const d of pool) {
    const fullName = String(d.name || "").toLowerCase().trim();
    const baseName = normalizeDishBaseName(d.name);
    const restName = String(d.restaurant_name || "").toLowerCase().trim();
    let idx = fullName ? text.indexOf(fullName) : -1;
    let exactBonus = idx >= 0 ? 0 : 1;
    if (idx < 0 && baseName.length >= 3) {
      idx = text.indexOf(baseName);
    }
    if (idx < 0) continue;
    const restBonus = restName && text.includes(restName) ? 0 : 1;
    scored.push({ dish: d, idx, exactBonus, restBonus });
  }

  if (scored.length === 0) {
    return pool.slice(0, maxCount);
  }

  // Order by appearance in the reply so cards mirror the table/list 1:1
  scored.sort((a, b) => a.idx - b.idx || a.exactBonus - b.exactBonus || a.restBonus - b.restBonus);
  const seenBase = new Set();
  const result = [];
  for (const entry of scored) {
    const baseKey = `${(entry.dish.restaurant_name || "").toLowerCase()}::${normalizeDishBaseName(entry.dish.name)}`;
    if (seenBase.has(baseKey)) continue;
    seenBase.add(baseKey);
    result.push(entry.dish);
    if (result.length >= maxCount) break;
  }
  return result;
}

const TOOL_LABELS = {
  search_restaurants: "Searched restaurants",
  get_menu: "Checked menu",
  add_to_cart: "Updated cart",
  view_cart: "Viewed cart",
  preview_order: "Created order preview",
  place_order: "Placed order",
  track_order: "Checked order status",
  cancel_order: "Cancelled order",
};

function summarizeToolCall(tc) {
  const r = tc.result;
  if (!tc.done) return "Running...";
  if (tc.is_error) return r?.message || "Blocked by safety guardrail";
  if (!r) return "Completed";

  switch (tc.name) {
    case "search_restaurants":
      return `Found ${r.count ?? 0} safe match${r.count === 1 ? "" : "es"} in ${r.city || "your city"}`;
    case "get_menu": {
      const hidden = r.hidden_unsafe_dish_count || 0;
      const base = `${r.dish_count ?? 0} safe dishes at ${r.restaurant?.name || "restaurant"}`;
      return hidden > 0 ? `${base} (${hidden} unsafe hidden)` : base;
    }
    case "add_to_cart":
      return r.is_empty
        ? "Cart is now empty"
        : `Cart: ${r.items?.length || 0} item(s) · ₹${r.total_amount}`;
    case "view_cart":
      return r.is_empty ? "Cart is empty" : `${r.items?.length || 0} item(s) · ₹${r.total_amount}`;
    case "preview_order":
      return `Preview ready · ₹${r.total_amount} · ~${r.estimated_eta_minutes} min`;
    case "place_order":
      return `Order ${r.order_id} placed · ${r.status}`;
    case "track_order":
      return `${r.order_id} · ${r.status}`;
    case "cancel_order":
      return `${r.order_id} cancelled`;
    default:
      return "Completed";
  }
}

function summarizeArgs(args) {
  if (!args || typeof args !== "object") return [];
  return Object.entries(args)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => ({
      key: k.replaceAll("_", " "),
      value: typeof v === "boolean" ? (v ? "yes" : "no") : String(v),
    }));
}

function renderInlineMarkdown(text) {
  if (!text) return null;
  const parts = String(text).split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

function ToolActivityCard({ toolCalls }) {
  const [expanded, setExpanded] = useState(false);
  if (!toolCalls || toolCalls.length === 0) return null;

  const hasError = toolCalls.some((t) => t.is_error);
  const allDone = toolCalls.every((t) => t.done);

  return (
    <div className={`tool-activity ${hasError ? "has-error" : ""}`}>
      <button
        type="button"
        className="tool-activity-toggle"
        onClick={() => setExpanded((v) => !v)}
      >
        <div className="row-gap-sm">
          <span className="tool-badge-icon">
            {hasError ? <IconAlert size={13} /> : <IconTool size={13} />}
          </span>
          <span className="tool-activity-title">
            {allDone
              ? toolCalls.length === 1
                ? "Checked live menus & safety rules"
                : `Checked live menus & safety rules (${toolCalls.length} steps)`
              : "Checking live menus & safety rules…"}
          </span>
          {hasError && <span className="pill rose">Guardrail triggered</span>}
        </div>
        <span className={`chevron ${expanded ? "open" : ""}`}>
          <IconChevronDown size={15} />
        </span>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            className="tool-activity-list"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            style={{ overflow: "hidden" }}
          >
          {toolCalls.map((tc, idx) => {
            const argPairs = summarizeArgs(tc.arguments);
            return (
              <div
                key={tc.id || idx}
                className={`tool-step ${tc.is_error ? "error" : tc.done ? "done" : ""}`}
              >
                <div className="tool-step-head">
                  <span className="tool-step-name">
                    {tc.is_error ? (
                      <IconAlert size={13} />
                    ) : tc.done ? (
                      <IconCheck size={13} />
                    ) : (
                      <span className="spinner-xs" />
                    )}
                    {TOOL_LABELS[tc.name] || tc.name}
                  </span>
                  <span className="tool-step-summary">{summarizeToolCall(tc)}</span>
                </div>
                {argPairs.length > 0 && (
                  <div className="tool-arg-chips">
                    {argPairs.map((pair) => (
                      <span key={pair.key} className="arg-chip">
                        <strong>{pair.key}:</strong> {pair.value}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function ChatPage({
  token,
  user,
  session,
  onUpdateMessages,
  onCartUpdate,
  onOrderPlaced,
  onUserUpdate,
  onOpenBudgetBuilder,
  onNotify,
}) {
  const [localMessages, setLocalMessages] = useState([
    {
      role: "assistant",
      content: `Hi ${user.name}! Tell me what you're craving in ${user.city}—I'll keep every suggestion ${user.diet}-safe${
        user.allergens?.length ? ` and free of ${user.allergens.join(", ")}` : ""
      }. Try typing or tapping the mic for Hinglish voice ordering.`,
      toolCalls: [],
    },
  ]);

  const messages = session?.messages || localMessages;
  const setMessages = (updater) => {
    if (session?.id && onUpdateMessages) {
      onUpdateMessages(session.id, updater);
    } else {
      setLocalMessages(updater);
    }
  };
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [activeFilter, setActiveFilter] = useState("");
  const [filterLoading, setFilterLoading] = useState(false);
  const [customizingDish, setCustomizingDish] = useState(null);
  const [addingDishId, setAddingDishId] = useState("");
  const [pastOrders, setPastOrders] = useState([]);
  const [reorderingId, setReorderingId] = useState("");
  const [autoSendVoice, setAutoSendVoice] = useState(() => {
    if (typeof user?.voice_auto_send === "boolean") return user.voice_auto_send;
    try {
      const saved = localStorage.getItem("twiggy_voice_autosend");
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceHint, setVoiceHint] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [showAttachModal, setShowAttachModal] = useState(false);
  const [speakingIdx, setSpeakingIdx] = useState(null);
  const [feedbackMap, setFeedbackMap] = useState({});
  const [editingIdx, setEditingIdx] = useState(null);
  const [editDraft, setEditDraft] = useState("");
  const mediaRecorderRef = useRef(null);
  const chunksRef = useRef([]);
  const endRef = useRef(null);
  const sendMessageRef = useRef(null);
  const abortRef = useRef(null);
  const typeQueueRef = useRef("");
  const typeTimerRef = useRef(null);
  const typeDoneRef = useRef(false);
  const typeTargetIdxRef = useRef(-1);

  const stopTypewriter = () => {
    if (typeTimerRef.current) {
      clearInterval(typeTimerRef.current);
      typeTimerRef.current = null;
    }
    typeQueueRef.current = "";
    typeDoneRef.current = false;
    typeTargetIdxRef.current = -1;
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchChatFeedback(token);
        if (cancelled || !res?.feedback) return;
        const ratings = {};
        Object.entries(res.feedback).forEach(([k, v]) => {
          if (v?.rating) ratings[k] = v.rating;
        });
        setFeedbackMap((prev) => ({ ...ratings, ...prev }));
      } catch {
        // Fallback to localStorage feedback cache
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopTypewriter();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (typeof user?.voice_auto_send === "boolean") {
      setAutoSendVoice(user.voice_auto_send);
    }
  }, [user?.voice_auto_send]);

  useEffect(() => {
    try {
      localStorage.setItem("twiggy_voice_autosend", String(autoSendVoice));
    } catch {
      // ignore storage errors
    }
  }, [autoSendVoice]);

  const handleToggleAutoSendVoice = async () => {
    const next = !autoSendVoice;
    setAutoSendVoice(next);
    try {
      const updated = await updateProfile(token, { voice_auto_send: next });
      onUserUpdate?.(updated);
    } catch (err) {
      // Revert only if the backend rejects the save
      setAutoSendVoice(!next);
      onNotify?.({
        type: "error",
        title: "Couldn't save preference",
        message: err.message,
      });
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await listOrders(token);
        if (cancelled) return;
        const orders = (res.orders || []).filter((o) => (o.items || []).length > 0);
        setPastOrders(orders.slice(0, 3));
      } catch {
        // silent fail on welcome strip
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleReorder = async (order) => {
    if (reorderingId || busy) return;
    setReorderingId(order.order_id);
    try {
      const { cart, skipped, restoredNote } = await reorderPastOrder(token, order);
      onCartUpdate(cart);
      const summary = skipped.length
        ? `${order.restaurant_name} added (${skipped.length} unavailable item skipped).`
        : `${order.restaurant_name} loaded into your cart${restoredNote ? " with your saved note" : ""}.`;
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `Reordered from **${order.restaurant_name}** (₹${cart.total_amount}). Review your Live Cart on the right and click **Preview Order** when ready!`,
          toolCalls: [],
          dishes: [],
          streaming: false,
        },
      ]);
      onNotify?.({ type: "success", title: "Meal reordered!", message: summary });
    } catch (err) {
      onNotify?.({ type: "error", title: "Reorder blocked", message: err.message });
    } finally {
      setReorderingId("");
    }
  };

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy, filterLoading]);

  const handleQuickFilter = async (filter) => {
    if (busy || filterLoading) return;
    setActiveFilter(filter.id);
    setFilterLoading(true);

    const userMsg = { role: "user", content: filter.prompt, toolCalls: [] };
    const placeholderIndex = messages.length + 1;
    setMessages((prev) => [
      ...prev,
      userMsg,
      { role: "assistant", content: "", toolCalls: [], dishes: [], streaming: true },
    ]);

    try {
      const data = await searchRestaurants(token, {
        city: user.city,
        ...filter.params,
      });
      const dishes = mergeUniqueDishes([], extractDishesFromToolResult("search_restaurants", data), 6);

      setMessages((prev) => {
        const copy = [...prev];
        if (!copy[placeholderIndex]) return copy;
        copy[placeholderIndex] = {
          role: "assistant",
          content: dishes.length
            ? `Here are **${dishes.length} safe ${filter.label.toLowerCase()}** picks in ${user.city}. Tap **+ Add to Cart** on any dish to customize size, spice, or add-ons.`
            : `No open ${user.diet}-safe dishes matched **${filter.label}** in ${user.city} right now. Try another filter or ask Genie for alternatives.`,
          toolCalls: [],
          dishes,
          streaming: false,
        };
        return copy;
      });
    } catch (err) {
      setMessages((prev) => {
        const copy = [...prev];
        if (!copy[placeholderIndex]) return copy;
        copy[placeholderIndex] = {
          role: "assistant",
          content: "Couldn't load filtered dishes right now. Please try again.",
          isError: true,
          toolCalls: [],
          dishes: [],
          streaming: false,
        };
        return copy;
      });
      onNotify?.({ type: "error", title: "Filter failed", message: err.message });
    } finally {
      setFilterLoading(false);
    }
  };

  const handleConfirmCustomize = async ({ dish, quantity, size, spice, addons }) => {
    setAddingDishId(dish.id);
    try {
      const updatedCart = await updateCartItem(token, dish.id, quantity);
      onCartUpdate(updatedCart);

      const prefParts = [`Size: **${size.label}**`, `Spice: **${spice.label}**`];
      if (addons.length > 0) {
        prefParts.push(`Add-ons: **${addons.map((a) => a.label).join(", ")}**`);
      }

      setCustomizingDish(null);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `Added **${quantity}× ${dish.name}** to your cart (₹${dish.price * quantity}).\nPreferences noted — ${prefParts.join(" · ")}.`,
          toolCalls: [],
          dishes: [],
          streaming: false,
        },
      ]);

      onNotify?.({
        type: "success",
        title: "Added to cart",
        message: `${quantity}× ${dish.name} · ${size.label}, ${spice.label}`,
      });
    } catch (err) {
      onNotify?.({
        type: "error",
        title: err.code === "MIXED_RESTAURANT_CART" ? "Single-restaurant cart" : "Blocked by guardrail",
        message: err.message,
      });
    } finally {
      setAddingDishId("");
    }
  };

  const handleFilesSelected = async (e, kind) => {
    const { created, errors } = await processSelectedFiles(
      e.target.files,
      kind,
      (file) => extractDocumentText(token, file)
    );
    e.target.value = "";
    if (created.length > 0) {
      setAttachments((prev) => [...prev, ...created]);
    }
    if (errors.length > 0) {
      onNotify?.({
        type: "error",
        title: "Attachment skipped",
        message: errors[0],
      });
    }
  };

  const removeAttachment = (attId) => {
    setAttachments((prev) => prev.filter((a) => a.id !== attId));
  };

  const sendMessage = async (textOverride, historyOverride = null) => {
    const activeAttachments =
      textOverride === undefined && historyOverride === null ? attachments : [];
    const rawText = (textOverride ?? input).trim();
    if ((!rawText && activeAttachments.length === 0) || busy) return;

    const clean =
      rawText ||
      (activeAttachments.some((a) => a.type === "document")
        ? "Please review the attached document(s)."
        : "Please help with the attached image(s).");
    const promptForModel = formatAttachmentsForPrompt(clean, activeAttachments);

    // Cancel any active speech before starting a new turn
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      setSpeakingIdx(null);
    }

    const baseHistory = historyOverride !== null ? historyOverride : messages;
    const nextHistory = [
      ...baseHistory,
      { role: "user", content: clean, attachments: activeAttachments, toolCalls: [] },
    ];
    const assistantIndex = nextHistory.length;
    setMessages([...nextHistory, { role: "assistant", content: "", toolCalls: [], streaming: true }]);
    setInput("");
    if (activeAttachments.length > 0) setAttachments([]);
    setVoiceHint("");
    setEditingIdx(null);
    setEditDraft("");
    setBusy(true);

    const imageDataUrls = activeAttachments
      .filter((a) => a.type === "image" && a.uri)
      .map((a) => a.uri)
      .slice(0, 4);

    const apiMessages = nextHistory.map((m, i) => ({
      role: m.role,
      content: i === nextHistory.length - 1 ? promptForModel : m.content,
    }));
    const controller = new AbortController();
    abortRef.current = controller;

    // Prepare smooth client-side typewriter reveal buffer
    stopTypewriter();
    typeTargetIdxRef.current = assistantIndex;
    const ensureTypewriter = () => {
      if (typeTimerRef.current) return;
      typeTimerRef.current = setInterval(() => {
        const idx = typeTargetIdxRef.current;
        if (idx < 0) {
          stopTypewriter();
          return;
        }
        const queue = typeQueueRef.current;
        if (queue.length > 0) {
          // Adaptive step: faster for long bursts so replies always feel snappy & fluid
          const step = queue.length > 160 ? 10 : queue.length > 70 ? 6 : 3;
          const slice = queue.slice(0, step);
          typeQueueRef.current = queue.slice(step);
          setMessages((prev) => {
            const copy = [...prev];
            const msg = copy[idx];
            if (!msg) return copy;
            copy[idx] = { ...msg, content: (msg.content || "") + slice };
            return copy;
          });
        } else if (typeDoneRef.current) {
          clearInterval(typeTimerRef.current);
          typeTimerRef.current = null;
          typeDoneRef.current = false;
          setMessages((prev) => {
            const copy = [...prev];
            if (copy[idx]) {
              const cur = copy[idx];
              const pool = cur._dishPool || cur.dishes || [];
              copy[idx] = {
                ...cur,
                dishes: pool.length > 0 ? syncDishesToReply(pool, cur.content || "", 6) : cur.dishes,
                _dishPool: undefined,
                streaming: false,
              };
            }
            return copy;
          });
        }
      }, 18);
    };

    try {
      await streamGenieChat(token, apiMessages, {
        onToolCall: (tc) => {
          setMessages((prev) => {
            const copy = [...prev];
            const msg = { ...copy[assistantIndex] };
            msg.toolCalls = [...(msg.toolCalls || []), { ...tc, done: false }];
            copy[assistantIndex] = msg;
            return copy;
          });
        },
        onToolResult: (tr) => {
          const foundDishes = !tr.is_error
            ? extractDishesFromToolResult(tr.name, tr.result)
            : [];
          setMessages((prev) => {
            const copy = [...prev];
            const msg = { ...copy[assistantIndex] };
            msg.toolCalls = (msg.toolCalls || []).map((tc) =>
              tc.id === tr.id
                ? { ...tc, is_error: tr.is_error, result: tr.result, done: true }
                : tc
            );
            if (foundDishes.length > 0) {
              msg._dishPool = mergeUniqueDishes(msg._dishPool || [], foundDishes, 40);
            }
            copy[assistantIndex] = msg;
            return copy;
          });
          if (tr.name === "place_order" && !tr.is_error && tr.result?.order_id) {
            setMessages((prev) => {
              const copy = [...prev];
              const msg = copy[assistantIndex];
              if (msg) {
                copy[assistantIndex] = { ...msg, liveOrder: tr.result };
              }
              return copy;
            });
            onOrderPlaced(tr.result);
            onNotify?.({
              type: "success",
              title: "Order confirmed",
              message: `${tr.result.order_id} is being prepared.`,
            });
          }
        },
        onDelta: ({ text }) => {
          typeQueueRef.current += text || "";
          ensureTypewriter();
        },
        onCart: (cart) => onCartUpdate(cart),
        onDone: () => {
          typeDoneRef.current = true;
          if (!typeQueueRef.current && !typeTimerRef.current) {
            setMessages((prev) => {
              const copy = [...prev];
              if (copy[assistantIndex]) {
                const cur = copy[assistantIndex];
                const pool = cur._dishPool || cur.dishes || [];
                copy[assistantIndex] = {
                  ...cur,
                  dishes: pool.length > 0 ? syncDishesToReply(pool, cur.content || "", 6) : cur.dishes,
                  _dishPool: undefined,
                  streaming: false,
                };
              }
              return copy;
            });
          } else {
            ensureTypewriter();
          }
        },
        onError: (err) => {
          setMessages((prev) => {
            const copy = [...prev];
            copy[assistantIndex] = {
              role: "assistant",
              content:
                err.error_code === "CONFIG_ERROR"
                  ? "Genie AI isn't configured yet. Add your GROQ_API_KEY in backend/.env and restart the server."
                  : "Something went wrong while talking to Genie. Please try sending your message again.",
              isError: true,
              toolCalls: copy[assistantIndex]?.toolCalls || [],
              streaming: false,
            };
            return copy;
          });
          onNotify?.({ type: "error", title: "Genie error", message: err.message });
        },
      }, controller.signal, imageDataUrls);
    } catch (err) {
      if (err?.name === "AbortError") {
        setMessages((prev) => {
          const copy = [...prev];
          const cur = copy[assistantIndex];
          if (cur) {
            copy[assistantIndex] = {
              ...cur,
              content: cur.content ? cur.content : "Generation stopped.",
              stopped: true,
              streaming: false,
            };
          }
          return copy;
        });
        return;
      }
      setMessages((prev) => {
        const copy = [...prev];
        copy[assistantIndex] = {
          role: "assistant",
          content: "Couldn't reach the Genie backend. Confirm the FastAPI server is running on port 8000.",
          isError: true,
          toolCalls: copy[assistantIndex]?.toolCalls || [],
          streaming: false,
        };
        return copy;
      });
      onNotify?.({ type: "error", title: "Connection issue", message: err.message });
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setBusy(false);
    }
  };

  const handleStopGenerating = () => {
    stopTypewriter();
    if (abortRef.current) {
      abortRef.current.abort();
      onNotify?.({ type: "info", message: "Stopped generating." });
    }
  };

  const toggleVoice = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    setVoiceHint("");
    if (!navigator.mediaDevices?.getUserMedia) {
      onNotify?.({
        type: "error",
        title: "Voice unavailable",
        message: "Your browser does not support microphone recording.",
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        setTranscribing(true);
        setVoiceHint("Transcribing with Groq Whisper...");
        try {
          const res = await transcribeAudio(token, blob, "voice-order.webm");
          if (res.text) {
            if (autoSendVoice && sendMessageRef.current) {
              setVoiceHint(`Heard: "${res.text}" — sending...`);
              await sendMessageRef.current(res.text);
            } else {
              setInput(res.text);
              setVoiceHint("Transcribed—review or press Send.");
            }
          } else {
            setVoiceHint("No speech detected. Try again.");
          }
        } catch (err) {
          setVoiceHint("");
          onNotify?.({ type: "error", title: "Voice transcription failed", message: err.message });
        } finally {
          setTranscribing(false);
        }
      };

      recorder.start();
      setRecording(true);
      setVoiceHint("Listening... tap stop when done.");
    } catch {
      onNotify?.({
        type: "error",
        title: "Microphone blocked",
        message: "Allow microphone access in your browser to use voice ordering.",
      });
    }
  };

  const handleToggleSpeak = (idx, content) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    if (speakingIdx === idx) {
      synth.cancel();
      setSpeakingIdx(null);
      return;
    }
    synth.cancel();
    const spoken = stripMarkdownForSpeech(content);
    if (!spoken) return;
    const utterance = new SpeechSynthesisUtterance(spoken);
    utterance.lang = "en-IN";
    utterance.rate = 1.0;
    utterance.onend = () => setSpeakingIdx((cur) => (cur === idx ? null : cur));
    utterance.onerror = () => setSpeakingIdx((cur) => (cur === idx ? null : cur));
    setSpeakingIdx(idx);
    synth.speak(utterance);
  };

  const handleFeedback = (idx, content, rating) => {
    const key = `${user.id || "u"}_${session?.id || "s"}_${idx}_${String(content || "").slice(0, 24)}`;
    const current = feedbackMap[key] || getFeedbackForMessage(key);
    const next = current === rating ? null : rating;
    saveFeedbackForMessage(key, next, content);
    setFeedbackMap((prev) => ({ ...prev, [key]: next }));
    saveChatFeedback(token, {
      messageKey: key,
      sessionId: session?.id || null,
      rating: next,
      snippet: content,
    }).catch(() => {
      // Keep localStorage optimistic state if network fails
    });
    if (next) {
      onNotify?.({
        type: "info",
        message: next === "up" ? "Thanks for the positive feedback!" : "Feedback noted — we'll use it to tune Genie.",
      });
    }
  };

  const handleRegenerate = (assistantIdx) => {
    if (busy || assistantIdx <= 0) return;
    // Find the nearest preceding user prompt
    let userIdx = -1;
    for (let i = assistantIdx - 1; i >= 0; i--) {
      if (messages[i]?.role === "user") {
        userIdx = i;
        break;
      }
    }
    if (userIdx === -1) return;
    const promptText = messages[userIdx].content;
    const priorHistory = messages.slice(0, userIdx);
    sendMessage(promptText, priorHistory);
  };

  const handleStartEdit = (idx, content) => {
    if (busy) return;
    setEditingIdx(idx);
    setEditDraft(content);
  };

  const handleSaveEdit = (idx) => {
    const clean = editDraft.trim();
    if (!clean || busy) return;
    const priorHistory = messages.slice(0, idx);
    sendMessage(clean, priorHistory);
  };

  const handleDeleteTurn = (userIdx) => {
    if (busy) return;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      setSpeakingIdx(null);
    }
    setEditingIdx(null);
    setEditDraft("");
    setMessages((prev) => {
      const copy = [...prev];
      const hasMatchingReply = copy[userIdx + 1]?.role === "assistant";
      copy.splice(userIdx, hasMatchingReply ? 2 : 1);
      return copy;
    });
    onNotify?.({ type: "info", message: "Conversation turn removed." });
  };

  sendMessageRef.current = sendMessage;

  let latestAssistantIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "assistant") {
      latestAssistantIdx = i;
      break;
    }
  }

  return (
    <div className="page-chat">
      <header className="chat-header chat-header-lux">
        <div className="chat-head-left">
          <div className="chat-head-text">
            <div className="chat-head-title-row">
              <h1>Genie Assistant</h1>
              <span className="chat-safety-chip">
                <span className="chat-safety-dot" />
                {user.diet === "nonveg" ? "Non-Veg" : user.diet.charAt(0).toUpperCase() + user.diet.slice(1)} · {user.city}
              </span>
            </div>
            <p className="page-sub">
              {session?.title && session.title !== "New chat" ? (
                <>
                  <span className="chat-thread-name">{session.title}</span>
                  <span className="chat-sub-sep">·</span>
                  Groq gpt-oss-120b &amp; Whisper
                </>
              ) : (
                <>
                  Streaming MCP ordering powered by <strong>Groq gpt-oss-120b</strong> &amp;{" "}
                  <strong>Whisper</strong>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="chat-head-right">
          {onOpenBudgetBuilder && (
            <button
              type="button"
              className="chat-head-bmo-btn"
              onClick={onOpenBudgetBuilder}
              title="Build a safe meal combo under your target budget"
            >
              <IconSparkles size={13} />
              <span>Build My Meal</span>
            </button>
          )}
          <span className={`chat-live-pill ${busy ? "is-streaming" : ""}`}>
            <span className="chat-live-dot" />
            {busy ? "Generating…" : "Live Stream"}
          </span>
        </div>
      </header>

      <div className="chat-stream">
        {/* Phase 1 #1: Time-of-Day & Live Weather Suggestions (Bonus) */}
        {messages.length <= 2 && (
          <MoodWeatherCard
            city={user.city}
            busy={busy || filterLoading}
            onSelectChip={(chip) =>
              handleQuickFilter({
                id: chip.id,
                label: chip.label,
                prompt: `Show ${chip.label.toLowerCase()} picks`,
                params: { open_only: true, ...chip.params },
              })
            }
          />
        )}

        {/* Phase 1 #2: Preference Memory & "Order Usual" (G2) */}
        {messages.length <= 2 && (() => {
          const memory = computePreferenceMemory(pastOrders);
          if (!memory?.usualOrder) return null;
          const usual = memory.usualOrder;
          const itemsStr = (usual.items || [])
            .map((it) => `${it.quantity}× ${it.dish_name}`)
            .join(", ");
          return (
            <section className="usual-memory-card" aria-label="Preference memory">
              <div className="usual-memory-main">
                <div className="usual-memory-eyebrow">
                  <IconSparkles size={11} /> Your Usual · Learned from {memory.orderCount} order{memory.orderCount === 1 ? "" : "s"}
                </div>
                <div className="usual-memory-title">
                  {usual.restaurant_name} — <span>{itemsStr}</span>
                </div>
                <div className="usual-memory-meta">
                  {memory.favoriteDish && <span>Top dish: <strong>{memory.favoriteDish}</strong></span>}
                  <span>·</span>
                  <span>Avg spend: <strong>₹{memory.avgSpend}</strong></span>
                </div>
              </div>
              <button
                type="button"
                className="usual-order-btn"
                disabled={Boolean(reorderingId) || busy}
                onClick={() => handleReorder(usual)}
              >
                {reorderingId === usual.order_id ? "Adding..." : `Order Usual · ₹${usual.total_amount}`}
              </button>
            </section>
          );
        })()}

        {pastOrders.length > 0 && messages.length <= 2 && (
          <section className="reorder-strip" aria-label="Order again">
            <div className="reorder-strip-head">
              <span className="reorder-strip-title">
                <IconReceipt size={13} /> Order Again
              </span>
              <span className="reorder-strip-sub">One tap to reload your cart</span>
            </div>
            <div className="reorder-grid">
              {pastOrders.map((o) => {
                const itemsLabel = (o.items || [])
                  .map((it) => `${it.quantity}× ${it.dish_name}`)
                  .join(", ");
                const isLoading = reorderingId === o.order_id;
                return (
                  <div key={o.order_id} className="reorder-card">
                    <div className="reorder-card-main">
                      <div className="reorder-rest" title={o.restaurant_name}>
                        {o.restaurant_name}
                      </div>
                      <div className="reorder-items" title={itemsLabel}>
                        {itemsLabel}
                      </div>
                      <div className="reorder-meta">
                        <span className="reorder-price">₹{o.total_amount}</span>
                        {o.estimated_eta_minutes ? (
                          <span className="reorder-eta">
                            <IconClock size={10} /> ~{o.estimated_eta_minutes}m
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="reorder-btn"
                      disabled={Boolean(reorderingId) || busy}
                      onClick={() => handleReorder(o)}
                    >
                      {isLoading ? "Adding..." : "↻ Reorder"}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Meta AI / WhatsApp-style centered Speaking Logo hero for New Chat */}
        {!messages.some((m) => m.role === "user") && (
          <motion.div
            className="genie-empty-hero"
            initial={{ opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          >
            <GenieLogo
              size={92}
              mode={busy ? "thinking" : "speaking"}
              label="Twiggy Genie AI"
            />
            <h2 className="genie-empty-hero-name">Twiggy Genie</h2>
            <p className="genie-empty-hero-sub">
              Ask naturally in English or Hinglish — voice, menus &amp; safe ordering enforced in code.
            </p>
            <span className="genie-empty-hero-pill">
              <span className="genie-empty-hero-dot" aria-hidden="true" />
              {user.diet === "nonveg" ? "Non-Veg" : user.diet.charAt(0).toUpperCase() + user.diet.slice(1)} Guard Active
            </span>
          </motion.div>
        )}

        {messages.map((m, idx) => {
          const isEditing = m.role === "user" && editingIdx === idx;
          const fbKey = `${user.id || "u"}_${session?.id || "s"}_${idx}_${String(m.content || "").slice(0, 24)}`;
          const currentFb = feedbackMap[fbKey] ?? getFeedbackForMessage(fbKey);

          return (
            <motion.div
              key={idx}
              className={`msg-row ${m.role}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              {m.role === "assistant" && (
                <div className="msg-avatar is-genie-logo">
                  <GenieLogo
                    size={32}
                    glow={false}
                    mode={
                      speakingIdx === idx
                        ? "speaking"
                        : busy && idx === latestAssistantIdx
                          ? "thinking"
                          : "idle"
                    }
                  />
                </div>
              )}

              <div className={`msg-col ${m.role}`}>
                {isEditing ? (
                  <div className="msg-edit-box">
                    <textarea
                      rows={2}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSaveEdit(idx);
                        } else if (e.key === "Escape") {
                          setEditingIdx(null);
                          setEditDraft("");
                        }
                      }}
                      autoFocus
                      aria-label="Edit your prompt"
                    />
                    <div className="msg-edit-actions">
                      <button
                        type="button"
                        className="msg-edit-cancel"
                        onClick={() => {
                          setEditingIdx(null);
                          setEditDraft("");
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="msg-edit-save"
                        disabled={!editDraft.trim() || busy}
                        onClick={() => handleSaveEdit(idx)}
                      >
                        Save &amp; Send
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`msg-bubble ${m.role} ${m.isError ? "error-bubble" : ""} ${
                      m.dishes?.length ? "has-dishes" : ""
                    }`}
                  >
                    {m.role === "assistant" && <ToolActivityCard toolCalls={m.toolCalls} />}
                    {m.role === "user" && m.attachments?.length > 0 && (
                      <div className="chat-msg-att-strip">
                        {m.attachments.map((att) =>
                          att.type === "image" ? (
                            <img
                              key={att.id}
                              src={att.uri}
                              alt={att.name}
                              className="chat-msg-att-thumb"
                              title={att.name}
                            />
                          ) : (
                            <span key={att.id} className="chat-msg-att-doc" title={att.name}>
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                <polyline points="14 2 14 8 20 8" />
                              </svg>
                              <span>{att.name}</span>
                            </span>
                          )
                        )}
                      </div>
                    )}
                    <div className="msg-text">
                      {m.content ? (
                        <>
                          {renderRichMarkdown(m.content)}
                          {m.streaming && <span className="stream-cursor" aria-hidden="true" />}
                        </>
                      ) : m.streaming ? (
                        <span className="typing-dots">
                          <span />
                          <span />
                          <span />
                        </span>
                      ) : null}
                    </div>
                    {m.role === "assistant" && m.dishes?.length > 0 && (
                      <ChatDishCards
                        dishes={m.dishes}
                        onSelectAdd={(dish) => setCustomizingDish(dish)}
                        addingDishId={addingDishId}
                      />
                    )}
                    {m.role === "assistant" && m.liveOrder?.order_id && (
                      <ChatOrderTracker
                        token={token}
                        initialOrder={m.liveOrder}
                        onNotify={onNotify}
                      />
                    )}
                  </div>
                )}

                {m.role === "user" && !isEditing && (
                  <div className="user-msg-actions" role="toolbar" aria-label="Prompt actions">
                    <button
                      type="button"
                      className="user-edit-btn"
                      disabled={busy}
                      onClick={() => handleStartEdit(idx, m.content)}
                      title="Edit prompt & re-run"
                      aria-label="Edit prompt"
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                        <path d="m15 5 4 4" />
                      </svg>
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      className="user-edit-btn user-delete-btn"
                      disabled={busy}
                      onClick={() => handleDeleteTurn(idx)}
                      title="Delete this prompt & its reply"
                      aria-label="Delete turn"
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 6h18" />
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                        <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        <line x1="10" x2="10" y1="11" y2="17" />
                        <line x1="14" x2="14" y1="11" y2="17" />
                      </svg>
                      <span>Delete</span>
                    </button>
                  </div>
                )}

                {m.role === "assistant" && !m.streaming && m.content && (
                  <ChatMessageActions
                    content={m.content}
                    isLatestAssistant={idx === latestAssistantIdx}
                    isWelcome={idx === 0}
                    busy={busy}
                    isSpeaking={speakingIdx === idx}
                    feedback={currentFb}
                    onToggleSpeak={() => handleToggleSpeak(idx, m.content)}
                    onRegenerate={() => handleRegenerate(idx)}
                    onFeedback={(rating) => handleFeedback(idx, m.content, rating)}
                    onNotify={onNotify}
                  />
                )}

                {m.role === "assistant" &&
                  idx === latestAssistantIdx &&
                  idx > 0 &&
                  !m.streaming &&
                  !busy &&
                  m.content && (
                    <div className="followup-row" role="group" aria-label="Suggested follow-ups">
                      {getFollowUpSuggestions(m).map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          className="followup-chip"
                          onClick={() => sendMessage(suggestion)}
                        >
                          <IconSparkles size={11} />
                          <span>{suggestion}</span>
                        </button>
                      ))}
                    </div>
                  )}
              </div>
            </motion.div>
          );
        })}
        <div ref={endRef} />
      </div>

      <div className="chat-composer-wrap">
        {/* Quick-filter chips (one-tap safe browsing) */}
        <div className="chat-filter-strip" role="group" aria-label="Quick food filters">
          {QUICK_FILTERS.map((f) => {
            const isActive = activeFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                className={`chat-filter-chip ${isActive ? "active" : ""}`}
                disabled={busy || filterLoading}
                onClick={() => handleQuickFilter(f)}
              >
                {f.icon === "star" && <IconStar size={11} />}
                {f.icon === "flame" && <IconFlame size={12} />}
                <span>{f.label}</span>
              </button>
            );
          })}
        </div>

        <div className="quick-prompts">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              className="prompt-chip"
              disabled={busy || filterLoading}
              onClick={() => sendMessage(q)}
            >
              {q}
            </button>
          ))}
        </div>

        <div className="composer-meta-row">
          {voiceHint ? (
            <div className={`voice-banner ${recording ? "recording" : ""}`}>
              <span className="pulse-dot" />
              <span>{voiceHint}</span>
            </div>
          ) : (
            <span className="voice-meta-spacer" />
          )}

          <button
            type="button"
            className={`voice-autosend-toggle ${autoSendVoice ? "active" : ""}`}
            onClick={handleToggleAutoSendVoice}
            aria-pressed={autoSendVoice}
            title="Automatically send voice messages after transcription (synced to your account)"
          >
            <IconMic size={11} />
            <span>Auto-send voice: {autoSendVoice ? "On" : "Off"}</span>
          </button>
        </div>

        {/* Horizontal Attachment Preview Strip */}
        {attachments.length > 0 && (
          <div className="chat-att-strip" role="list" aria-label="Attached files">
            {attachments.map((att) => (
              <div key={att.id} className="chat-att-item" role="listitem">
                {att.type === "image" ? (
                  <img src={att.uri} alt={att.name} className="chat-att-thumb" />
                ) : (
                  <div className="chat-att-doc" title={att.name}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <polyline points="14 2 14 8 20 8" />
                      <line x1="8" y1="13" x2="16" y2="13" />
                      <line x1="8" y1="17" x2="13" y2="17" />
                    </svg>
                    <span>{att.name}</span>
                  </div>
                )}
                <button
                  type="button"
                  className="chat-att-remove"
                  onClick={() => removeAttachment(att.id)}
                  title={`Remove ${att.name}`}
                  aria-label={`Remove ${att.name}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
        >
          <button
            type="button"
            className="chat-att-trigger"
            onClick={() => setShowAttachModal(true)}
            disabled={busy}
            title="Attach photo or document"
            aria-label="Attach photo or document"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>

          <button
            type="button"
            className={`mic-btn ${recording ? "recording" : ""}`}
            onClick={toggleVoice}
            disabled={busy || transcribing}
            title="Voice ordering (English / Hinglish)"
            aria-label={recording ? "Stop recording" : "Start voice recording"}
          >
            {recording ? <IconStop size={16} /> : <IconMic size={18} />}
          </button>

          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Genie for dinner, edits like 'make it two', or Hinglish..."
            disabled={busy}
          />

          {busy ? (
            <button
              type="button"
              className="send-btn stop-gen-btn"
              onClick={handleStopGenerating}
              title="Stop generating"
              aria-label="Stop generating response"
            >
              <IconStop size={15} />
            </button>
          ) : (
            <button
              type="submit"
              className="send-btn"
              disabled={!input.trim() && attachments.length === 0}
              aria-label="Send message"
            >
              <IconSend size={16} />
            </button>
          )}
        </form>
      </div>

      <DishCustomizeModal
        dish={customizingDish}
        busy={Boolean(customizingDish && addingDishId === customizingDish.id)}
        onClose={() => setCustomizingDish(null)}
        onConfirm={handleConfirmCustomize}
      />

      {/* Visually hidden native inputs (NOT display:none so iOS Safari & Android honor <label> tap) */}
      <input
        id="chat-camera-input"
        type="file"
        accept="image/*"
        capture="environment"
        className="chat-sr-file-input"
        onChange={(e) => {
          handleFilesSelected(e, "image");
          setShowAttachModal(false);
        }}
      />
      <input
        id="chat-gallery-input"
        type="file"
        accept="image/*"
        multiple
        className="chat-sr-file-input"
        onChange={(e) => {
          handleFilesSelected(e, "image");
          setShowAttachModal(false);
        }}
      />
      <input
        id="chat-doc-input"
        type="file"
        multiple
        accept=".csv,.tsv,.txt,.json,.md,.pdf,.doc,.docx,.xls,.xlsx"
        className="chat-sr-file-input"
        onChange={(e) => {
          handleFilesSelected(e, "document");
          setShowAttachModal(false);
        }}
      />

      <ChatAttachModal
        open={showAttachModal}
        onClose={() => setShowAttachModal(false)}
      />
    </div>
  );
}
