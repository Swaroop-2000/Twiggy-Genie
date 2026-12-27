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
 * Picks an appetizing local food photo from /public/images based on dish name/cuisine.
 * Falls back deterministically by dish ID/name hash so cards stay visually varied and stable.
 */
export function getDishPhoto(dishName = "", cuisine = "", dishId = "") {
  const hay = `${dishName} ${cuisine}`.toLowerCase();

  if (/(biryani|pulao|rice|khichdi|fried rice)/.test(hay)) return IMAGE_POOL.biryani;
  if (/(lassi|shake|drink|juice|chai|coffee|tea|soda|cooler|kulfi|dessert|halwa|gulab|sweet|payasam|ice cream|brownie|cake)/.test(hay)) {
    return IMAGE_POOL.lassi;
  }
  if (/(naan|roti|paratha|kulcha|dosa|idli|uttapam|appam|upma|bread|puri|bhatura|roll|wrap|sandwich|pizza)/.test(hay)) {
    return IMAGE_POOL.naan;
  }
  if (/(dal|sambar|rasam|chana|rajma|chole|lentil|soup|stew|healthy|salad|bowl)/.test(hay)) {
    return IMAGE_POOL.dal;
  }
  if (/(tandoori|tikka|kebab|kabab|grill|roast|fry|65|chilli|manchurian|noodle|momos|wing|chettinad|seafood|fish|prawn)/.test(hay)) {
    return IMAGE_POOL.tandoori;
  }
  if (/(butter|makhani|paneer|kadai|korma|masala|curry|gravy|palak|shahi|malai)/.test(hay)) {
    return IMAGE_POOL.makhani;
  }

  const seed = `${dishId}${dishName}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_ORDER[hash % FALLBACK_ORDER.length];
}
