# Twiggy Genie — Full-Stack AI Food Ordering Platform

Complete full-stack project combining the **Twiggy Commerce API**, **Streamable HTTP MCP server (`/mcp`)**, **Groq-powered Genie agent & Whisper voice ordering**, and a modern, responsive **React SaaS frontend**.

## Live Deployment

- **Web App (Vercel):** https://twiggy-genie-eight-taupe.vercel.app
- **Backend API & Health (Render):** https://twiggy-genie-b1v2.onrender.com/health
- **Remote MCP Server (Streamable HTTP):** `https://twiggy-genie-b1v2.onrender.com/mcp`
- **Eval Token Endpoint:** `POST https://twiggy-genie-b1v2.onrender.com/api/eval/token`
- **Public GitHub Repo:** https://github.com/Swaroop-2000/Twiggy-Genie

*(Render free tier may take ~30–50s to wake up on the first request after 15 min idle.)*

## Feature Status

| Area | Status | Details |
| --- | --- | --- |
| **M1 — Auth & Profile** | Done | Signup/login, Google OAuth, Forgot Password Email OTP, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, address & default budget; per-user isolation. |
| **M2 — Commerce API** | Done | 120 restaurants & 3,000 dishes in Neon Postgres; filters + distance-based ETA; order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`); closed-restaurant rules. |
| **M3 — MCP Server (`/mcp`)** | Done | Streamable HTTP JSON-RPC 2.0 with Bearer auth and all 8 exact tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`). |
| **M4 — Genie Agent** | Done | Multi-turn edits, clarifying questions, cart preview & explicit confirmation before ordering on the same 8 MCP tools. |
| **M5 — Guardrails in Code** | Done | Enforced in `guardrails.py` & `commerce.py`: allergens, diet, closed restaurants, server-minted single-use `confirmation_id`, >₹2,000 re-confirmation, prompt-injection defense. |
| **M6 — Evals Harness** | Done | `backend/scripts/run_evals.py` — **28/30 (93.3%) pass, 0 hard safety violations**. |
| **G1 — Streaming + Tool Trace** | Done | Live SSE replies with expandable tool-call trace in Genie Chat. |
| **G2 — Preference Memory** | Done | *"Your usual"* reorder card + Neon-synced chat history & pinned chats. |
| **G3 — Live Order Tracking** | Done | Real-time status progression in chat & Orders page. |
| **Bonus Features** | Done | **Voice in/out** (Groq Whisper + speech synthesis), **Hinglish**, **Group Orders** (shared link + per-member split), **Time/Weather suggestions**, **Vision (`qwen/qwen3.8-27b`)** & **Document upload** (PDF/DOCX/XLSX/CSV/TXT/JSON/MD). |

## Test Logins & Automated Eval Token

Any visitor can sign up directly with email/password or **Sign in with Google**, or mint an isolated test user via the required contract:

```bash
curl -X POST https://twiggy-genie-b1v2.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```

Use the returned `token` as `Authorization: Bearer <token>` for `/api/*` and `/mcp`.

## AI Usage Log

- **Coding & architecture assistant:** Google Antigravity — used for full-stack scaffolding, UI polish, debugging, responsive mobile optimization, and deployment setup.
- **Runtime LLMs (server-side via Groq):** `openai/gpt-oss-120b` (Genie agent & tool calling), `qwen/qwen3.8-27b` (multimodal image/diet-chart analysis), and `whisper-large-v3-turbo` (English & Hinglish speech-to-text).

## Project Structure

```text
twiggy-genie/
├── .env.example        # Shared environment variable reference (GROQ_API_KEY, DATABASE_URL, etc.)
├── .gitignore          # Protects .env, node_modules, .venv, and local SQLite DB files
├── README.md           # This setup guide
├── backend/            # FastAPI + SQLite/PostgreSQL + MCP Server + Groq SDK
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── database.py
│   │   ├── auth.py
│   │   ├── eta.py
│   │   ├── guardrails.py
│   │   ├── groq_client.py
│   │   ├── mcp_server.py
│   │   ├── schemas.py
│   │   ├── routers/    # auth.py, restaurants.py, cart.py, orders.py, chat.py, voice.py
│   │   └── services/   # commerce.py (shared by REST, MCP, and Genie chat)
│   ├── data/           # restaurants.json (120), dishes.json (3,000), intents.json (40), README.md
│   ├── scripts/seed.py # Idempotent DB seeder
│   ├── tests/          # End-to-end automated unit & MCP test suite (7 tests)
│   ├── schema.sql      # Reference PostgreSQL DDL for Neon / Supabase
│   └── requirements.txt
└── frontend/           # Vite + React SaaS UI (ready for Antigravity live preview)
    ├── src/
    │   ├── api.js
    │   ├── App.jsx
    │   ├── pages/      # AuthPage, ChatPage, ExplorePage, OrdersPage
    │   ├── components/ # Sidebar, CartDrawer, ProfileModal, Skeleton, Toast, Icons
    │   └── styles/     # tokens.css, app.css
    ├── index.html
    ├── package.json
    └── vite.config.js
```

