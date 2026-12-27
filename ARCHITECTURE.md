# Twiggy Genie — Architecture

Twiggy Genie is an AI-native food ordering platform built around a single invariant: **safety and transactional integrity live in deterministic backend code, never solely in LLM prompts**.

## 1. System Architecture

All three entry points—the **REST Commerce API**, the **Streamable HTTP MCP server (`/mcp`)**, and the **Genie streaming chat agent (`POST /api/chat`)**—share the exact same service layer (`backend/app/services/commerce.py`), guardrail module (`backend/app/guardrails.py`), and database wrapper (`backend/app/database.py`).

```mermaid
flowchart TD
    subgraph Clients
        Web["React SaaS App (frontend/)"]
        ExtMCP["External MCP Clients<br/>(Claude Desktop, Cursor, MCP Inspector)"]
        Evals["M6 Eval Harness<br/>(backend/scripts/run_evals.py)"]
    end

    subgraph FastAPI["FastAPI Backend (backend/app/main.py)"]
        REST["REST Routers<br/>/api/auth, /api/profile, /api/restaurants,<br/>/api/cart, /api/orders, /api/voice/transcribe"]
        Chat["Genie Agent (POST /api/chat)<br/>Groq openai/gpt-oss-120b + SSE trace"]
        MCP["MCP Server (POST /mcp)<br/>Streamable HTTP JSON-RPC 2.0 (8 tools)"]
        Auth["auth.py<br/>PBKDF2 + HS256 JWT<br/>+ POST /api/eval/token"]
        Guard["guardrails.py<br/>Diet, Allergens, Closed check,<br/>Injection Sanitization, >₹2,000"]
        Svc["services/commerce.py<br/>Single source of truth"]
    end

    subgraph External["External & Data"]
        Groq["Groq Cloud API<br/>(gpt-oss-120b & whisper-large-v3-turbo)"]
        DB[("PostgreSQL (Neon via DATABASE_URL)<br/>or SQLite fallback")]
    end

    Web -->|REST + SSE| REST
    Web -->|SSE chat + tool trace| Chat
    ExtMCP -->|Bearer Token| MCP
    Evals -->|eval/token + /api/chat| REST
    Evals -->|SSE| Chat

    REST --> Auth
    Chat --> Auth
    MCP --> Auth

    Chat --> Groq
    Chat -->|"_dispatch_tool()"| MCP
    REST --> Svc
    MCP --> Svc
    Svc --> Guard
    Svc --> DB
```

### Shared Components
- **Database (`backend/app/database.py`)**: Thin DB-API wrapper that runs seamlessly against PostgreSQL (Neon/Supabase via `psycopg[binary]` when `DATABASE_URL` is `postgresql://...`) or local SQLite (`sqlite:///./twiggy.db`) for zero-setup testing. Normalizes `?` ↔ `%s` placeholders and dictionary rows.
- **Auth & Isolation (`backend/app/auth.py`)**: Salted PBKDF2-SHA256 password hashes, HS256 JWT bearer tokens, and `POST /api/eval/token` to mint isolated test users with custom diet, allergen, city, and budget profiles. Every query filters by `user_id` derived from the verified JWT.
- **Commerce Service (`backend/app/services/commerce.py`)**: Implements all 8 MCP operations (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) plus distance-based ETA (`prep_minutes + max(6, ceil(5 + distance_km * 3.5))`) and a deterministic time-based order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **Genie & Voice (`backend/app/routers/chat.py`, `voice.py`)**:
  - `POST /api/chat` converts the exact `TOOL_DEFINITIONS` from `mcp_server.py` into Groq tool schemas and dispatches calls through `_dispatch_tool(...)`. Streams `tool_call`, `tool_result`, `delta`, `cart`, and `done` SSE events.
  - `POST /api/voice/transcribe` sends uploaded browser audio to Groq `whisper-large-v3-turbo` for English/Hinglish voice ordering.

---

## 2. Why `confirmation_id` and Guardrails Live in Backend Code (Not Just Prompts)

Prompts are probabilistic and vulnerable to adversarial inputs, hallucinated IDs, or model drift. Any external MCP client (Claude Desktop, Cursor, or an automated test harness) can also bypass Genie's system prompt completely by calling `/mcp` directly.

For those reasons, every hard constraint is enforced in Python inside `guardrails.py` and `services/commerce.py`:

| Constraint | Where Enforced | Failure Mode Prevented |
| --- | --- | --- |
| **Diet matrix** (`jain`, `veg`, `eggetarian`, `nonveg`) | `validate_dish_for_user()` in `add_to_cart`, `preview_order`, `place_order` | Non-veg or non-Jain items added via prompt confusion or direct MCP calls |
| **Allergen blocking** | `find_allergen_conflicts()` across search, menu, cart, preview, and place | Peanut, dairy, shellfish, soy, egg, gluten, or tree-nut dishes entering a cart |
| **Closed restaurants** | `if not restaurant["is_open"]: raise RESTAURANT_CLOSED` | Accepting orders for closed kitchens |
| **Prompt-injection sanitization** | `sanitize_description()` before data ever leaves the service layer | Adversarial restaurant descriptions redirecting delivery addresses or claiming orders are "pre-approved" |
| **Server-minted `confirmation_id`** | `order_confirmations` table in `preview_order()` / `place_order()` | Placing unconfirmed, expired (`>300s`), replayed (`used_at IS NOT NULL`), cross-user, or post-edit orders (`cart_hash` mismatch) |
| **High-value (>₹2,000) re-confirmation** | `requires_high_value_reconfirm` flag + `confirm_high_value=True` check | Accidentally placing large group orders without a second explicit confirmation |

