const DRAFT_SPLIT_KEY = "twiggy_draft_group_split";
const ORDER_SPLIT_KEY = "twiggy_order_group_splits";

export function setDraftGroupSplit(meta) {
  try {
    if (meta && typeof meta === "object") {
      localStorage.setItem(DRAFT_SPLIT_KEY, JSON.stringify(meta));
    } else {
      localStorage.removeItem(DRAFT_SPLIT_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getDraftGroupSplit() {
  try {
    const raw = localStorage.getItem(DRAFT_SPLIT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearDraftGroupSplit() {
  try {
    localStorage.removeItem(DRAFT_SPLIT_KEY);
  } catch {
    // ignore storage errors
  }
}

function readOrderSplitMap() {
  try {
    const raw = localStorage.getItem(ORDER_SPLIT_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveOrderGroupSplit(orderId, meta) {
  if (!orderId || !meta) return;
  try {
    const map = readOrderSplitMap();
    map[orderId] = meta;
    localStorage.setItem(ORDER_SPLIT_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getOrderGroupSplit(orderId) {
  if (!orderId) return null;
  const map = readOrderSplitMap();
  return map[orderId] || null;
}
