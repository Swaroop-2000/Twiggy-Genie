const API_BASE = (import.meta.env.VITE_API_BASE || "").replace(/\/$/, "");

function authHeaders(token, extra = {}) {
  const headers = { ...extra };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function handleJson(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof data.message === "string"
        ? data.message
        : typeof data.detail === "string"
          ? data.detail
          : `Request failed (${res.status})`;
    const err = new Error(msg);
    err.code = data.error_code || "API_ERROR";
    err.status = res.status;
    err.details = data.details || null;
    throw err;
  }
  return data;
}

const WAKE_RETRY_STATUSES = new Set([502, 503, 504]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function wakeBackend() {
  if (!API_BASE) return;
  fetch(`${API_BASE}/health`, { method: "GET", cache: "no-store" }).catch(() => {});
}

async function fetchWithWakeRetry(url, options = {}, { onWake, retries = 3, baseDelayMs = 2500 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, options);
      if (WAKE_RETRY_STATUSES.has(res.status) && attempt < retries) {
        onWake?.(attempt + 1);
        await sleep(baseDelayMs * (attempt + 1));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        onWake?.(attempt + 1);
        await sleep(baseDelayMs * (attempt + 1));
        continue;
      }
    }
  }
  const err = new Error("Server is still waking up. Please try again in a few seconds.");
  err.cause = lastErr;
  throw err;
}

export async function checkEmailExists(email) {
  const qs = new URLSearchParams({ email: String(email || "").trim() });
  const res = await fetch(`${API_BASE}/api/auth/check-email?${qs.toString()}`);
  return handleJson(res);
}

export async function signupUser(payload, opts) {
  const res = await fetchWithWakeRetry(
    `${API_BASE}/api/auth/signup`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    opts
  );
  return handleJson(res);
}

export async function loginUser(payload, opts) {
  const res = await fetchWithWakeRetry(
    `${API_BASE}/api/auth/login`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    opts
  );
  return handleJson(res);
}

export async function googleAuthLogin(payload, opts) {
  const res = await fetchWithWakeRetry(
    `${API_BASE}/api/auth/google`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    opts
  );
  return handleJson(res);
}

export async function forgotPassword(email, opts) {
  const res = await fetchWithWakeRetry(
    `${API_BASE}/api/auth/forgot-password`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    },
    opts
  );
  return handleJson(res);
}

export async function resetPassword(payload, opts) {
  const res = await fetchWithWakeRetry(
    `${API_BASE}/api/auth/reset-password`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    opts
  );
  return handleJson(res);
}

export async function getProfile(token) {
  const res = await fetch(`${API_BASE}/api/profile`, { headers: authHeaders(token) });
  return handleJson(res);
}

export async function updateProfile(token, payload) {
  const res = await fetch(`${API_BASE}/api/profile`, {
    method: "PATCH",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function searchRestaurants(token, params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  });
  const res = await fetch(`${API_BASE}/api/restaurants?${qs.toString()}`, {
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function fetchRestaurantMenu(token, restaurantId, params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  });
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await fetch(`${API_BASE}/api/restaurants/${restaurantId}/menu${suffix}`, {
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function buildSmartMeal(token, { budget, style = "balanced", variant = 0 }) {
  const res = await fetch(`${API_BASE}/api/meal-builder`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ budget: Math.round(Number(budget) || 500), style, variant }),
  });
  return handleJson(res);
}

export async function fetchCart(token) {
  const res = await fetch(`${API_BASE}/api/cart`, { headers: authHeaders(token) });
  return handleJson(res);
}

export async function updateCartItem(token, dishId, quantity, options = {}) {
  const res = await fetch(`${API_BASE}/api/cart/items`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      dish_id: dishId,
      quantity,
      set_exact_quantity: options.setExact ?? false,
      replace_cart: options.replaceCart ?? false,
    }),
  });
  return handleJson(res);
}