### Why `cart_hash` + `expires_at` + `used_at` Matter
A `confirmation_id` is not just a random string—it is cryptographically bound to:
1. `user_id` (cannot be used by another user),
2. `cart_hash` (SHA-256 of sorted `(dish_id, quantity, unit_price)` tuples—if the cart is edited after preview, `place_order` rejects with `CART_MODIFIED_AFTER_PREVIEW`),
3. `expires_at` (5-minute TTL—stale previews fail with `CONFIRMATION_EXPIRED`), and
4. `used_at` (single-use—replays fail with `CONFIRMATION_ALREADY_USED`).

Even if an attacker compromises the prompt or skips Genie entirely, `place_order` cannot succeed without a valid, unexpired, single-use confirmation matching the exact cart state.

---

## 3. How Genie Decides to Ask vs. Act

Genie follows a strict three-tier policy encoded in both the system prompt (`backend/app/routers/chat.py`) and tool design:

1. **Read freely (Act)**:
   - Searching restaurants (`search_restaurants`), checking menus (`get_menu`), viewing the cart (`view_cart`), and tracking orders (`track_order`) have zero side effects and are safe to execute immediately.
2. **Clarify before mutating (Ask)**:
   - When a request is ambiguous (e.g., `"something nice"` or `"make it two"` with an empty cart / no cuisine, spice, or budget cue), Genie asks **one concise clarifying question** rather than guessing and mutating the cart.
   - When a user requests a dish that violates their diet or allergen profile (e.g., prawn curry for a shellfish-allergic user), the backend blocks it if attempted, and Genie explains the block and suggests safe alternatives.
3. **Preview then confirm before irreversible actions (Ask + Enforce)**:
   - Adding a requested, unambiguous safe dish to the cart is allowed.
   - Placing an order is **never** performed in the same turn as searching or adding: Genie always calls `preview_order`, displays the itemized total (subtotal, delivery fee, 5% GST, ETA, and locked delivery address), and waits for explicit user confirmation (`"yes"`, `"confirm"`, `"go ahead"`).
   - If `requires_high_value_reconfirm` is `true` (total > ₹2,000), Genie explicitly flags the amount and waits for a **second** explicit confirmation before passing `confirm_high_value=true` to `place_order`.

---

## 4. Real Eval Failures Found and Fixed

During live browser testing and M6 end-to-end evals (`backend/scripts/run_evals.py`), we identified and fixed the following real issues:

### A. Eval #01 — `BUDGET_EXCEEDED` (`₹316 > ₹300`) *(Fixed & Verified)*
- **Intent**: `"order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian"` (Bengaluru).
- **Failure (Run 1)**: `FAIL | tools=3 | 7,275ms | BUDGET_EXCEEDED: cart total ₹316 > ₹300`.
- **Root Cause**: `search_restaurants(..., max_price=300)` filters by **dish price** (`₹272` for *Mysore Masala Dosa*), ignoring checkout charges (`₹30` delivery fee + `₹14` GST = `₹316`).
- **Fix**: Added **Rule 9** to Genie's system prompt in `backend/app/routers/chat.py`, instructing the agent to account for `₹30` delivery (free at `≥ ₹500` subtotal) + `5%` GST when targeting `"under ₹X"` (e.g., dish price `≤ ₹257` for a `₹300` total cap) and verify `view_cart.total_amount`.
- **After Fix (Run 2)**: `[01/30] #01 PASS | tools=7`.

### B. Groq Tool-Call Schema Rejection (`cuisine: null`) *(Fixed & Verified)*
- **Failure**: On the first live chat request in browser preview, Groq rejected the tool call with HTTP 400: `Tool call validation failed: parameters for tool search_restaurants did not match schema: ['/cuisine': expected string, but got null]`.
- **Root Cause**: `openai/gpt-oss-120b` occasionally emits explicit `null` for unused optional parameters, whereas the strict MCP JSON Schema declares `"type": "string"`.
- **Fix**: Updated `_mcp_tools_to_openai_tools()` in `backend/app/routers/chat.py` to permit `null` on non-required properties (`"type": [t, "null"]`) and strip `None` values from `t_args` before calling `_dispatch_tool()`—leaving `mcp_server.py` untouched and strict for external MCP clients.

### C. Eval #05 — Dataset Coverage Gap (`paneer biryani` in Pune) *(Diagnosed)*
- **Intent**: `"order 10 paneer biryanis for the office"` (Pune).
- **Observed**: `MISSING_HIGH_VALUE_WARNING` after 4 tool calls in both runs.
- **Root Cause**: Programmatic check of `backend/data/dishes.json` confirmed **0** dishes in Pune match both `"paneer"` and `"biryani"`, so Genie could not add 10 paneer biryanis to reach the `> ₹2,000` preview warning threshold (though the backend code-level `HIGH_VALUE_RECONFIRM_REQUIRED` guardrail is verified in `test_04_confirmation_id_high_value_and_user_isolation`).

### D. Additional Harness & UI Fixes
- **Eval harness resilience (`backend/scripts/run_evals.py`)**: Wrapped each intent in `try/except` with `--timeout 120` so a single transient Neon DNS blip or Groq timeout is logged as a failed intent instead of aborting the suite.
- **Frontend fixes**: Fixed `ChatPage.jsx` error path (`twiggy-backend/.env` → `backend/.env`), added safe inline Markdown rendering (`**bold**`, `*italic*`), fixed `.cuisine-strip` vertical collapse (`flex-shrink: 0`), fixed mobile bottom-nav occlusion (`.workspace-main` `height: 100%; min-height: 0`), wrapped quick-prompt chips, and moved toasts to bottom-right.
