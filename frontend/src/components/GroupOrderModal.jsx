import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  createGroupOrder,
  deleteAllGroupOrders,
  deleteGroupOrder,
  deleteGroupOrderItem,
  fetchGroupOrder,
  importGroupOrderToCart,
  listMyGroupOrders,
  setGroupMemberPaid,
} from "../api";
import { IconCheck, IconClose, IconSparkles } from "./Icons";
import { setDraftInstructions } from "../utils/orderNotes";
import { setDraftGroupSplit } from "../utils/groupSplitCache";

function formatCountdown(expiresAtIso) {
  if (!expiresAtIso) return { label: "", urgent: false, expired: false };
  const diffSec = Math.floor((new Date(expiresAtIso).getTime() - Date.now()) / 1000);
  if (diffSec <= 0) return { label: "EXPIRED", urgent: true, expired: true };
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    label: `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")} left`,
    urgent: mins < 10,
    expired: false,
  };
}

export default function GroupOrderModal({
  open,
  token,
  cart,
  onClose,
  onOpenRoom,
  onMinimizedChange,
  initialRooms = [],
  onRoomsChange,
  onCartUpdate,
  onNotify,
}) {
  const [group, setGroup] = useState(null);
  const [myRooms, setMyRooms] = useState(() => (Array.isArray(initialRooms) ? initialRooms : []));
  const [previousGroup, setPreviousGroup] = useState(null);
  const [skipRestore, setSkipRestore] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [creating, setCreating] = useState(false);
  const [includeCart, setIncludeCart] = useState(false);
  const [importing, setImporting] = useState(false);
  const [deletingCode, setDeletingCode] = useState("");
  const [deletingItemId, setDeletingItemId] = useState("");
  const [togglingPaid, setTogglingPaid] = useState("");
  const [upiId, setUpiId] = useState(() => {
    try {
      return localStorage.getItem("twiggy_host_upi_id") || "";
    } catch {
      return "";
    }
  });
  const [copiedSplit, setCopiedSplit] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [, setTick] = useState(0);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  // Tick live countdown every second when an active room is displayed
  useEffect(() => {
    if (!open || !group?.expires_at) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [open, group?.expires_at]);

  const refreshRoomsList = useCallback(async () => {
    if (!token) return [];
    try {
      const res = await listMyGroupOrders(token);
      const list = Array.isArray(res?.groups) ? res.groups : [];
      setMyRooms(list);
      onRoomsChange?.(list);
      return list;
    } catch {
      return [];
    }
  }, [token]);

  useEffect(() => {
    if (!open || minimized) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, minimized, onClose]);

  // Reset temporary state when modal is fully closed
  useEffect(() => {
    if (!open) {
      setSkipRestore(false);
      setPreviousGroup(null);
      setMinimized(false);
      setError("");
    }
  }, [open]);

  // Load room list & auto-restore latest OPEN room ONCE when modal opens
  useEffect(() => {
    if (!open || !token) return;
    let cancelled = false;
    (async () => {
      const list = await refreshRoomsList();
      if (cancelled) return;
      setGroup((current) => {
        if (current?.code) return current;
        return current;
      });
      if (!skipRestore) {
        const openRoom = list.find((g) => g.status === "OPEN");
        if (openRoom?.code) {
          try {
            const full = await fetchGroupOrder(openRoom.code);
            if (!cancelled) {
              setGroup((current) => (current?.code ? current : full));
            }
          } catch {
            // ignore
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // Only run on modal open/token change — never re-fetch on delete/clear
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, token]);

  // Live poll every 4 seconds while active room exists (even when minimized!)
  // Uses `cancelled` flag so an in-flight poll NEVER resurrects an old room after "New room" or delete!
  useEffect(() => {
    if (!open || !group?.code) return;
    let cancelled = false;
    const targetCode = group.code;
    const timer = setInterval(async () => {
      try {
        const fresh = await fetchGroupOrder(targetCode);
        if (!cancelled) {
          setGroup((current) => (current?.code === targetCode ? fresh : current));
        }
      } catch {
        // ignore transient poll errors
      }
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [open, group?.code]);

  const handleStart = async () => {
    setCreating(true);
    setError("");
    try {
      const restId = cart?.restaurant?.id;
      const created = await createGroupOrder(token, {
        restaurant_id: restId || null,
        include_cart: includeCart,
      });
      setGroup(created);
      setPreviousGroup(null);
      setSkipRestore(false);
      setIncludeCart(false);
      refreshRoomsList();
      onNotify?.({
        type: "success",
        title: "Group order started!",
        message: `Share code ${created.code} with friends.`,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  };

  const handleSelectRoom = async (roomCode) => {
    setError("");
    try {
      const full = await fetchGroupOrder(roomCode);
      setGroup(full);
      setSkipRestore(false);
      setPreviousGroup(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteRoom = async (e, roomCode) => {
    e.stopPropagation();
    setDeletingCode(roomCode);
    setError("");
    const snapshot = myRooms;
    // Optimistically remove immediately for crisp instant UX
    setMyRooms((prev) => prev.filter((r) => r.code !== roomCode));
    if (group?.code === roomCode) {
      setGroup(null);
      setSkipRestore(true);
    }
    if (previousGroup?.code === roomCode) {
      setPreviousGroup(null);
    }
    try {
      await deleteGroupOrder(token, roomCode);
      onNotify?.({ type: "info", message: `Deleted room ${roomCode}.` });
    } catch (err) {
      // Revert if backend failed
      setMyRooms(snapshot);
      setError(err.message);
    } finally {
      setDeletingCode("");
    }
  };

  const handleClearAllRooms = async () => {
    setClearingAll(true);
    setError("");
    try {
      const res = await deleteAllGroupOrders(token);
      setMyRooms([]);
      setGroup(null);
      setPreviousGroup(null);
      setSkipRestore(true);
      onNotify?.({
        type: "info",
        message: `Cleared ${res?.deleted_count || 0} group room(s).`,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setClearingAll(false);
    }
  };

  const shareUrl = group ? `${window.location.origin}/?group=${group.code}` : "";

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = shareUrl;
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
    onNotify?.({ type: "info", message: "Group invite link copied!" });
  };

  const handleTogglePaid = async (member) => {
    if (!group?.code || !member?.member_name) return;
    const nextPaid = !member.is_paid;
    setTogglingPaid(member.member_name);
    setError("");
    try {
      const updated = await setGroupMemberPaid(token, group.code, member.member_name, nextPaid);
      setGroup(updated);
      onNotify?.({
        type: "info",
        message: `${member.member_name} marked as ${nextPaid ? "Paid" : "Pending"}.`,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingPaid("");
    }
  };

  const handleUpiChange = (val) => {
    setUpiId(val);
    try {
      localStorage.setItem("twiggy_host_upi_id", val);
    } catch {
      // ignore storage errors
    }
  };

  const handleCopyWhatsAppSplit = async () => {
    if (!group || !group.members?.length) return;
    const lines = [
      `🍽 *Twiggy Group Order (${group.code})*`,
      group.is_multi_restaurant
        ? `Multi-restaurant order · ${group.item_count} item(s)`
        : `${group.restaurant_name} · ${group.item_count} item(s)`,
      ``,
      `*Split Breakdown:*`,
    ];
    for (const m of group.members) {
      const statusEmoji = m.is_paid ? "✅ Paid" : "⏳ Pending";
      lines.push(`• ${m.member_name}: ₹${m.estimated_share} (${m.item_count} item${m.item_count === 1 ? "" : "s"}) — ${statusEmoji}`);
    }
    lines.push(``);
    lines.push(`*Total:* ₹${group.total_amount} (incl. delivery & GST)`);
    if (upiId.trim()) {
      lines.push(`*Pay via UPI:* ${upiId.trim()}`);
    }
    const text = lines.join("\n");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        // ignore
      }
      document.body.removeChild(ta);
    }
    setCopiedSplit(true);
    setTimeout(() => setCopiedSplit(false), 2000);
    onNotify?.({
      type: "success",
      title: "Copied for WhatsApp!",
      message: "Paste the bill split summary into your group chat.",
    });
  };

  const handleRemoveItem = async (item) => {
    if (!group?.code || !item?.id) return;
    setDeletingItemId(item.id);
    setError("");
    try {
      const updated = await deleteGroupOrderItem(group.code, item.id, { token });
      setGroup(updated);
      onNotify?.({
        type: "info",
        message: `Removed ${item.dish_name} (${item.member_name}).`,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingItemId("");
    }
  };

  const handleImport = async () => {
    if (!group?.code) return;
    setImporting(true);
    setError("");
    try {
      // Gather distinct friends' cooking notes before locking/importing
      const notesByRest = {};
      const allNotes = [];
      const seenCombined = new Set();
      for (const it of group.items || []) {
        const cleanNote = String(it?.note || "").trim();
        if (!cleanNote) continue;
        const formatted = `${it.member_name}: ${cleanNote}`;
        if (!seenCombined.has(formatted)) {
          seenCombined.add(formatted);
          allNotes.push(formatted);
        }
        const rid = it.restaurant_id;
        if (rid) {
          if (!notesByRest[rid]) notesByRest[rid] = [];
          if (!notesByRest[rid].includes(formatted)) notesByRest[rid].push(formatted);
        }
      }

      const res = await importGroupOrderToCart(token, group.code);
      onCartUpdate?.(res.cart);

      // Cache who ordered what & per-person bill split so OrdersPage displays it after checkout
      setDraftGroupSplit({
        code: group.code,
        host_name: group.host_name,
        members: (group.members || []).map((m) => ({
          member_name: m.member_name,
          item_count: m.item_count,
          estimated_share: m.estimated_share,
        })),
        items: (group.items || []).map((it) => ({
          restaurant_id: it.restaurant_id,
          dish_id: it.dish_id,
          member_name: it.member_name,
          dish_name: it.dish_name,
          quantity: it.quantity,
          line_total: it.line_total,
        })),
      });

      if (allNotes.length > 0) {
        if (res.cart?.is_multi_restaurant) {
          const restNoteMap = {};
          Object.entries(notesByRest).forEach(([rid, list]) => {
            restNoteMap[rid] = list.join(" · ").slice(0, 180);
          });
          window.dispatchEvent(
            new CustomEvent("twiggy:draft-rest-notes-updated", { detail: restNoteMap })
          );
        } else {
          const combined = allNotes.join(" · ").slice(0, 180);
          setDraftInstructions(combined);
          window.dispatchEvent(
            new CustomEvent("twiggy:draft-note-updated", { detail: combined })
          );
        }
      }

      onNotify?.({
        type: "success",
        title: "Group cart loaded!",
        message: allNotes.length
          ? "Items and friend cooking notes loaded into your Live Cart."
          : "Review your Live Cart and click Preview Order to checkout.",
      });
      onClose?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setImporting(false);
    }
  };

  // Seed immediately from cached rooms in App.jsx for instant 0ms open (and avoid flashing intro screen!)
  useEffect(() => {
    if (!open || !Array.isArray(initialRooms) || initialRooms.length === 0) return;
    if (myRooms.length === 0) {
      setMyRooms(initialRooms);
    }
    if (!group && !skipRestore) {
      const cachedOpen = initialRooms.find((g) => g.status === "OPEN");
      if (cachedOpen) {
        setGroup(cachedOpen);
      }
    }
  }, [open, initialRooms, myRooms.length, group, skipRestore]);

  useEffect(() => {
    if (!onMinimizedChange) return;
    if (open && minimized) {
      onMinimizedChange({
        code: group?.code || "Group Order",
        item_count: group?.item_count ?? 0,
        total_amount: group?.total_amount ?? 0,
        restore: () => setMinimized(false),
      });
    } else {
      onMinimizedChange(null);
    }
  }, [open, minimized, group?.code, group?.item_count, group?.total_amount, onMinimizedChange]);

  if (!open) return null;

  // Floating minimized pill in bottom-center so user can keep browsing/chatting!
  if (minimized) {
    return (
      <motion.button
        type="button"
        className="grp-min-pill"
        initial={{ opacity: 0, y: 16, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12 }}
        onClick={() => setMinimized(false)}
        title="Restore Group Order dialog"
      >
        <span className="grp-min-dot" />
        <span className="grp-min-code">{group?.code || "Group Order"}</span>
        {group ? (
          <span className="grp-min-meta">
            {group.item_count} item{group.item_count === 1 ? "" : "s"} · ₹{group.total_amount}
          </span>
        ) : (
          <span className="grp-min-meta">Tap to open</span>
        )}
      </motion.button>
    );
  }

  return (
    <AnimatePresence>
      <motion.div
        className="modal-backdrop grp-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        onClick={onClose}
      >
        <motion.div
          className="modal-card grp-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Group Order"
          initial={{ opacity: 0, scale: 0.94, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ type: "spring", stiffness: 410, damping: 32 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="grp-head">
            <div>
              <div className="grp-eyebrow">
                <IconSparkles size={12} /> Shared Link Room
              </div>
              <h2>Group Order</h2>
            </div>
            <div className="grp-head-btns">
              <button
                type="button"
                className="chd-close-btn"
                onClick={() => setMinimized(true)}
                title="Minimize to floating pill"
                aria-label="Minimize group order"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
              </button>
              <button
                type="button"
                className="chd-close-btn"
                onClick={onClose}
                title="Close"
                aria-label="Close group order"
              >
                <IconClose size={16} />
              </button>
            </div>
          </div>

          {!group && (myRooms.length === 0 || skipRestore) ? (
            <div className="grp-intro">
              <p>
                Share a link so friends can add their dishes from{" "}
                <strong>{cart?.restaurant?.name || "your chosen restaurant"}</strong>{" "}
                under their own name. You&apos;ll see a live per-person bill split and check out in one order.
              </p>

              {!cart?.is_empty && (
                <label className="grp-include-toggle">
                  <input
                    type="checkbox"
                    checked={includeCart}
                    onChange={(e) => setIncludeCart(e.target.checked)}
                  />
                  <span>
                    Include my current cart items{" "}
                    <small>({(cart?.items || []).reduce((s, it) => s + (it.quantity || 0), 0)} item(s))</small>
                  </span>
                </label>
              )}

              {error && <div className="inline-alert error">{error}</div>}

              <div className="grp-intro-actions">
                {previousGroup ? (
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => {
                      setGroup(previousGroup);
                      setPreviousGroup(null);
                      setSkipRestore(false);
                    }}
                  >
                    ← Back to {previousGroup.code}
                  </button>
                ) : (
                  <button type="button" className="btn secondary" onClick={onClose}>
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  className="btn primary grp-primary-btn"
                  disabled={creating}
                  onClick={handleStart}
                >
                  {creating ? "Creating link..." : "Create Shareable Link"}
                </button>
              </div>
            </div>
          ) : !group ? (
            <div className="grp-intro-compact">
              <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                Select one of your existing rooms below, or start a new group order.
              </p>
              {!cart?.is_empty && (
                <label className="grp-include-toggle" style={{ marginTop: "8px" }}>
                  <input
                    type="checkbox"
                    checked={includeCart}
                    onChange={(e) => setIncludeCart(e.target.checked)}
                  />
                  <span>
                    Include my current cart items{" "}
                    <small>({(cart?.items || []).reduce((s, it) => s + (it.quantity || 0), 0)} item(s))</small>
                  </span>
                </label>
              )}
              <button
                type="button"
                className="btn secondary"
                style={{ alignSelf: "flex-start", marginTop: "6px" }}
                onClick={() => setSkipRestore(true)}
              >
                + New Room
              </button>
            </div>
          ) : (
            <div className="grp-active">
              <div className="grp-room-banner">
                <div>
                  <div className="grp-rest-name">
                    {group.is_multi_restaurant
                      ? "Multi-Restaurant Group"
                      : group.restaurant_name}
                  </div>
                  <div className="grp-room-meta">
                    Code <span className="grp-code">{group.code}</span> ·{" "}
                    <span className={`grp-status ${group.status.toLowerCase()}`}>
                      {group.status}
                    </span>
                    {group.expires_at && group.status !== "LOCKED" && (() => {
                      const cd = formatCountdown(group.expires_at);
                      return (
                        <span className={`grp-countdown ${cd.expired ? "expired" : cd.urgent ? "urgent" : ""}`}>
                          ⏱ {cd.label}
                        </span>
                      );
                    })()}
                    {" · "}
                    <button
                      type="button"
                      className="grp-inline-reset"
                      onClick={() => {
                        setPreviousGroup(group);
                        setSkipRestore(true);
                        setError("");
                        setGroup(null);
                      }}
                    >
                      New room
                    </button>
                  </div>
                </div>
                <div className="grp-total-badge">
                  <span>Total</span>
                  <strong>₹{group.total_amount}</strong>
                </div>
              </div>

              {/* Shareable link box */}
              <div className="grp-share-box">
                <input type="text" readOnly value={shareUrl} aria-label="Shareable group order link" />
                <button type="button" className="grp-copy-btn" onClick={handleCopy}>
                  {copied ? (
                    <>
                      <IconCheck size={13} /> Copied!
                    </>
                  ) : (
                    "Copy Link"
                  )}
                </button>
              </div>

              {/* Live Members & Bill Split + Payment Tracker */}
              <div className="grp-section">
                <div className="grp-section-head">
                  <span>
                    Participants ({group.members?.length || 0})
                    {group.members?.length > 0 && (
                      <small className="grp-paid-summary">
                        {" "}· {group.members.filter((m) => m.is_paid).length}/{group.members.length} paid
                      </small>
                    )}
                  </span>
                  <span className="grp-live-tag">● Live sync</span>
                </div>
                {group.members?.length ? (
                  <>
                    <div className="grp-members">
                      {group.members.map((m) => {
                        const isBusyPaid = togglingPaid === m.member_name;
                        return (
                          <div key={m.member_name} className={`grp-member-row ${m.is_paid ? "is-paid" : ""}`}>
                            <span className="grp-avatar">
                              {m.member_name.slice(0, 1).toUpperCase()}
                            </span>
                            <div className="grp-member-info">
                              <strong>{m.member_name}</strong>
                              <span>
                                {m.item_count} item{m.item_count === 1 ? "" : "s"}
                              </span>
                            </div>
                            <button
                              type="button"
                              className={`grp-paid-pill ${m.is_paid ? "paid" : "pending"}`}
                              disabled={isBusyPaid}
                              onClick={() => handleTogglePaid(m)}
                              title={`Click to mark ${m.member_name} as ${m.is_paid ? "Pending" : "Paid"}`}
                            >
                              {isBusyPaid ? "…" : m.is_paid ? "✓ Paid" : "Pending"}
                            </button>
                            <span className="grp-member-share">₹{m.estimated_share}</span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="grp-whatsapp-bar">
                      <input
                        type="text"
                        className="grp-upi-input"
                        value={upiId}
                        onChange={(e) => handleUpiChange(e.target.value)}
                        placeholder="Optional UPI ID (e.g. name@okaxis)"
                        aria-label="Optional UPI ID for WhatsApp split message"
                      />
                      <button
                        type="button"
                        className={`grp-wa-btn ${copiedSplit ? "copied" : ""}`}
                        onClick={handleCopyWhatsAppSplit}
                      >
                        {copiedSplit ? (
                          <>
                            <IconCheck size={13} /> Copied!
                          </>
                        ) : (
                          <>Copy for WhatsApp</>
                        )}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="grp-empty-mini">
                    Waiting for friends to join and add dishes…
                  </div>
                )}
              </div>

              {/* Combined items list */}
              {group.items?.length > 0 && (
                <div className="grp-section">
                  <div className="grp-section-head">
                    <span>Combined Items ({group.item_count})</span>
                  </div>
                  <div className="grp-items-list">
                    {group.items.map((it) => (
                      <div key={it.id} className="grp-item-row">
                        <span className={`diet-dot ${it.veg_type}`} />
                        <span className="grp-item-name">
                          {it.quantity}× {it.dish_name}
                          <small>
                            {" "}
                            · {it.member_name}
                            {it.restaurant_name ? ` (${it.restaurant_name})` : ""}
                          </small>
                          {it.note && <em className="grp-item-note">“{it.note}”</em>}
                        </span>
                        <span className="grp-item-price">₹{it.line_total}</span>
                        <button
                          type="button"
                          className="grp-item-del-btn"
                          disabled={deletingItemId === it.id}
                          onClick={() => handleRemoveItem(it)}
                          title={`Remove ${it.dish_name} (${it.member_name})`}
                          aria-label={`Remove ${it.dish_name}`}
                        >
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 6h18" />
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                            <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                          </svg>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {error && <div className="inline-alert error">{error}</div>}

              <div className="grp-footer-actions">
                <a
                  href={`${shareUrl}&as=host`}
                  className="btn secondary grp-open-link grp-add-mine-btn"
                  title="Open this room to add or adjust your own dishes"
                  onClick={(e) => {
                    if (onOpenRoom && group?.code) {
                      e.preventDefault();
                      onOpenRoom(group.code);
                    }
                  }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  <span>Add My Items</span>
                </a>
                <button
                  type="button"
                  className="btn primary grp-primary-btn"
                  disabled={importing || !group.items?.length}
                  onClick={handleImport}
                >
                  {importing
                    ? "Loading cart..."
                    : `Load into My Cart · ₹${group.total_amount}`}
                </button>
              </div>
            </div>
          )}

          {/* Manage Saved Rooms (Switch / Delete Single / Clear All) */}
          {myRooms.length > 0 && (
            <div className="grp-rooms-section">
              <div className="grp-section-head">
                <span>Your Rooms ({myRooms.length})</span>
                {myRooms.length > 1 && (
                  <button
                    type="button"
                    className="grp-clear-all-btn"
                    disabled={clearingAll}
                    onClick={handleClearAllRooms}
                  >
                    {clearingAll ? "Clearing..." : "Clear all"}
                  </button>
                )}
              </div>
              <div className="grp-rooms-list">
                {myRooms.map((r) => {
                  const isCurrent = group?.code === r.code;
                  return (
                    <div
                      key={r.code}
                      className={`grp-saved-row ${isCurrent ? "active" : ""}`}
                      onClick={() => handleSelectRoom(r.code)}
                    >
                      <div className="grp-saved-main">
                        <span className="grp-code">{r.code}</span>
                        <span className={`grp-status ${r.status.toLowerCase()}`}>
                          {r.status}
                        </span>
                        <span className="grp-saved-meta">
                          {r.item_count} item{r.item_count === 1 ? "" : "s"} · ₹{r.total_amount}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="gs-hist-icon-btn delete"
                        disabled={deletingCode === r.code}
                        onClick={(e) => handleDeleteRoom(e, r.code)}
                        title={`Delete room ${r.code}`}
                        aria-label={`Delete room ${r.code}`}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3 6h18" />
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                          <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        </svg>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
