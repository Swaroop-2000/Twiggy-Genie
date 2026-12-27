/**
 * Smart Budget Optimizer (zero backend/DB changes):
 * Builds a diet- & allergen-safe meal combo strictly under the user's target
 * budget from dishes returned by the guarded `/api/restaurants` endpoint.
 */

export const MEAL_STYLES = [
  { id: "balanced", label: "Balanced", desc: "Top-rated mix of dishes" },
  { id: "spicy", label: "Spicy", desc: "Bold heat & high flavor" },
  { id: "light", label: "Light & Healthy", desc: "Lower spice & wholesome" },
  { id: "dessert", label: "With Dessert", desc: "Main dish + sweet finish" },
  { id: "max_items", label: "Max Dishes", desc: "Fit the most safe items" },
];

const DESSERT_RE = /gulab|jamun|halwa|kheer|ice cream|cake|brownie|payasam|laddu|lassi|shake|rasmalai|falooda|sweet|dessert/i;

export function flattenSafeDishes(searchResponse) {
  const dishes = [];
  const seen = new Set();
  for (const r of searchResponse?.restaurants || []) {
    for (const d of r.top_matching_dishes || []) {
      if (!d?.id || seen.has(d.id)) continue;
      seen.add(d.id);
      dishes.push({
        ...d,
        restaurant_id: r.id,
        restaurant_name: r.name,
        cuisine: r.cuisine,
        delivery_eta_minutes: r.estimated_eta_minutes || (d.prep_minutes ? d.prep_minutes + 12 : 25),
      });
    }
  }
  return dishes;
}

function scoreDish(dish, style) {
  const rating = Number(dish.rating || 4.0);
  const spice = Number(dish.spice_level || 1);
  const price = Number(dish.price || 100);
  const isSweet = DESSERT_RE.test(`${dish.name || ""} ${dish.cuisine || ""}`);

  if (style === "spicy") {
    return rating * 2 + spice * 3 - price * 0.002;
  }
  if (style === "light") {
    const healthyBonus = /healthy|salad|bowl|south indian/i.test(dish.cuisine || "") ? 3 : 0;
    return rating * 2 + (5 - spice) * 1.6 + healthyBonus - price * 0.002;
  }
  if (style === "dessert") {
    return rating * 2 + (isSweet ? 2 : 0.5) - price * 0.001;
  }
  if (style === "max_items") {
    return rating * 1.5 - price * 0.02;
  }
  return rating * 2.5 - price * 0.002;
}

/**
 * Deterministic shuffle variant using `seed` so users can cycle combos smoothly.
 */
function rotateList(list, seed) {
  if (!list.length) return [];
  const offset = Math.abs(seed) % list.length;
  return [...list.slice(offset), ...list.slice(0, offset)];
}

export function buildOptimalMealCombo(allDishes, { budget = 500, style = "balanced", seed = 0 } = {}) {
  const cap = Math.max(100, Number(budget) || 500);
  const affordable = (allDishes || []).filter((d) => Number(d.price) > 0 && Number(d.price) <= cap);
  if (affordable.length === 0) {
    return { items: [], subtotal: 0, remaining: cap, restaurantCount: 0 };
  }

  // Sort by preference score, then rotate top candidates when shuffling
  const ranked = [...affordable].sort((a, b) => scoreDish(b, style) - scoreDish(a, style));
  const topPool = rotateList(ranked.slice(0, Math.min(28, ranked.length)), seed * 2);

  const maxDishes = style === "max_items" ? 5 : 4;
  const chosen = [];
  const usedIds = new Set();
  let subtotal = 0;

  // Prefer keeping items from fewer restaurants when scores are close
  const pickNext = (candidates, preferRestId = null) => {
    const fitting = candidates.filter((d) => !usedIds.has(d.id) && subtotal + Number(d.price) <= cap);
    if (!fitting.length) return null;
    if (preferRestId) {
      const sameRest = fitting.find((d) => d.restaurant_id === preferRestId);
      if (sameRest) return sameRest;
    }
    return fitting[0];
  };

  if (style === "dessert") {
    const sweets = topPool.filter((d) => DESSERT_RE.test(`${d.name || ""} ${d.cuisine || ""}`));
    const mains = topPool.filter((d) => !DESSERT_RE.test(`${d.name || ""} ${d.cuisine || ""}`));
    const main = pickNext(mains);
    if (main) {
      chosen.push(main);
      usedIds.add(main.id);
      subtotal += Number(main.price);
    }
    const sweet = pickNext(sweets, main?.restaurant_id);
    if (sweet) {
      chosen.push(sweet);
      usedIds.add(sweet.id);
      subtotal += Number(sweet.price);
    }
  } else {
    const first = pickNext(topPool);
    if (first) {
      chosen.push(first);
      usedIds.add(first.id);
      subtotal += Number(first.price);
    }
  }

  const primaryRestId = chosen[0]?.restaurant_id || null;
  while (chosen.length < maxDishes) {
    // If style is max_items, scan cheapest fitting items first
    const pool =
      style === "max_items"
        ? [...affordable].sort((a, b) => Number(a.price) - Number(b.price))
        : topPool;
    const next = pickNext(pool, chosen.length < 2 ? primaryRestId : null);
    if (!next) break;
    chosen.push(next);
    usedIds.add(next.id);
    subtotal += Number(next.price);
  }

  const restIds = new Set(chosen.map((c) => c.restaurant_id).filter(Boolean));
  return {
    items: chosen,
    subtotal,
    remaining: Math.max(0, cap - subtotal),
    restaurantCount: restIds.size,
  };
}
