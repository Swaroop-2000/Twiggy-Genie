import React from "react";
import { motion } from "framer-motion";
import { getDishCategoryLabel, getMatchedDishPhoto } from "../utils/dishMedia";
import { IconClock, IconFlame, IconStar } from "./Icons";

export default function ChatDishCards({ dishes, onSelectAdd, addingDishId }) {
  if (!dishes || dishes.length === 0) return null;

  return (
    <div className="chat-dish-grid" role="list" aria-label="Recommended dishes">
      {dishes.map((dish, idx) => {
        const photo = dish.image || getMatchedDishPhoto(dish.name, dish.cuisine);
        const catMeta = photo ? null : getDishCategoryLabel(dish.name, dish.cuisine);
        const isAdding = addingDishId === dish.id;
        const vegLabel =
          dish.veg_type === "veg"
            ? "Vegetarian"
            : dish.veg_type === "egg"
              ? "Contains Egg"
              : "Non-Vegetarian";

        return (
          <motion.article
            key={dish.id || `${dish.name}-${idx}`}
            className="chat-dish-card"
            role="listitem"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: Math.min(idx * 0.04, 0.24), ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="chat-dish-media">
              {photo ? (
                <img src={photo} alt={dish.name} loading="lazy" />
              ) : (
                <div
                  className="chat-dish-emblem"
                  style={{
                    background: `radial-gradient(circle at 50% 35%, ${catMeta.accent}28 0%, rgba(16, 18, 26, 0.96) 72%)`,
                  }}
                >
                  <span className="chat-dish-emblem-icon" aria-hidden="true">
                    {catMeta.icon}
                  </span>
                  <span className="chat-dish-emblem-label">{catMeta.label}</span>
                </div>
              )}
              <div className="chat-dish-scrim" />

              {typeof dish.rating === "number" && (
                <span className="chat-dish-rating">
                  <IconStar size={10} /> {dish.rating.toFixed(1)}
                </span>
              )}

              {dish.delivery_eta_minutes ? (
                <span className="chat-dish-eta">
                  <IconClock size={10} /> {dish.delivery_eta_minutes}m
                </span>
              ) : null}

              <span
                className={`chat-dish-veg-badge ${dish.veg_type || "veg"}`}
                title={vegLabel}
                aria-label={vegLabel}
              >
                <span className={`diet-dot ${dish.veg_type || "veg"}`} />
              </span>
            </div>

            <div className="chat-dish-body">
              <div className="chat-dish-title" title={dish.name}>
                {dish.name}
              </div>

              {dish.restaurant_name && (
                <div className="chat-dish-rest" title={dish.restaurant_name}>
                  {dish.restaurant_name}
                </div>
              )}

              <div className="chat-dish-tags">
                {dish.jain_friendly && <span className="chat-mini-tag jain">Jain</span>}
                {dish.spice_level >= 3 && (
                  <span className="chat-mini-tag spicy">
                    <IconFlame size={10} /> Spicy
                  </span>
                )}
              </div>

              <div className="chat-dish-foot">
                <span className="chat-dish-price">₹{dish.price}</span>
                <button
                  type="button"
                  className="chat-dish-add-btn"
                  disabled={isAdding}
                  onClick={() => onSelectAdd(dish)}
                >
                  {isAdding ? "Adding..." : "+ Add to Cart"}
                </button>
              </div>
            </div>
          </motion.article>
        );
      })}
    </div>
  );
}