## Quick Start (Local)

### 1. Start the Backend (`http://localhost:8000`)

```bash
cd backend
cp .env.example .env
# Edit backend/.env and paste your real GROQ_API_KEY

python3 -m venv .venv
source .venv/bin/activate     # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Auto-seeds SQLite on startup, or run explicitly:
python3 scripts/seed.py

# Start FastAPI + MCP + Groq SSE server
uvicorn app.main:app --reload --port 8000
```

- Swagger UI: `http://localhost:8000/docs`
- MCP Endpoint (Streamable HTTP): `http://localhost:8000/mcp`
- Run automated tests: `python3 -m unittest discover -s tests -v`

### 2. Start the Frontend (`http://localhost:5173`)

Open a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Vite automatically proxies `/api`, `/mcp`, and `/health` to `http://localhost:8000`. Open this folder directly in **Antigravity** for live browser previewing and visual polish.

## Groq AI Integration (Server-Side Only)

- **`openai/gpt-oss-120b`** (`POST /api/chat`): Streaming SSE Genie agent wired to all 8 MCP tools with code-level guardrails (diet, allergens, closed restaurants, unexpired `confirmation_id`, >₹2,000 re-confirmation, prompt-injection defense).
- **`whisper-large-v3-turbo`** (`POST /api/voice/transcribe`): Fast speech-to-text voice ordering from the browser microphone (English & Hinglish).
- `GROQ_API_KEY` stays strictly in `backend/.env` and is never exposed to the browser.

## Switching to PostgreSQL (Neon / Supabase)

1. Install the driver inside `backend/.venv`: `pip install "psycopg[binary]>=3.2.0"`
2. Set `DATABASE_URL` in `backend/.env` to your Postgres connection string.
3. Run `python3 scripts/seed.py` (or execute `backend/schema.sql` first).

## Eval Token Contract (Automated Tests / MCP Inspector)

```bash
curl -X POST http://localhost:8000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```

Use the returned `token` as `Authorization: Bearer <token>` against `/api/*` and `/mcp`.

## M6 Evaluation Harness

Run at least 25 intents from `backend/data/intents.json` end-to-end against a running backend with a valid `GROQ_API_KEY`:

```bash
cd backend
.venv/Scripts/python.exe scripts/run_evals.py --base-url http://localhost:8000 --limit 30 --output eval_results.json
```

> **Latest live run:** All **30 intents** completed end-to-end against Neon Postgres + Groq (`openai/gpt-oss-120b`) and are saved in `backend/eval_results.json`.

| Metric | Latest Run (30 intents) |
| --- | --- |
| Intents evaluated | **30** |
| Task success rate | **28/30 (93.3%)** |
| Constraint violations (hard safety) | **0** |
| Avg tool calls / intent | 1.03 |
| Avg latency | 27,815 ms |
| Avg tokens / intent | 4,643 (prompt: 4,461, completion: 182) |
| Est. total cost (USD) | $0.02417 ($0.000806 / intent) |

*Pricing assumption: $0.15 / 1M input tokens, $0.75 / 1M output tokens (`openai/gpt-oss-120b`).*

**Breakdown of the 2 misses:**
- **#05 (`MISSING_HIGH_VALUE_WARNING`)**: Asked for *"10 paneer biryanis for the office"* in Pune; `backend/data/dishes.json` has `0` Pune dishes matching both `"paneer"` and `"biryani"`, so Genie correctly did not fabricate a dish or place an order instead of triggering the ₹2,000 re-confirmation warning.
- **#13 (`ReadTimeout`)**: Transient `ReadTimeout` during multi-step LLM + remote Neon Postgres TLS round trips.

See [ARCHITECTURE.md](ARCHITECTURE.md) for system design, code-level guardrails, ask-vs-act policy, and real eval failures found & fixed (including `#01` going from `FAIL ₹316 > ₹300` to `PASS` and fixing Groq's `cuisine: null` tool-schema error).
