# Twiggy Commerce API & Remote MCP Server

Production-ready FastAPI backend implementing the **Twiggy Commerce API**, **code-enforced guardrails**, **order status simulator**, and **Streamable HTTP MCP server (`/mcp`)** seeded from the hackathon dataset (120 restaurants, 3,000 dishes).

## Quick Start (Local SQLite — Zero DB Setup)

```bash
cd twiggy-backend
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# Seed database (also runs automatically on server startup if empty)
python3 scripts/seed.py

# Start FastAPI + MCP server
uvicorn app.main:app --reload --port 8000
```

API docs (Swagger UI): `http://localhost:8000/docs`  
MCP Streamable HTTP endpoint: `http://localhost:8000/mcp`

## Switching to PostgreSQL (Neon / Supabase)

1. Create a free database on [Neon](https://neon.tech) or [Supabase](https://supabase.com).
2. Install the Postgres driver: `pip install "psycopg[binary]>=3.2.0"`.
3. Set `DATABASE_URL` in your environment:
   ```bash
   export DATABASE_URL="postgresql://user:pass@host/dbname?sslmode=require"
   python3 scripts/seed.py
   uvicorn app.main:app --port 8000
   ```
   All tables are auto-created on startup (or you can run `schema.sql` directly).

## How to Get a Test Token (Automated Eval Contract)

```bash
curl -X POST http://localhost:8000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response:
```json
{
  "token": "<JWT_BEARER_TOKEN>",
  "user": { "id": "U_...", "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "default_budget": 500 }
}
```

Use this token as `Authorization: Bearer <token>` on both `/api/*` REST endpoints and `/mcp`.

## Connecting from MCP Inspector / Cursor / Claude Desktop

- **Transport**: Streamable HTTP
- **URL**: `http://localhost:8000/mcp` (or your deployed HTTPS URL)
- **Header**: `Authorization: Bearer <token>`

Exposed MCP tools (8):
`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Connecting Your React Frontend

- **Auth & Profile**: `POST /api/auth/signup`, `POST /api/auth/login`, `GET/PATCH /api/profile`
- **Live Cart Panel**: `GET /api/cart`, `POST /api/cart/items`, `DELETE /api/cart`
- **Live Order Tracking (SSE)**:
  ```js
  const es = new EventSource(`http://localhost:8000/api/orders/${orderId}/stream?token=${token}`);
  es.addEventListener("status", (e) => setOrder(JSON.parse(e.data)));
  ```

## Running the Automated Test Suite

```bash
python3 -m unittest discover -s tests -v
```
