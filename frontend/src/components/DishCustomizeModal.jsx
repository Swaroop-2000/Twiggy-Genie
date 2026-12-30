import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { getDishCategoryLabel, getMatchedDishPhoto } from "../utils/dishMedia";
import { IconCheck, IconClock, IconClose, IconFlame, IconStar } from "./Icons";

const SIZE_OPTIONS = [
  { id: "regular", label: "Regular", delta: 0, note: "Standard portion" },
  { id: "large", label: "Large", delta: 60, note: "Hearty sharing size" },
];

const SPICE_OPTIONS = [
  { id: "mild", label: "Mild", flames: 1 },
  { id: "medium", label: "Medium", flames: 2 },
  { id: "spicy", label: "Spicy", flames: 3 },
  { id: "extra_hot", label: "Extra Hot", flames: 4 },
];

const ADDON_OPTIONS = [
  { id: "extra_cheese", label: "Extra Cheese", price: 40 },
  { id: "butter_naan", label: "Butter Naan", price: 45 },
  { id: "drinks", label: "Cold Drink / Lassi", price: 65 },
  { id: "raita", label: "Mint Raita", price: 30 },
  { id: "chutney", label: "Extra Chutney", price: 15 },
];

function initialSpiceFromLevel(level) {
  if (level >= 4) return "extra_hot";
  if (level === 3) return "spicy";
  if (level === 2) return "medium";
  return "mild";
}

