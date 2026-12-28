const IMAGE_POOL = {
  biryani: "/images/biryani.jpg",
  dal: "/images/dal_makhani.jpg",
  lassi: "/images/lassi.jpg",
  makhani: "/images/makhani.jpg",
  naan: "/images/naan.jpg",
  spices: "/images/spices.jpg",
  tandoori: "/images/tandoori.jpg",
};

const FALLBACK_ORDER = [
  IMAGE_POOL.biryani,
  IMAGE_POOL.makhani,
  IMAGE_POOL.tandoori,
  IMAGE_POOL.dal,
  IMAGE_POOL.naan,
  IMAGE_POOL.spices,
  IMAGE_POOL.lassi,
];

/**
 * Returns a local photo ONLY when the dish genuinely matches that photo.
 * Returns null for unmapped items (dosa, vada, desserts, chaat, etc.) so UI cards
 * can show a clean category emblem instead of a misleading stock photo.
 */
export function getMatchedDishPhoto(dishName = "", cuisine = "") {
  const hay = `${dishName} ${cuisine}`.toLowerCase();

  if (/(biryani|pulao|fried rice|jeera rice|veg rice)/.test(hay)) return IMAGE_POOL.biryani;
  if (/(lassi|mango shake|milkshake|smoothie)/.test(hay)) return IMAGE_POOL.lassi;
  if (/(naan|roti|paratha|kulcha|bhatura)/.test(hay)) return IMAGE_POOL.naan;
  if (/(dal makhani|dal tadka|dal fry|\bdal\b|sambar|rasam|chana masala|rajma|chole|lentil)/.test(hay)) {
    return IMAGE_POOL.dal;
  }
  if (/(tandoori|tikka|kebab|kabab|grilled)/.test(hay)) return IMAGE_POOL.tandoori;
  if (/(butter paneer|paneer butter|butter chicken|\bmakhani\b|kadai paneer|korma|shahi paneer|palak paneer)/.test(hay)) {
    return IMAGE_POOL.makhani;
  }

  return null;
}

export function getDishCategoryLabel(dishName = "", cuisine = "") {
  const hay = `${dishName} ${cuisine}`.toLowerCase();
  if (/(gulab|jamun|rasmalai|custard|halwa|kheer|kulfi|payasam|laddu|brownie|cake|ice cream|dessert|sweet)/.test(hay)) {
    return { label: "Dessert", icon: "🍮", accent: "#f59e0b" };
  }
  if (/(dosa|idli|vada|uttapam|appam|upma|pongal)/.test(hay)) {
    return { label: "South Indian", icon: "🥞", accent: "#f97316" };
  }
  if (/(pani puri|chaat|bhel|samosa|kachori|pav bhaji|vada pav|tikki|street food)/.test(hay)) {
    return { label: "Chaat & Bites", icon: "🥙", accent: "#fb923c" };
  }
  if (/(chai|coffee|tea|juice|soda|cooler|drink|beverage|mojito|lemonade)/.test(hay)) {
    return { label: "Beverage", icon: "🥤", accent: "#38bdf8" };
  }
  if (/(noodle|manchurian|momos|fried|chilli|chinese|asian|pasta|pizza|burger|roll|wrap|sandwich)/.test(hay)) {
    return { label: "Quick Bite", icon: "🍜", accent: "#f43f5e" };
  }
  if (/(salad|bowl|soup|healthy)/.test(hay)) {
    return { label: "Fresh Bowl", icon: "🥗", accent: "#22c55e" };
  }
  return { label: cuisine || "Chef Special", icon: "🍽️", accent: "#f5c16c" };
}

/**
 * Picks an appetizing local food photo from /public/images based on dish name/cuisine.
 * Falls back deterministically by dish ID/name hash for Explore/Hero grids.
 */
export function getDishPhoto(dishName = "", cuisine = "", dishId = "") {
  const matched = getMatchedDishPhoto(dishName, cuisine);
  if (matched) return matched;

  const seed = `${dishId}${dishName}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_ORDER[hash % FALLBACK_ORDER.length];
}
