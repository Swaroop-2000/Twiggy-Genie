import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { buildSmartMeal, updateCartItem } from "../api";
import { MEAL_STYLES } from "../utils/budgetOptimizer";
import { getDishCategoryLabel, getMatchedDishPhoto } from "../utils/dishMedia";
import { IconClose, IconFlame, IconShield, IconSparkles, IconStar } from "./Icons";

const BUDGET_PRESETS = [250, 350, 500, 750, 1000];
const SLIDER_MIN = 150;
const SLIDER_MAX = 1500;

const COURSE_LABELS = {
  main: "Main",
  side: "Side",
  drink: "Drink",
  dessert: "Dessert",
};

export default function BudgetMealModal({
  open,
  token,
  user,
  onClose,
  onCartUpdate,
  onNotify,
}) {
  const [budget, setBudget] = useState(() => Number(user?.default_budget) || 500);
  const [committedBudget, setCommittedBudget] = useState(
    () => Number(user?.default_budget) || 500
  );
  const [budgetInput, setBudgetInput] = useState(() =>
    String(Number(user?.default_budget) || 500)
  );
  const [isDragging, setIsDragging] = useState(false);
  const [style, setStyle] = useState("balanced");
  const [seed, setSeed] = useState(0);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [combo, setCombo] = useState({
    items: [],
    subtotal: 0,
    remaining: 500,
    restaurant_count: 0,
    is_single_restaurant: false,
    scanned_dishes: 0,
    safe_dishes: 0,
  });
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Debounce combo recalculation so dragging the slider stays silky smooth at 60fps
  useEffect(() => {
    if (isDragging) return;
    const t = setTimeout(() => {
      setCommittedBudget(budget);
    }, 100);
    return () => clearTimeout(t);
  }, [budget, isDragging]);

  // Query full open, diet- & allergen-safe database catalog via read-only /api/meal-builder
  useEffect(() => {
    if (!open || !token) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    (async () => {
      try {
        const res = await buildSmartMeal(token, {
          budget: committedBudget,
          style,
          variant: seed,
        });
        if (!cancelled) setCombo(res);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, token, committedBudget, style, seed]);

  const applyBudget = (nextVal) => {
    const clean = Math.max(50, Math.min(10000, Math.round(Number(nextVal) || 500)));
    setBudget(clean);
    setBudgetInput(String(clean));
    setCommittedBudget(clean);
    setSeed(0);
  };

  const handleBudgetInputChange = (e) => {
    const raw = e.target.value.replace(/[^\d]/g, "").slice(0, 5);
    setBudgetInput(raw);
    const parsed = Number(raw);
    if (raw && Number.isFinite(parsed) && parsed >= 50) {
      setBudget(Math.min(10000, parsed));
      setSeed(0);
    }
  };

  const handleBudgetInputBlur = () => {
    const parsed = Number(budgetInput);
    if (!budgetInput || !Number.isFinite(parsed) || parsed < 50) {
      applyBudget(Math.max(50, budget));
    } else {
      applyBudget(parsed);
    }
  };

  const handleAddCombo = async () => {
    if (!combo.items?.length || adding) return;
    setAdding(true);
    setError("");
    try {
      let latestCart = null;
      for (let i = 0; i < combo.items.length; i += 1) {
        const d = combo.items[i];
        latestCart = await updateCartItem(token, d.id, 1, {
          replaceCart: i === 0,
        });
      }
      if (latestCart) onCartUpdate?.(latestCart);
      onNotify?.({
        type: "success",
        title: "Meal combo added!",
        message: `${combo.items.length} safe dish(es) loaded for ₹${combo.subtotal}.`,
      });
      onClose?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setAdding(false);
    }
  };

  const activeStyleLabel = MEAL_STYLES.find((s) => s.id === style)?.label || "Balanced";
  const isUpdatingCombo = loading || isDragging || budget !== committedBudget;

  const clampedSliderVal = Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, budget));
  const sliderPct = ((clampedSliderVal - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN)) * 100;
  const inputCh = Math.max(1, (budgetInput || "0").length);

  if (!open) return null;

  return createPortal(
    <AnimatePresence>
      <motion.div
        className="modal-backdrop bmo-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        onClick={onClose}
      >
        <motion.div
          className="modal-card bmo-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Build My Meal Budget Optimizer"
          initial={{ opacity: 0, scale: 0.94, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ type: "spring", stiffness: 410, damping: 32 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="bmo-head">
            <div>
              <div className="grp-eyebrow">
                <IconSparkles size={12} /> Smart Budget Optimizer
              </div>
              <h2>Build My Meal</h2>
            </div>
            <button
              type="button"
              className="chd-close-btn"
              onClick={onClose}
              aria-label="Close budget optimizer"
            >
              <IconClose size={16} />
            </button>
          </div>

          <div className="bmo-safety-line">
            <IconShield size={13} />
            <span>
              Strictly filtered for <strong>{user?.diet || "veg"}</strong>
              {user?.allergens?.length ? ` · blocking ${user.allergens.join(", ")}` : ""}
              {user?.city ? ` · ${user.city}` : ""}
            </span>
          </div>

          {/* Minimal 60fps Custom Track Slider + Clean Centered Typeable Amount */}
          <div className="bmo-control-card bmo-minimal-card">
            <div className="bmo-hero-budget">
              <div
                className={`bmo-budget-input-wrap ${isDragging ? "is-active" : ""}`}
                title="Click to type any budget from ₹50 to ₹10,000"
              >
                <span className="bmo-currency">₹</span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="bmo-budget-input-clean"
                  style={{ width: `${inputCh + 0.35}ch` }}
                  value={budgetInput}
                  onChange={handleBudgetInputChange}
                  onBlur={handleBudgetInputBlur}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.currentTarget.blur();
                    }
                  }}
                  aria-label="Type target budget in rupees"
                />
              </div>
              <span className="bmo-hero-hint">Drag smoothly or tap amount to type</span>
            </div>

            {/* Layered visual track immune to global input CSS */}
            <div className={`bmo-custom-slider ${isDragging ? "is-dragging" : ""}`}>
              <div className="bmo-track-bg" />
              <div
                className="bmo-track-fill"
                style={{ width: `${sliderPct}%` }}
              />
              <div
                className="bmo-track-thumb"
                style={{ left: `${sliderPct}%` }}
              />
              <input
                type="range"
                className="bmo-slider-hit"
                min={SLIDER_MIN}
                max={SLIDER_MAX}
                step={1}
                value={clampedSliderVal}
                onPointerDown={() => setIsDragging(true)}
                onPointerUp={() => {
                  setIsDragging(false);
                  setCommittedBudget(budget);
                }}
                onPointerCancel={() => setIsDragging(false)}
                onTouchStart={() => setIsDragging(true)}
                onTouchEnd={() => {
                  setIsDragging(false);
                  setCommittedBudget(budget);
                }}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setBudget(v);
                  setBudgetInput(String(v));
                  setSeed(0);
                }}
                aria-label="Target budget slider"
              />
            </div>

            <div className="bmo-slider-scale">
              <span>₹{SLIDER_MIN}</span>
              <span>₹{Math.round((SLIDER_MIN + SLIDER_MAX) / 2)}</span>
              <span>₹{SLIDER_MAX}+</span>
            </div>

            <div className="bmo-presets">
              {BUDGET_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`bmo-preset-pill ${budget === p ? "active" : ""}`}
                  onClick={() => applyBudget(p)}
                >
                  ₹{p}
                </button>
              ))}
            </div>
          </div>

          {/* Style Chips */}
          <div className="bmo-styles">
            {MEAL_STYLES.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`bmo-style-pill ${style === s.id ? "active" : ""}`}
                onClick={() => {
                  setStyle(s.id);
                  setSeed(0);
                }}
                title={s.desc}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Generated Combo Preview with Smooth Loading / Shimmer */}
          <div className="bmo-results">
            <div className="bmo-results-head">
              <div className="bmo-results-meta">
                <span>
                  {isUpdatingCombo ? (
                    <span className="bmo-live-status">
                      <span className="bmo-spinner" aria-hidden="true" />
                      {isDragging
                        ? `Previewing under ₹${budget}…`
                        : `Finding best ${activeStyleLabel} combo…`}
                    </span>
                  ) : (
                    <>
                      Recommended Combo ({combo.items?.length || 0}{" "}
                      {(combo.items?.length || 0) === 1 ? "dish" : "dishes"})
                    </>
                  )}
                </span>
                {combo.scanned_dishes > 0 && !isUpdatingCombo && (
                  <small className="bmo-scan-badge">
                    {combo.safe_dishes} safe / {combo.scanned_dishes} scanned
                    {combo.is_single_restaurant ? " · 1 kitchen" : ""}
                  </small>
                )}
              </div>
              <button
                type="button"
                className="bmo-shuffle-btn"
                disabled={isUpdatingCombo || !combo.safe_dishes}
                onClick={() => setSeed((n) => n + 1)}
              >
                <span className={loading ? "bmo-spin-icon" : ""}>↻</span> Shuffle Combo
              </button>
            </div>

            {error ? (
              <div className="inline-alert error">{error}</div>
            ) : isUpdatingCombo ? (
              <div className="bmo-skeleton-list" aria-busy="true" aria-label="Updating meal combo">
                <div className="bmo-skeleton-row">
                  <div className="bmo-skel bmo-skel-thumb" />
                  <div className="bmo-skel-lines">
                    <div className="bmo-skel bmo-skel-title" />
                    <div className="bmo-skel bmo-skel-sub" />
                  </div>
                  <div className="bmo-skel bmo-skel-price" />
                </div>
                <div className="bmo-skeleton-row">
                  <div className="bmo-skel bmo-skel-thumb" />
                  <div className="bmo-skel-lines">
                    <div className="bmo-skel bmo-skel-title short" />
                    <div className="bmo-skel bmo-skel-sub" />
                  </div>
                  <div className="bmo-skel bmo-skel-price" />
                </div>
              </div>
            ) : !combo.items?.length ? (
              <div className="bmo-empty">
                No safe dishes fit under ₹{committedBudget}. Try raising the budget slightly.
              </div>
            ) : (
              <div className="bmo-combo-list">
                {combo.items.map((d) => {
                  const matchedPhoto = d.image || getMatchedDishPhoto(d.name, d.cuisine);
                  const catMeta = matchedPhoto ? null : getDishCategoryLabel(d.name, d.cuisine);
                  return (
                  <div key={d.id} className="bmo-dish-row">
                    {matchedPhoto ? (
                      <img
                        src={matchedPhoto}
                        alt={d.name}
                        className="bmo-dish-thumb"
                      />
                    ) : (
                      <div
                        className="bmo-dish-thumb chat-dish-emblem"
                        style={{
                          background: `radial-gradient(circle at 50% 35%, ${catMeta.accent}28 0%, rgba(16, 18, 26, 0.96) 72%)`,
                          border: "1px solid rgba(255, 255, 255, 0.1)",
                        }}
                        aria-label={catMeta.label}
                        title={catMeta.label}
                      >
                        <span className="chat-dish-emblem-icon" style={{ fontSize: "1.45rem" }} aria-hidden="true">
                          {catMeta.icon}
                        </span>
                      </div>
                    )}
                    <div className="bmo-dish-info">
                      <div className="bmo-dish-title">
                        <span className={`diet-dot ${d.veg_type || "veg"}`} />
                        <strong>{d.name}</strong>
                        {d.course && COURSE_LABELS[d.course] && (
                          <span className={`bmo-course-tag ${d.course}`}>
                            {COURSE_LABELS[d.course]}
                          </span>
                        )}
                      </div>
                      <div className="bmo-dish-meta">
                        <span>{d.restaurant_name}</span>
                        <span>·</span>
                        <span className="meta-chip">
                          <IconStar size={10} /> {Number(d.rating || 4.3).toFixed(1)}
                        </span>
                        {d.spice_level >= 3 && (
                          <span className="meta-chip spice">
                            <IconFlame size={10} /> Spicy
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="bmo-dish-price">₹{d.price}</span>
                  </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bmo-foot">
            <div className="bmo-total-block">
              <div className="bmo-total-line">
                <span>Combo Total</span>
                <strong>{isUpdatingCombo ? "…" : `₹${combo.subtotal || 0}`}</strong>
              </div>
              {combo.items?.length > 0 && !isUpdatingCombo && (
                <span className="bmo-savings-pill">
                  ₹{combo.remaining} under budget
                </span>
              )}
            </div>
            <button
              type="button"
              className="btn primary bmo-add-btn"
              disabled={adding || isUpdatingCombo || !combo.items?.length}
              onClick={handleAddCombo}
            >
              {adding
                ? "Adding combo..."
                : isUpdatingCombo
                  ? "Updating combo…"
                  : `Add Combo to Cart · ₹${combo.subtotal || 0}`}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body
  );
}