export default function DishCustomizeModal({ dish, busy, onClose, onConfirm }) {
  const [size, setSize] = useState("regular");
  const [spice, setSpice] = useState("medium");
  const [addons, setAddons] = useState([]);
  const [qty, setQty] = useState(1);

  useEffect(() => {
    if (!dish) return;
    setSize("regular");
    setSpice(initialSpiceFromLevel(dish.spice_level));
    setAddons([]);
    setQty(1);
  }, [dish]);

  useEffect(() => {
    if (!dish) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dish, onClose]);

  const toggleAddon = (id) => {
    setAddons((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const sizeObj = SIZE_OPTIONS.find((s) => s.id === size) || SIZE_OPTIONS[0];
  const spiceObj = SPICE_OPTIONS.find((s) => s.id === spice) || SPICE_OPTIONS[1];
  const addonObjs = ADDON_OPTIONS.filter((a) => addons.includes(a.id));
  const addonsTotal = addonObjs.reduce((sum, a) => sum + a.price, 0);
  const basePrice = dish ? Number(dish.price || 0) : 0;
  const customUnitTotal = basePrice + sizeObj.delta + addonsTotal;
  const customGrandTotal = customUnitTotal * qty;
  const photo = dish ? dish.image || getMatchedDishPhoto(dish.name, dish.cuisine) : "";
  const catMeta = dish && !photo ? getDishCategoryLabel(dish.name, dish.cuisine) : null;

  const handleConfirm = () => {
    if (!dish) return;
    onConfirm({
      dish,
      quantity: qty,
      size: sizeObj,
      spice: spiceObj,
      addons: addonObjs,
      estimatedTotal: customGrandTotal,
    });
  };

  return (
    <AnimatePresence>
      {dish && (
        <motion.div
          className="modal-backdrop cust-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.div
            className="modal-card cust-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cust-dish-title"
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Photo Banner */}
            <div className="cust-hero">
              {photo ? (
                <img src={photo} alt={dish.name} />
              ) : (
                <div
                  className="chat-dish-emblem"
                  style={{
                    background: `radial-gradient(circle at 50% 35%, ${catMeta.accent}2c 0%, rgba(16, 18, 26, 0.98) 72%)`,
                  }}
                >
                  <span className="chat-dish-emblem-icon" style={{ fontSize: "2.6rem" }} aria-hidden="true">
                    {catMeta.icon}
                  </span>
                  <span className="chat-dish-emblem-label">{catMeta.label}</span>
                </div>
              )}
              <div className="cust-hero-scrim" />
              <button
                type="button"
                className="cust-close-btn"
                onClick={onClose}
                aria-label="Close customization"
              >
                <IconClose size={17} />
              </button>

              <div className="cust-hero-info">
                <div className="cust-hero-badges">
                  <span className={`diet-dot ${dish.veg_type || "veg"}`} />
                  {dish.jain_friendly && <span className="chat-mini-tag jain">Jain</span>}
                  {typeof dish.rating === "number" && (
                    <span className="cust-meta-pill">
                      <IconStar size={11} /> {dish.rating.toFixed(1)}
                    </span>
                  )}
                  {dish.delivery_eta_minutes ? (
                    <span className="cust-meta-pill">
                      <IconClock size={11} /> ~{dish.delivery_eta_minutes} min
                    </span>
                  ) : null}
                </div>
                <h2 id="cust-dish-title">{dish.name}</h2>
                {dish.restaurant_name && (
                  <p className="cust-rest">{dish.restaurant_name}</p>
                )}
              </div>
            </div>

            {/* Scrollable Options Body */}
            <div className="cust-body">
              {/* Size */}
              <div className="cust-section">
                <div className="cust-section-head">
                  <span>Portion Size</span>
                  <span className="cust-req-pill">Required</span>
                </div>
                <div className="cust-size-grid">
                  {SIZE_OPTIONS.map((opt) => {
                    const active = size === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`cust-option-card ${active ? "active" : ""}`}
                        onClick={() => setSize(opt.id)}
                      >
                        <div>
                          <strong>{opt.label}</strong>
                          <span>{opt.note}</span>
                        </div>
                        <span className="cust-opt-price">
                          {opt.delta === 0 ? `₹${basePrice}` : `+₹${opt.delta}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Spice Level */}
              <div className="cust-section">
                <div className="cust-section-head">
                  <span>Spice Level</span>
                  <span className="cust-opt-hint">Tap to adjust</span>
                </div>
                <div className="cust-pill-row">
                  {SPICE_OPTIONS.map((opt) => {
                    const active = spice === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`cust-chip ${active ? "active-spice" : ""}`}
                        onClick={() => setSpice(opt.id)}
                      >
                        {opt.flames >= 3 && <IconFlame size={12} />}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Add-ons */}
              <div className="cust-section">
                <div className="cust-section-head">
                  <span>Add-ons</span>
                  <span className="cust-opt-hint">Optional</span>
                </div>
                <div className="cust-addon-grid">
                  {ADDON_OPTIONS.map((opt) => {
                    const active = addons.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`cust-addon-chip ${active ? "active" : ""}`}
                        onClick={() => toggleAddon(opt.id)}
                      >
                        <span className="cust-addon-check">
                          {active && <IconCheck size={11} />}
                        </span>
                        <span className="cust-addon-name">{opt.label}</span>
                        <span className="cust-addon-price">+₹{opt.price}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="cust-note">
                Base dish (₹{basePrice} × {qty}) is added to your live cart; your selected size,
                spice &amp; add-on preferences are saved in chat.
              </div>
            </div>

            {/* Footer Actions */}
            <div className="cust-footer">
              <div className="qty-stepper cust-qty">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                >
                  −
                </button>
                <motion.span
                  key={qty}
                  initial={{ scale: 0.72, opacity: 0.45 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.14 }}
                >
                  {qty}
                </motion.span>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(10, q + 1))}
                  aria-label="Increase quantity"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                className="btn primary cust-confirm-btn"
                disabled={busy}
                onClick={handleConfirm}
              >
                {busy
                  ? "Adding..."
                  : `Add to Cart · ₹${basePrice * qty}${
                      addonsTotal + sizeObj.delta > 0 ? ` (+₹${(addonsTotal + sizeObj.delta) * qty} prefs)` : ""
                    }`}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
