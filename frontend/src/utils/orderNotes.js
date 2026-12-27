const DRAFT_KEY = "twiggy_draft_order_instructions";
const ORDERS_KEY = "twiggy_order_instructions_by_id";

export const QUICK_INSTRUCTION_CHIPS = [
  "Less spicy",
  "No cutlery",
  "Don't ring doorbell",
  "Leave at door",
];

export const MAX_INSTRUCTIONS_LEN = 180;

export function getDraftInstructions() {
  try {
    return localStorage.getItem(DRAFT_KEY) || "";
  } catch {
    return "";
  }
}

export function setDraftInstructions(text) {
  try {
    const clean = String(text || "").slice(0, MAX_INSTRUCTIONS_LEN);
    if (clean) localStorage.setItem(DRAFT_KEY, clean);
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore storage errors
  }
}

export function clearDraftInstructions() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore storage errors
  }
}

function readOrderNotesMap() {
  try {
    const raw = localStorage.getItem(ORDERS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveOrderInstructions(orderId, text) {
  const clean = String(text || "").trim().slice(0, MAX_INSTRUCTIONS_LEN);
  if (!orderId || !clean) return;
  try {
    const map = readOrderNotesMap();
    map[orderId] = clean;
    localStorage.setItem(ORDERS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getOrderInstructions(orderId) {
  if (!orderId) return "";
  const map = readOrderNotesMap();
  return typeof map[orderId] === "string" ? map[orderId] : "";
}

/**
 * Toggles a quick phrase cleanly inside a comma-separated instructions string.
 */
export function toggleInstructionPhrase(current, phrase) {
  const rawParts = String(current || "")
    .split(/[,\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const targetLower = phrase.toLowerCase();
  const existsIdx = rawParts.findIndex((p) => p.toLowerCase() === targetLower);

  let next;
  if (existsIdx >= 0) {
    rawParts.splice(existsIdx, 1);
    next = rawParts.join(", ");
  } else {
    next = rawParts.length ? `${rawParts.join(", ")}, ${phrase}` : phrase;
  }

  return next.slice(0, MAX_INSTRUCTIONS_LEN);
}

export function hasInstructionPhrase(current, phrase) {
  return String(current || "")
    .split(/[,\n]+/)
    .map((p) => p.trim().toLowerCase())
    .includes(phrase.toLowerCase());
}
