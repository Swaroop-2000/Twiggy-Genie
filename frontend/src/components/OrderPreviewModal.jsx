import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  IconAlert,
  IconCheck,
  IconClock,
  IconClose,
  IconMapPin,
  IconShield,
} from "./Icons";
import { getDraftGroupSplit } from "../utils/groupSplitCache";

export default function OrderPreviewModal({
  preview,
  cart,
  instructions = "",
  restNotes = {},
  confirmHighValue,
  onToggleHighValue,
  busy,
  error,
  onClose,
  onConfirm,
}) {
  useEffect(() => {
    if (!preview) return;
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview, busy, onClose]);

  if (typeof document === "undefined") return null;

  const isMulti = Boolean(preview?.is_multi_restaurant || cart?.is_multi_restaurant);
  const restaurants =
    Array.isArray(preview?.restaurants) && preview.restaurants.length > 0
      ? preview.restaurants
      : Array.isArray(cart?.restaurants) && cart.restaurants.length > 0
        ? cart.restaurants
        : preview?.restaurant
          ? [{ ...preview.restaurant, items: preview.items || [], subtotal: preview.subtotal }]
          : [];

  const draftSplit = getDraftGroupSplit();
  const singleNote = String(instructions || "").trim();

  return createPortal(
    <AnimatePresence>
      {preview && (
        <motion.div
          className="modal-backdrop opm-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => !busy && onClose?.()}
        >
          <motion.div
            className="modal-card opm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="opm-title"
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: "spring", stiffness: 410, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="opm-head">
              <div>
                <div className="opm-badges">
                  <span className="pill emerald">
                    <IconShield size={11} /> Safety Verified
                  </span>
                  <span className="opm-conf-id" title="One-time confirmation ID">
                    <IconCheck size={11} /> {preview.confirmation_id}
                  </span>
                </div>
                <h2 id="opm-title">Review &amp; Confirm Order</h2>
              </div>
              <button
                type="button"
                className="chd-close-btn"
                disabled={busy}
                onClick={onClose}
                aria-label="Close review modal"
              >
                <IconClose size={16} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="opm-body">
              {/* Delivery Address */}
              <div className="opm-address-card">
                <span className="opm-pin-badge">
                  <IconMapPin size={15} />
                </span>
                <div className="opm-address-text">
                  <span className="opm-label">Delivery Address (Locked server-side)</span>
                  <strong>{preview.delivery_address}</strong>
                  <span className="opm-sub">{preview.city} · Est. arrival ~{preview.estimated_eta_minutes} min</span>
                </div>
              </div>

              {/* Group Order split banner (when checked out from a Group Room) */}
              {draftSplit?.members?.length > 0 && (
                <div className="opm-group-card">
                  <div className="opm-group-head">
                    <span className="order-split-code">{draftSplit.code}</span>
                    <span>Group Order Split</span>
                  </div>
                  <div className="opm-group-members">
                    {draftSplit.members.map((m) => (
                      <span key={m.member_name} className="opm-member-chip">
                        <strong>{m.member_name}</strong> · ₹{m.estimated_share}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Per-restaurant items & notes */}
              <div className="opm-restaurants">
                {restaurants.map((rest) => {
                  const noteForRest = isMulti
                    ? String(restNotes[rest.id] || "").trim()
                    : singleNote;
                  return (
                    <div key={rest.id || rest.name} className="opm-rest-card">
                      <div className="opm-rest-head">
                        <div>
                          <div className="opm-rest-name">{rest.name}</div>
                          <div className="opm-rest-meta">
                            <IconClock size={11} /> ~{rest.estimated_eta_minutes || preview.estimated_eta_minutes} min
                            {isMulti && rest.delivery_fee !== undefined && (
                              <> · Delivery {rest.delivery_fee === 0 ? "FREE" : `₹${rest.delivery_fee}`}</>
                            )}
                          </div>
                        </div>
                        <span className="opm-rest-sub">₹{rest.subtotal}</span>
                      </div>

                      <div className="opm-items">
                        {(rest.items || []).map((it) => {
                          const owners = draftSplit?.items
                            ? [
                                ...new Set(
                                  draftSplit.items
                                    .filter(
                                      (si) =>
                                        (si.dish_id && si.dish_id === it.dish_id) ||
                                        (!si.dish_id && si.dish_name === it.dish_name)
                                    )
                                    .map((si) => si.member_name)
                                    .filter(Boolean)
                                ),
                              ]
                            : [];
                          return (
                            <div key={it.dish_id} className="opm-item-row">
                              <span className={`diet-dot ${it.veg_type}`} />
                              <span className="opm-item-name">
                                {it.quantity}× {it.dish_name}
                                {owners.length > 0 && (
                                  <span className="cart-owner-pill">
                                    {owners.join(", ")}
                                  </span>
                                )}
                              </span>
                              <span className="opm-item-price">₹{it.line_total}</span>
                            </div>
                          );
                        })}
                      </div>

                      {noteForRest ? (
                        <div className="opm-note-strip">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
                          </svg>
                          <span>
                            <strong>Note:</strong> {noteForRest}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {/* Full Bill Breakdown */}
              <div className="opm-bill-card">
                <div className="bill-row">
                  <span>Item total</span>
                  <span>₹{preview.subtotal}</span>
                </div>
                <div className="bill-row">
                  <span>Delivery fee</span>
                  <span className={preview.delivery_fee === 0 ? "text-emerald" : ""}>
                    {preview.delivery_fee === 0 ? "FREE" : `₹${preview.delivery_fee}`}
                  </span>
                </div>
                <div className="bill-row">
                  <span>GST &amp; charges (5%)</span>
                  <span>₹{preview.tax}</span>
                </div>
                <div className="divider tight" />
                <div className="bill-row total">
                  <span>To pay</span>
                  <span className="opm-grand-total">₹{preview.total_amount}</span>
                </div>
              </div>

              {/* High-value guardrail (> ₹2,000) */}
              {preview.requires_high_value_reconfirm && (
                <label className="high-value-guard opm-high-value">
                  <input
                    type="checkbox"
                    checked={confirmHighValue}
                    onChange={(e) => onToggleHighValue?.(e.target.checked)}
                  />
                  <span>
                    <strong>High-value guardrail:</strong> Order total is{" "}
                    <strong>₹{preview.total_amount}</strong> (above ₹2,000). Tick to confirm
                    again before placing.
                  </span>
                </label>
              )}

              {error && (
                <div className="inline-alert error">
                  <IconAlert size={15} />
                  <span>{error}</span>
                </div>
              )}
            </div>

            {/* Sticky Footer */}
            <div className="opm-foot">
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={onClose}
              >
                Edit Cart
              </button>
              <button
                type="button"
                className="btn primary opm-pay-btn"
                disabled={busy || (preview.requires_high_value_reconfirm && !confirmHighValue)}
                onClick={onConfirm}
              >
                {busy ? "Placing order..." : `Confirm & Pay ₹${preview.total_amount}`}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
