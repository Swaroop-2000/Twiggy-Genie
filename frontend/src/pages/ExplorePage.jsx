import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { fetchRestaurantMenu, searchRestaurants, updateCartItem } from "../api";
import GlassSelect from "../components/GlassSelect";
import {
  IconAlert,
  IconArrowLeft,
  IconClock,
  IconCompass,
  IconFlame,
  IconSearch,
  IconShield,
  IconStar,
} from "../components/Icons";
import { RestaurantGridSkeleton, SkeletonLine } from "../components/Skeleton";

const CUISINES = [
  "All",
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Healthy",
  "Street Food",
  "Seafood",
  "Desserts",
];

const PRICE_OPTIONS = [
  { value: "", label: "Any price" },
  { value: "200", label: "Under ₹200" },
  { value: "300", label: "Under ₹300" },
  { value: "500", label: "Under ₹500" },
];

export default function ExplorePage({ token, user, cart, onCartUpdate, onNotify }) {
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("All");
  const [maxPrice, setMaxPrice] = useState("");
  const [selectedRest, setSelectedRest] = useState(null);
  const [menuData, setMenuData] = useState(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [addingId, setAddingId] = useState("");

  const allergensKey = (user.allergens || []).slice().sort().join(",");

  const loadRestaurants = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await searchRestaurants(token, {
        city: user.city,
        q: query.trim() || undefined,
        cuisine: cuisine === "All" ? undefined : cuisine,
        max_price: maxPrice ? Number(maxPrice) : undefined,
        open_only: true,
        limit: 24,
      });
      setRestaurants(data.restaurants || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token, user.city, user.diet, allergensKey, query, cuisine, maxPrice]);

  useEffect(() => {
    const timer = setTimeout(loadRestaurants, 220);
    return () => clearTimeout(timer);
  }, [loadRestaurants]);

  // Also refresh an open restaurant menu immediately if diet or allergens change
  useEffect(() => {
    if (!selectedRest?.id) return;
    let cancelled = false;
    setMenuLoading(true);
    fetchRestaurantMenu(token, selectedRest.id, { safe_only: true })
      .then((data) => {
        if (!cancelled) setMenuData(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setMenuLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, selectedRest?.id, user.diet, allergensKey]);

  const openMenu = async (rest) => {
    setSelectedRest(rest);
    setMenuLoading(true);
    setMenuData(null);
    try {
      const data = await fetchRestaurantMenu(token, rest.id, { safe_only: true });
      setMenuData(data);
    } catch (err) {
      onNotify?.({ type: "error", title: "Menu unavailable", message: err.message });
      setSelectedRest(null);
    } finally {
      setMenuLoading(false);
    }
  };

  const getDishQty = (dishId) => {
    const items = cart?.items;
    if (!Array.isArray(items)) return 0;
    const hit = items.find((it) => it.dish_id === dishId);
    return hit ? Number(hit.quantity) || 0 : 0;
  };

  const applyOptimisticCart = (dish, nextQty) => {
    const base = cart || { items: [], subtotal: 0, item_count: 0 };
    const items = Array.isArray(base.items) ? base.items : [];
    const exists = items.some((it) => it.dish_id === dish.id);
    let nextItems;
    if (nextQty <= 0) {
      nextItems = items.filter((it) => it.dish_id !== dish.id);
    } else if (exists) {
      nextItems = items.map((it) =>
        it.dish_id === dish.id
          ? {
              ...it,
              quantity: nextQty,
              line_total: (Number(it.unit_price ?? dish.price) || 0) * nextQty,
            }
          : it
      );
    } else {
      nextItems = [
        ...items,
        {
          dish_id: dish.id,
          dish_name: dish.name,
          restaurant_id: selectedRest?.id || dish.restaurant_id,
          restaurant_name: selectedRest?.name || dish.restaurant_name,
          unit_price: Number(dish.price) || 0,
          quantity: nextQty,
          line_total: (Number(dish.price) || 0) * nextQty,
        },
      ];
    }
    const subtotal = nextItems.reduce((s, it) => s + (Number(it.line_total) || 0), 0);
    const item_count = nextItems.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
    onCartUpdate({ ...base, items: nextItems, subtotal, item_count });
  };

  const handleSetDishQty = async (dish, nextQty) => {
    const safeQty = Math.max(0, nextQty);
    const prevCart = cart;
    const isFirstAdd = getDishQty(dish.id) === 0 && safeQty === 1;
    setAddingId(dish.id);
    applyOptimisticCart(dish, safeQty);
    try {
      const updatedCart = await updateCartItem(token, dish.id, safeQty, {
        setExact: true,
      });
      onCartUpdate(updatedCart);
      if (isFirstAdd) {
        onNotify?.({
          type: "success",
          title: "Added to cart",
          message: `${dish.name} (₹${dish.price})`,
        });
      }
    } catch (err) {
      if (prevCart) onCartUpdate(prevCart);
      if (err.code === "MIXED_RESTAURANT_CART") {
        onNotify?.({
          type: "error",
          title: "Single-restaurant cart",
          message: err.message,
        });
      } else {
        onNotify?.({ type: "error", title: "Blocked by guardrail", message: err.message });
      }
    } finally {
      setAddingId("");
    }
  };

  if (selectedRest) {
    return (
      <div className="page-scroll">
        <button
          type="button"
          className="btn-inline back-link"
          onClick={() => {
            setSelectedRest(null);
            setMenuData(null);
          }}
        >
          <IconArrowLeft size={16} /> Back to {user.city} restaurants
        </button>

        <div className="menu-hero">
          <div>
            <h1>{selectedRest.name}</h1>
            <p className="page-sub">
              {selectedRest.cuisine} · {selectedRest.open_hours} · {selectedRest.distance_km} km away
            </p>
            <p className="menu-desc">{selectedRest.description}</p>
          </div>
          <div className="menu-hero-badges">
            <span className="pill rating">
              <IconStar size={12} /> {selectedRest.rating.toFixed(1)}
            </span>
            <span className="pill neutral">
              <IconClock size={12} /> ~{selectedRest.estimated_eta_minutes} min
            </span>
          </div>
        </div>

        {menuData?.hidden_unsafe_dish_count > 0 && (
          <div className="safety-strip">
            <IconShield size={15} />
            <span>
              <strong>{menuData.hidden_unsafe_dish_count} dish(es)</strong> hidden automatically to
              protect your <strong>{user.diet}</strong> diet
              {user.allergens?.length ? ` and ${user.allergens.join(", ")} allergy rules` : ""}.
            </span>
          </div>
        )}

        {menuLoading ? (
          <div className="stack-md">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="dish-row skeleton-card">
                <div style={{ flex: 1 }}>
                  <SkeletonLine width="45%" height={16} />
                  <SkeletonLine width="28%" height={12} style={{ marginTop: 8 }} />
                </div>
                <SkeletonLine width={78} height={34} />
              </div>
            ))}
          </div>
        ) : menuData?.dishes?.length ? (
          <div className="dish-list">
            {menuData.dishes.map((dish, idx) => (
              <motion.div
                key={dish.id}
                className="dish-row"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: Math.min(idx * 0.03, 0.28), ease: [0.22, 1, 0.36, 1] }}
              >
                <span className="editorial-index">{String(idx + 1).padStart(2, "0")}</span>
                <div className="dish-info">
                  <div className="dish-title-row">
                    <span className={`diet-dot ${dish.veg_type}`} />
                    <strong>{dish.name}</strong>
                    {dish.jain_friendly && <span className="pill emerald">Jain</span>}
                  </div>
                  <div className="dish-meta">
                    <span className="dish-price">₹{dish.price}</span>
                    <span className="meta-chip">
                      <IconStar size={11} /> {dish.rating.toFixed(1)}
                    </span>
                    <span className="meta-chip">
                      <IconClock size={12} /> {dish.delivery_eta_minutes} min
                    </span>
                    {dish.spice_level >= 3 && (
                      <span className="meta-chip spice">
                        <IconFlame size={12} /> Spice {dish.spice_level}/5
                      </span>
                    )}
                  </div>
                </div>
                <div className="dish-action-slot">
                  <AnimatePresence mode="wait" initial={false}>
                    {getDishQty(dish.id) > 0 ? (
                      <motion.div
                        key={`qty-${dish.id}`}
                        className="qty-stepper explore-qty-stepper"
                        initial={{ opacity: 0, scale: 0.86 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.86 }}
                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      >
                        <button
                          type="button"
                          onClick={() => handleSetDishQty(dish, getDishQty(dish.id) - 1)}
                          aria-label={`Decrease quantity of ${dish.name}`}
                        >
                          −
                        </button>
                        <motion.span
                          key={getDishQty(dish.id)}
                          initial={{ scale: 0.72, opacity: 0.4 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ duration: 0.14 }}
                        >
                          {getDishQty(dish.id)}
                        </motion.span>
                        <button
                          type="button"
                          onClick={() => handleSetDishQty(dish, getDishQty(dish.id) + 1)}
                          aria-label={`Increase quantity of ${dish.name}`}
                        >
                          +
                        </button>
                      </motion.div>
                    ) : (
                      <motion.button
                        key={`add-${dish.id}`}
                        type="button"
                        className="btn secondary add-btn"
                        disabled={addingId === dish.id}
                        onClick={() => handleSetDishQty(dish, 1)}
                        initial={{ opacity: 0, scale: 0.88 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.88 }}
                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      >
                        + Add
                      </motion.button>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-icon">
              <IconShield size={24} />
            </div>
            <h3>No safe dishes match</h3>
            <p>All items at this restaurant conflict with your current diet or allergen settings.</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="page-scroll">
      <div className="explore-head">
        <div>
          <div className="editorial-eyebrow">
            The Whole Table · {user.city}
          </div>
          <h1>Explore Safe Menus</h1>
          <p className="page-sub">
            Automatically filtered for <strong>{user.diet}</strong>
            {user.allergens?.length ? ` · excluding ${user.allergens.join(", ")}` : ""}
          </p>
        </div>
        <span className="pill emerald editorial-guard-pill">
          <IconShield size={12} /> {restaurants.length} Safe Kitchens
        </span>
      </div>

      <div className="filter-bar">
        <div className="search-input">
          <IconSearch size={16} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search restaurants or dishes..."
          />
        </div>
        <GlassSelect
          value={maxPrice}
          onChange={setMaxPrice}
          options={PRICE_OPTIONS}
          ariaLabel="Maximum dish price"
          className="price-glass-select"
        />
      </div>

      <div className="cuisine-strip">
        {CUISINES.map((c) => (
          <button
            key={c}
            type="button"
            className={`chip ${cuisine === c ? "active-dark" : ""}`}
            onClick={() => setCuisine(c)}
          >
            {c}
          </button>
        ))}
      </div>

      {error && (
        <div className="inline-alert error">
          <IconAlert size={15} />
          <span>{error}</span>
          <button type="button" className="btn-text" onClick={loadRestaurants}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <RestaurantGridSkeleton count={6} />
      ) : restaurants.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">
            <IconCompass size={26} />
          </div>
          <h3>No matching open restaurants</h3>
          <p>Try widening your price cap, switching cuisine, or asking Genie for alternatives.</p>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              setQuery("");
              setCuisine("All");
              setMaxPrice("");
            }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="explore-grid">
          {restaurants.map((r, idx) => (
            <motion.button
              key={r.id}
              type="button"
              className="rest-card"
              onClick={() => openMenu(r)}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, delay: Math.min(idx * 0.035, 0.32), ease: [0.22, 1, 0.36, 1] }}
              whileHover={{ y: -3 }}
              whileTap={{ scale: 0.99 }}
            >
              <div className="rest-card-top">
                <span className="rest-index">{String(idx + 1).padStart(2, "0")}</span>
                <span className="pill rating">
                  <IconStar size={11} /> {r.rating.toFixed(1)}
                </span>
              </div>
              <h3>{r.name}</h3>
              <div className="rest-cuisine">
                {r.cuisine} · {r.distance_km} km
              </div>
              <p className="rest-desc">{r.description}</p>
              <div className="rest-card-foot">
                <span className="meta-chip">
                  <IconClock size={12} /> ~{r.estimated_eta_minutes} min
                </span>
                <span className="pill emerald">
                  {r.matching_safe_dish_count} safe · from ₹{r.starting_price}
                </span>
              </div>
            </motion.button>
          ))}
        </div>
      )}
    </div>
  );
}