export async function clearCart(token) {
  const res = await fetch(`${API_BASE}/api/cart`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function previewOrder(token) {
  const res = await fetch(`${API_BASE}/api/orders/preview`, {
    method: "POST",
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function placeOrder(
  token,
  confirmationId,
  confirmHighValue = false,
  instructions = null,
  restaurantInstructions = null
) {
  const payload = {
    confirmation_id: confirmationId,
    confirm_high_value: confirmHighValue,
  };
  if (typeof instructions === "string" && instructions.trim()) {
    payload.instructions = instructions.trim();
  }
  if (restaurantInstructions && typeof restaurantInstructions === "object") {
    const cleaned = {};
    Object.entries(restaurantInstructions).forEach(([k, v]) => {
      if (typeof v === "string" && v.trim()) cleaned[k] = v.trim();
    });
    if (Object.keys(cleaned).length > 0) {
      payload.restaurant_instructions = cleaned;
    }
  }
  const res = await fetch(`${API_BASE}/api/orders`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function listOrders(token) {
  const res = await fetch(`${API_BASE}/api/orders`, { headers: authHeaders(token) });
  return handleJson(res);
}

/* ===================== Persistent Chat History & Feedback ===================== */

export async function fetchChatSessions(token, limit = 30) {
  const res = await fetch(`${API_BASE}/api/chat/sessions?limit=${limit}`, {
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function upsertChatSession(token, session) {
  const res = await fetch(`${API_BASE}/api/chat/sessions/${encodeURIComponent(session.id)}`, {
    method: "PUT",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      title: session.title || "New chat",
      titleEdited: Boolean(session.titleEdited),
      createdAt: session.createdAt || null,
      updatedAt: session.updatedAt || null,
      messages: (session.messages || []).map((m) => ({
        role: m.role,
        content: m.content || "",
        toolCalls: Array.isArray(m.toolCalls) ? m.toolCalls : [],
        dishes: Array.isArray(m.dishes) ? m.dishes : [],
        isError: Boolean(m.isError),
        createdAt: m.createdAt || null,
      })),
    }),
  });
  return handleJson(res);
}

export async function renameChatSession(token, sessionId, title) {
  const res = await fetch(`${API_BASE}/api/chat/sessions/${encodeURIComponent(sessionId)}`, {
    method: "PATCH",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ title }),
  });
  return handleJson(res);
}

export async function setChatSessionPinned(token, sessionId, isPinned) {
  const res = await fetch(`${API_BASE}/api/chat/sessions/${encodeURIComponent(sessionId)}/pin`, {
    method: "PATCH",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ isPinned: Boolean(isPinned) }),
  });
  return handleJson(res);
}

export async function deleteChatSession(token, sessionId) {
  const res = await fetch(`${API_BASE}/api/chat/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function fetchChatFeedback(token) {
  const res = await fetch(`${API_BASE}/api/chat/feedback`, {
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function saveChatFeedback(token, { messageKey, sessionId, rating, snippet }) {
  const res = await fetch(`${API_BASE}/api/chat/feedback`, {
    method: "PUT",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      message_key: messageKey,
      session_id: sessionId || null,
      rating: rating || null,
      snippet: snippet || "",
    }),
  });
  return handleJson(res);
}

/* ===================== Shared-Link Group Orders ===================== */

export async function createGroupOrder(token, payload = {}) {
  const res = await fetch(`${API_BASE}/api/group-orders`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function listMyGroupOrders(token) {
  const res = await fetch(`${API_BASE}/api/group-orders`, {
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function fetchGroupOrder(code) {
  const res = await fetch(`${API_BASE}/api/group-orders/${encodeURIComponent(code)}`);
  return handleJson(res);
}

export async function addGroupOrderItem(
  code,
  { member_name, dish_id, quantity = 1, delta = false, note = undefined }
) {
  const payload = { member_name, dish_id, quantity, delta };
  if (note !== undefined) payload.note = note;
  const res = await fetch(`${API_BASE}/api/group-orders/${encodeURIComponent(code)}/items`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function importGroupOrderToCart(token, code) {
  const res = await fetch(`${API_BASE}/api/group-orders/${encodeURIComponent(code)}/import`, {
    method: "POST",
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function setGroupMemberPaid(token, code, memberName, isPaid) {
  const res = await fetch(`${API_BASE}/api/group-orders/${encodeURIComponent(code)}/paid`, {
    method: "PATCH",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ member_name: memberName, is_paid: Boolean(isPaid) }),
  });
  return handleJson(res);
}

export async function deleteGroupOrder(token, code) {
  const res = await fetch(`${API_BASE}/api/group-orders/${encodeURIComponent(code)}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function deleteAllGroupOrders(token) {
  const res = await fetch(`${API_BASE}/api/group-orders`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function deleteGroupOrderItem(code, itemId, { token = "", memberName = "" } = {}) {
  const qs = memberName ? `?member_name=${encodeURIComponent(memberName)}` : "";
  const res = await fetch(
    `${API_BASE}/api/group-orders/${encodeURIComponent(code)}/items/${encodeURIComponent(itemId)}${qs}`,
    {
      method: "DELETE",
      headers: authHeaders(token),
    }
  );
  return handleJson(res);
}

export async function cancelOrder(token, orderId) {
  const res = await fetch(`${API_BASE}/api/orders/${orderId}/cancel`, {
    method: "POST",
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function deletePastOrder(token, orderId) {
  const res = await fetch(`${API_BASE}/api/orders/${orderId}`, {
    method: "DELETE",
    headers: authHeaders(token),
  });
  return handleJson(res);
}

export async function transcribeAudio(token, audioBlob, filename = "voice-order.webm") {
  const form = new FormData();
  form.append("file", audioBlob, filename);
  const res = await fetch(`${API_BASE}/api/voice/transcribe`, {
    method: "POST",
    headers: authHeaders(token),
    body: form,
  });
  return handleJson(res);
}

export function subscribeOrderStream(token, orderId, onStatus, onError) {
  const url = `${API_BASE}/api/orders/${orderId}/stream?token=${encodeURIComponent(token)}`;
  const es = new EventSource(url);
  es.addEventListener("status", (evt) => {
    try {
      onStatus(JSON.parse(evt.data));
    } catch {
      // ignore malformed chunk
    }
  });
  es.onerror = () => {
    if (onError) onError();
  };
  return es;
}

export async function extractDocumentText(token, file) {
  const form = new FormData();
  form.append("file", file, file.name || "document");
  const res = await fetch(`${API_BASE}/api/chat/extract-document`, {
    method: "POST",
    headers: authHeaders(token),
    body: form,
  });
  return handleJson(res);
}

export async function streamGenieChat(
  token,
  messages,
  handlers = {},
  signal = undefined,
  images = []
) {
  const bodyPayload = { messages };
  if (Array.isArray(images) && images.length > 0) {
    bodyPayload.images = images;
  }
  const res = await fetch(`${API_BASE}/api/chat`, {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify(bodyPayload),
    signal,
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.detail || errData.message || `Chat failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() || "";

    for (const block of blocks) {
      const lines = block.split("\n");
      let eventName = "message";
      let dataLine = "";
      for (const line of lines) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      let parsed;
      try {
        parsed = JSON.parse(dataLine);
      } catch {
        continue;
      }

      if (eventName === "tool_call" && handlers.onToolCall) handlers.onToolCall(parsed);
      else if (eventName === "tool_result" && handlers.onToolResult) handlers.onToolResult(parsed);
      else if (eventName === "delta" && handlers.onDelta) handlers.onDelta(parsed);
      else if (eventName === "cart" && handlers.onCart) handlers.onCart(parsed);
      else if (eventName === "done" && handlers.onDone) handlers.onDone(parsed);
      else if (eventName === "error" && handlers.onError) handlers.onError(parsed);
    }
  }
}
