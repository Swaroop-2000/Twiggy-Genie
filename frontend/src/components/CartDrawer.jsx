import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { clearCart, placeOrder, previewOrder, updateCartItem } from "../api";
import {
  IconAlert,
  IconBag,
  IconCheck,
  IconClock,
  IconMapPin,
  IconShield,
  IconTrash,
} from "./Icons";
import {
  clearDraftInstructions,
  getDraftInstructions,
  hasInstructionPhrase,
  MAX_INSTRUCTIONS_LEN,
  QUICK_INSTRUCTION_CHIPS,
  saveOrderInstructions,
  setDraftInstructions,
  toggleInstructionPhrase,
} from "../utils/orderNotes";
import {
  clearDraftGroupSplit,
  getDraftGroupSplit,
  saveOrderGroupSplit,
} from "../utils/groupSplitCache";
import { CartSkeleton } from "./Skeleton";
import OrderPreviewModal from "./OrderPreviewModal";

function parseLockedNotePrefix(raw = "") {
  const str = String(raw || "");
  const m = str.match(/^([A-Za-z][A-Za-z0-9 ._'-]{0,28}):\s*(.*)$/);
  if (!m) return { lockedName: "", body: str };
  return { lockedName: m[1].trim(), body: m[2] };
}

export default function CartDrawer({
  token,
  cart,
  loading,
  onCartUpdate,
  onOrderPlaced,
  onNotify,
  onNavigateExplore,
  onOpenGroupOrder,
  openGroupRoomsCount = 0,
  minimizedGroup = null,
  className = "",
}) {
  const [preview, setPreview] = useState(null);
  const [confirmHighValue, setConfirmHighValue] = useState(false);
  const [instructions, setInstructions] = useState(() => getDraftInstructions());
  const [restNotes, setRestNotes] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setDraftInstructions(instructions);
  }, [instructions]);

  useEffect(() => {
    const onExternalNote = (evt) => {
      if (typeof evt.detail === "string") setInstructions(evt.detail);
    };
    const onExternalRestNotes = (evt) => {
      if (evt.detail && typeof evt.detail === "object") {
        setRestNotes((prev) => ({ ...prev, ...evt.detail }));
      }
    };
    window.addEventListener("twiggy:draft-note-updated", onExternalNote);
    window.addEventListener("twiggy:draft-rest-notes-updated", onExternalRestNotes);
    return () => {
      window.removeEventListener("twiggy:draft-note-updated", onExternalNote);
      window.removeEventListener("twiggy:draft-rest-notes-updated", onExternalRestNotes);
    };
  }, []);

  // Invalidate preview if cart subtotal/items change
  useEffect(() => {
    setPreview(null);
    setConfirmHighValue(false);
  }, [cart?.subtotal, cart?.items?.length, cart?.restaurant?.id]);

  const handleQty = async (dishId, nextQty) => {
    setError("");
    const safeQty = Math.max(0, nextQty);
    const prevCart = cart;

    // Optimistic UI: update screen instantly before server responds, roll back on failure
    if (prevCart && Array.isArray(prevCart.items)) {
      const nextItems =
        safeQty === 0
          ? prevCart.items.filter((it) => it.dish_id !== dishId)
          : prevCart.items.map((it) =>
              it.dish_id === dishId
                ? {
                    ...it,
                    quantity: safeQty,
                    line_total: (Number(it.unit_price) || 0) * safeQty,
                  }
                : it
            );
      const nextSubtotal = nextItems.reduce((sum, it) => sum + (Number(it.line_total) || 0), 0);
      const nextCount = nextItems.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
      onCartUpdate({
        ...prevCart,
        items: nextItems,
        subtotal: nextSubtotal,
        item_count: nextCount,
      });
    }

    try {
      const updated = await updateCartItem(token, dishId, safeQty, {
        setExact: true,
      });
      onCartUpdate(updated);
    } catch (err) {
      if (prevCart) onCartUpdate(prevCart);
      setError(err.message);
      onNotify?.({ type: "error", title: "Cart update blocked", message: err.message });
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setError("");
    try {
      const updated = await clearCart(token);
      setInstructions("");
      setRestNotes({});
      clearDraftInstructions();
      clearDraftGroupSplit();
      onCartUpdate(updated);
      onNotify?.({ type: "info", message: "Cart cleared." });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    setBusy(true);
    setError("");
    setConfirmHighValue(false);
    try {
      const data = await previewOrder(token);
      setPreview(data);
    } catch (err) {
      setError(err.message);
      onNotify?.({ type: "error", title: "Cannot preview order", message: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handlePlace = async () => {
    if (!preview) return;
    setBusy(true);
    setError("");
    try {
      const savedNote = instructions.trim();
      const order = await placeOrder(
        token,
        preview.confirmation_id,
        confirmHighValue,
        cart.is_multi_restaurant ? null : savedNote || null,
        cart.is_multi_restaurant ? restNotes : null
      );
      if (cart.is_multi_restaurant && Array.isArray(order?.orders)) {
        order.orders.forEach((o) => {
          const rNote = String(restNotes[o.restaurant_id] || "").trim();
          if (rNote && o.order_id) saveOrderInstructions(o.order_id, rNote);
        });
      } else if (savedNote && order?.order_id) {
        saveOrderInstructions(order.order_id, savedNote);
      }

      // Transfer cached group order member split onto placed order(s)
      const draftSplit = getDraftGroupSplit();
      if (draftSplit) {
        const placedList = Array.isArray(order?.orders) ? order.orders : [order];
        placedList.forEach((o) => {
          if (!o?.order_id) return;
          const restItems = (draftSplit.items || []).filter(
            (it) => !it.restaurant_id || it.restaurant_id === o.restaurant_id
          );
          const names = [...new Set(restItems.map((it) => it.member_name).filter(Boolean))];
          saveOrderGroupSplit(o.order_id, {
            code: draftSplit.code,
            members: draftSplit.members || [],
            ordered_by: names.length ? names : (draftSplit.members || []).map((m) => m.member_name),
          });
        });
        clearDraftGroupSplit();
      }

      setInstructions("");
      setRestNotes({});
      clearDraftInstructions();
      setPreview(null);
      setConfirmHighValue(false);
      onCartUpdate({
        is_empty: true,
        items: [],
        subtotal: 0,
        delivery_fee: 0,
        tax: 0,
        total_amount: 0,
      });
      onOrderPlaced(order);
      onNotify?.({
        type: "success",
        title: order.order_count > 1 ? `${order.order_count} orders placed!` : "Order placed!",
        message:
          order.order_count > 1
            ? `Split across ${order.order_count} restaurants and now live.`
            : `${order.order_id} from ${order.restaurant_name} is now live.`,
      });
    } catch (err) {
      setError(err.message);
      onNotify?.({ type: "error", title: "Order rejected", message: err.message });
    } finally {
      setBusy(false);
    }
  };

  const itemCount = (cart?.items || []).reduce((sum, it) => sum + (it.quantity || 0), 0);

  return (
    <aside className={`cart-rail ${className}`}>
      <div className="cart-head">
        <div className="row-gap-sm">
          <IconBag size={18} />
          <h2>Live Cart</h2>
          {itemCount > 0 && <span className="pill brand">{itemCount}</span>}
        </div>
        {!cart?.is_empty && !loading && (
          <button
            type="button"
            className="btn-text danger"
            onClick={handleClear}
            disabled={busy}
          >
            <IconTrash size={14} /> Clear
          </button>
        )}
      </div>

      <div className="cart-body">
        {loading ? (
          <CartSkeleton />
        ) : cart?.is_empty ? (
          <div className="empty-state compact">
            <div className="empty-icon">
              <IconBag size={24} />
            </div>
            <h3>Your cart is empty</h3>
            <p>
              Ask Genie for safe recommendations or browse menus filtered automatically for your diet.
            </p>
            {onNavigateExplore && (
              <button
                type="button"
                className="btn secondary"
                onClick={onNavigateExplore}
              >
                Explore safe menus
              </button>
            )}
            {onOpenGroupOrder && (
              <button
                type="button"
                className="cart-empty-group-btn"
                onClick={onOpenGroupOrder}
              >
                {openGroupRoomsCount > 0
                  ? `Open Group Rooms (${openGroupRoomsCount})`
                  : "+ Start Group Order"}
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="cart-restaurant">
              <div>
                <div className="cart-rest-name">
                  {cart.is_multi_restaurant
                    ? `${cart.restaurants.length} Restaurants`
                    : cart.restaurant?.name}
                </div>
                <div className="meta-inline">
                  <span className="meta-chip">
                    <IconClock size={12} /> ~{cart.estimated_eta_minutes} min
                  </span>
                  {!cart.is_multi_restaurant && (
                    <span className="meta-chip">
                      <IconMapPin size={12} /> {cart.restaurant?.distance_km} km
                    </span>
                  )}
                </div>
              </div>
              <div className="cart-rest-actions">
                <span className="pill emerald">
                  <IconShield size={11} /> Safe
                </span>
                {onOpenGroupOrder && (
                  <button
                    type="button"
                    className="cart-group-btn"
                    onClick={onOpenGroupOrder}
                    title="Open or start a shared group order link"
                  >
                    {openGroupRoomsCount > 0
                      ? `+ Group (${openGroupRoomsCount})`
                      : "+ Group"}
                  </button>
                )}
              </div>
            </div>

            <div className="cart-list">
              {(cart.is_multi_restaurant ? cart.restaurants : [{ id: cart.restaurant?.id, name: cart.restaurant?.name, items: cart.items }]).map((group) => (
                <div key={group.id || "single"} className={cart.is_multi_restaurant ? "cart-rest-group" : ""}>
                  {cart.is_multi_restaurant && (
                    <div className="cart-group-label">
                      <span>{group.name}</span>
                      <span>₹{group.subtotal}</span>
                    </div>
                  )}
                  {group.items.map((item) => {
                    const draftSplit = getDraftGroupSplit();
                    const orderedByNames = draftSplit?.items
                      ? [
                          ...new Set(
                            draftSplit.items
                              .filter(
                                (si) =>
                                  (si.dish_id && si.dish_id === item.dish_id) ||
                                  (!si.dish_id && si.dish_name === item.dish_name)
                              )
                              .map((si) => si.member_name)
                              .filter(Boolean)
                          ),
                        ]
                      : [];
                    return (
                    <div key={item.dish_id} className="cart-item">
                      <div className="cart-item-info">
                        <div className="cart-item-title">
                          <span className={`diet-dot ${item.veg_type}`} />
                          <span>{item.dish_name}</span>
                        </div>
                        <div className="cart-item-sub">
                          ₹{item.unit_price} each
                          {orderedByNames.length > 0 && (
                            <span className="cart-owner-pill">
                              {orderedByNames.join(", ")}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="qty-stepper">
                        <button
                          type="button"
                          onClick={() => handleQty(item.dish_id, item.quantity - 1)}
                          aria-label={`Decrease quantity of ${item.dish_name}`}
                        >
                          −
                        </button>
                        <motion.span
                          key={item.quantity}
                          initial={{ scale: 0.72, opacity: 0.45 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ duration: 0.14 }}
                        >
                          {item.quantity}
                        </motion.span>
                        <button
                          type="button"
                          onClick={() => handleQty(item.dish_id, item.quantity + 1)}
                          aria-label={`Increase quantity of ${item.dish_name}`}
                        >
                          +
                        </button>
                      </div>

                      <div className="cart-line-price">₹{item.line_total}</div>
                    </div>
                    );
                  })}
                  {cart.is_multi_restaurant && (() => {
                    const { lockedName, body } = parseLockedNotePrefix(restNotes[group.id] || "");
                    return (
                      <div className={`cart-rest-note-wrap ${lockedName ? "has-lock" : ""}`}>
                        {lockedName && (
                          <span className="cart-note-name-lock" title="Locked member name">
                            {lockedName}
                          </span>
                        )}
                        <input
                          type="text"
                          className="cart-rest-note-input"
                          maxLength={MAX_INSTRUCTIONS_LEN}
                          value={lockedName ? body : restNotes[group.id] || ""}
                          onChange={(e) => {
                            const nextVal = lockedName
                              ? `${lockedName}: ${e.target.value}`
                              : e.target.value;
                            setRestNotes((prev) => ({ ...prev, [group.id]: nextVal }));
                          }}
                          placeholder={
                            lockedName
                              ? `Note for ${lockedName}…`
                              : `Note for ${group.name} (optional)…`
                          }
                          aria-label={
                            lockedName
                              ? `Cooking note for ${lockedName} at ${group.name}`
                              : `Cooking note for ${group.name}`
                          }
                        />
                      </div>
                    );
                  })()}
                </div>
              ))}
            </div>

            {!cart.is_multi_restaurant && (
            <div className="cart-notes-card">
              <div className="cart-notes-head">
                <span className="cart-notes-title">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                  Cooking &amp; Delivery Notes
                </span>
                <span className="cart-notes-count">
                  {instructions.trim() ? (
                    <span className="cart-notes-saved">Saved</span>
                  ) : null}
                  {instructions.length}/{MAX_INSTRUCTIONS_LEN}
                </span>
              </div>

              <div className="cart-notes-chips">
                {QUICK_INSTRUCTION_CHIPS.map((chip) => {
                  const active = hasInstructionPhrase(instructions, chip);
                  return (
                    <button
                      key={chip}
                      type="button"
                      className={`cart-note-chip ${active ? "active" : ""}`}
                      onClick={() =>
                        setInstructions((prev) => toggleInstructionPhrase(prev, chip))
                      }
                    >
                      {active ? "✓ " : "+ "}
                      {chip}
                    </button>
                  );
                })}
              </div>

              <div className="cart-notes-input-wrap">
                <textarea
                  rows={2}
                  maxLength={MAX_INSTRUCTIONS_LEN}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder={'e.g. "Less spicy" or "Don\'t ring the doorbell."'}
                  aria-label="Cooking and delivery instructions"
                />
                {instructions && (
                  <button
                    type="button"
                    className="cart-notes-clear"
                    onClick={() => setInstructions("")}
                    aria-label="Clear instructions"
                    title="Clear note"
                  >
                    ×
                  </button>
                )}
              </div>
            </div>
            )}

            <div className="bill-card">
              <div className="bill-row">
                <span>Item total</span>
                <span>₹{cart.subtotal}</span>
              </div>
              <div className="bill-row">
                <span>Delivery fee</span>
                <span className={cart.delivery_fee === 0 ? "text-emerald" : ""}>
                  {cart.delivery_fee === 0 ? "FREE" : `₹${cart.delivery_fee}`}
                </span>
              </div>
              <div className="bill-row">
                <span>GST &amp; charges (5%)</span>
                <span>₹{cart.tax}</span>
              </div>
              <div className="divider tight" />
              <div className="bill-row total">
                <span>To pay</span>
                <span>₹{cart.total_amount}</span>
              </div>
              {cart.delivery_fee > 0 && (
                <div className="bill-hint">
                  Add ₹{Math.max(0, 500 - cart.subtotal)} more for free delivery
                </div>
              )}
            </div>

            {error && (
              <div className="inline-alert error">
                <IconAlert size={15} />
                <span>{error}</span>
              </div>
            )}
          </>
        )}
      </div>

      {!loading && (!cart?.is_empty || minimizedGroup) && (
        <div className="cart-footer">
          {minimizedGroup && (
            <button
              type="button"
              className="cart-grp-dock-pill"
              onClick={minimizedGroup.restore}
              title="Restore Group Order dialog"
            >
              <span className="grp-min-dot" />
              <span className="grp-min-code">{minimizedGroup.code}</span>
              <span className="grp-min-meta">
                {minimizedGroup.item_count} item{minimizedGroup.item_count === 1 ? "" : "s"} · ₹{minimizedGroup.total_amount}
              </span>
            </button>
          )}
          {!cart?.is_empty && (
            <button
              type="button"
              className="btn primary full lg"
              onClick={handlePreview}
              disabled={busy}
            >
              {busy ? "Validating safety..." : "Preview Order"}
            </button>
          )}
        </div>
      )}

      <OrderPreviewModal
        preview={preview}
        cart={cart}
        instructions={instructions}
        restNotes={restNotes}
        confirmHighValue={confirmHighValue}
        onToggleHighValue={setConfirmHighValue}
        busy={busy}
        error={error}
        onClose={() => setPreview(null)}
        onConfirm={handlePlace}
      />
    </aside>
  );
}
