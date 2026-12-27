/**
 * Preference Memory helper (G2): analyzes past orders client-side to surface
 * the user's favorite restaurant, most-ordered dish, and one-tap "Usual Order".
 */
export function computePreferenceMemory(orders = []) {
  const valid = (orders || []).filter((o) => Array.isArray(o?.items) && o.items.length > 0);
  if (valid.length === 0) return null;

  const restCounts = {};
  const dishCounts = {};
  let totalSpent = 0;

  for (const o of valid) {
    totalSpent += Number(o.total_amount || 0);
    const rName = o.restaurant_name;
    if (rName) restCounts[rName] = (restCounts[rName] || 0) + 1;
    for (const it of o.items || []) {
      const dName = it.dish_name;
      if (dName) dishCounts[dName] = (dishCounts[dName] || 0) + Number(it.quantity || 1);
    }
  }

  const favoriteRestaurant = Object.entries(restCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const favoriteDish = Object.entries(dishCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const avgSpend = Math.round(totalSpent / valid.length);

  // Pick the most recent order from the favorite restaurant (or most recent overall)
  const usualOrder =
    valid.find((o) => o.restaurant_name === favoriteRestaurant) || valid[0];

  return {
    orderCount: valid.length,
    favoriteRestaurant,
    favoriteDish,
    avgSpend,
    usualOrder,
  };
}
