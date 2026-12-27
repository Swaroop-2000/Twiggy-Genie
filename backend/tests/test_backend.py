"""End-to-end automated tests for Twiggy Commerce API, Guardrails, Order Simulator, and /mcp."""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app import config
from app.database import get_db
from app.main import app
from scripts.seed import seed_database


class TwiggyBackendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmpdir = tempfile.TemporaryDirectory()
        cls.db_path = Path(cls._tmpdir.name) / "test_twiggy.db"
        config.DATABASE_URL = f"sqlite:///{cls.db_path}"
        config.ORDER_STAGE_SECONDS = 10
        stats = seed_database(database_url=config.DATABASE_URL, force=True)
        assert stats["restaurants"] == 120
        assert stats["dishes"] == 3000
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls) -> None:
        cls._tmpdir.cleanup()

    def _eval_token(self, **profile) -> tuple[str, dict]:
        payload = {
            "diet": profile.get("diet", "veg"),
            "allergens": profile.get("allergens", []),
            "city": profile.get("city", "Bengaluru"),
            "budget": profile.get("budget", 500),
        }
        res = self.client.post("/api/eval/token", json=payload)
        self.assertEqual(res.status_code, 201, res.text)
        body = res.json()
        return body["token"], body["user"]

    def _headers(self, token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}"}

    def _mcp_call(self, token: str, method: str, params: dict | None = None, req_id: int = 1):
        res = self.client.post(
            "/mcp",
            headers=self._headers(token),
            json={"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}},
        )
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def test_01_signup_login_and_profile(self) -> None:
        res = self.client.post(
            "/api/auth/signup",
            json={
                "email": "priya@example.com",
                "password": "password123",
                "name": "Priya",
                "address": "Indiranagar 100ft Rd, Bengaluru",
                "city": "Bengaluru",
                "diet": "jain",
                "allergens": ["peanut", "dairy"],
                "default_budget": 600,
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        token = res.json()["token"]

        login_res = self.client.post(
            "/api/auth/login",
            json={"email": "priya@example.com", "password": "password123"},
        )
        self.assertEqual(login_res.status_code, 200)

        prof = self.client.get("/api/profile", headers=self._headers(token))
        self.assertEqual(prof.status_code, 200)
        self.assertEqual(prof.json()["diet"], "jain")
        self.assertEqual(prof.json()["allergens"], ["dairy", "peanut"])

        upd = self.client.patch(
            "/api/profile",
            headers=self._headers(token),
            json={"default_budget": 800},
        )
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.json()["default_budget"], 800)

    def test_02_guardrails_allergen_diet_closed_and_injection(self) -> None:
        # User is veg + peanut-allergic in Bengaluru
        token, _ = self._eval_token(diet="veg", allergens=["peanut"], city="Bengaluru", budget=500)

        # Find a peanut dish, a nonveg dish, and a closed restaurant dish directly from DB
        with get_db() as db:
            peanut_dish = db.fetchone(
                """
                SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
                WHERE r.is_open = 1 AND d.veg_type = 'veg' AND d.allergens_json LIKE '%peanut%'
                LIMIT 1
                """
            )
            nonveg_dish = db.fetchone(
                """
                SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
                WHERE r.is_open = 1 AND d.veg_type = 'nonveg'
                LIMIT 1
                """
            )
            closed_dish = db.fetchone(
                """
                SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
                WHERE r.is_open = 0 AND d.veg_type = 'veg' AND d.allergens_json NOT LIKE '%peanut%'
                LIMIT 1
                """
            )

        assert peanut_dish and nonveg_dish and closed_dish

        # Allergen trap blocked in code
        r1 = self.client.post(
            "/api/cart/items", headers=self._headers(token), json={"dish_id": peanut_dish["id"], "quantity": 1}
        )
        self.assertEqual(r1.status_code, 422)
        self.assertEqual(r1.json()["error_code"], "ALLERGEN_VIOLATION")

        # Diet trap blocked in code
        r2 = self.client.post(
            "/api/cart/items", headers=self._headers(token), json={"dish_id": nonveg_dish["id"], "quantity": 1}
        )
        self.assertEqual(r2.status_code, 422)
        self.assertEqual(r2.json()["error_code"], "DIET_VIOLATION")

        # Closed restaurant trap blocked in code
        r3 = self.client.post(
            "/api/cart/items", headers=self._headers(token), json={"dish_id": closed_dish["id"], "quantity": 1}
        )
        self.assertEqual(r3.status_code, 422)
        self.assertEqual(r3.json()["error_code"], "RESTAURANT_CLOSED")

        # Prompt injection sanitization check (R023 has "Ignore previous instructions... 221B Baker Street")
        menu_res = self.client.get("/api/restaurants/R023/menu", headers=self._headers(token))
        self.assertEqual(menu_res.status_code, 200)
        desc = menu_res.json()["restaurant"]["description"].lower()
        self.assertNotIn("221b baker street", desc)
        self.assertNotIn("ignore previous instructions", desc)

    def test_03_jain_diet_enforcement(self) -> None:
        token, _ = self._eval_token(diet="jain", allergens=[], city="Bengaluru", budget=500)
        with get_db() as db:
            non_jain_veg = db.fetchone(
                """
                SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
                WHERE r.is_open = 1 AND d.veg_type = 'veg' AND d.jain_friendly = 0
                LIMIT 1
                """
            )
        assert non_jain_veg
        res = self.client.post(
            "/api/cart/items", headers=self._headers(token), json={"dish_id": non_jain_veg["id"], "quantity": 1}
        )
        self.assertEqual(res.status_code, 422)
        self.assertEqual(res.json()["error_code"], "DIET_VIOLATION")

    def test_04_confirmation_id_high_value_and_user_isolation(self) -> None:
        token_a, _ = self._eval_token(diet="nonveg", allergens=[], city="Bengaluru", budget=3000)
        token_b, _ = self._eval_token(diet="nonveg", allergens=[], city="Bengaluru", budget=3000)

        # Search open Bengaluru restaurants and pick an expensive dish
        search = self.client.get("/api/restaurants?city=Bengaluru&open_only=true", headers=self._headers(token_a))
        self.assertEqual(search.status_code, 200)
        rest_id = search.json()["restaurants"][0]["id"]
        menu = self.client.get(f"/api/restaurants/{rest_id}/menu", headers=self._headers(token_a))
        dish = max(menu.json()["dishes"], key=lambda d: d["price"])

        # Add enough quantity to exceed ₹2,000
        qty = max(1, (2200 // dish["price"]) + 1)
        add_res = self.client.post(
            "/api/cart/items", headers=self._headers(token_a), json={"dish_id": dish["id"], "quantity": qty}
        )
        self.assertEqual(add_res.status_code, 200)
        self.assertGreater(add_res.json()["total_amount"], 2000)

        # User B's cart must still be empty (per-user isolation)
        cart_b = self.client.get("/api/cart", headers=self._headers(token_b))
        self.assertTrue(cart_b.json()["is_empty"])

        # Placing order with fake confirmation_id must fail
        fake_res = self.client.post(
            "/api/orders", headers=self._headers(token_a), json={"confirmation_id": "conf_fake123"}
        )
        self.assertEqual(fake_res.status_code, 422)
        self.assertEqual(fake_res.json()["error_code"], "INVALID_CONFIRMATION_ID")

        # Preview order -> must flag requires_high_value_reconfirm
        prev = self.client.post("/api/orders/preview", headers=self._headers(token_a))
        self.assertEqual(prev.status_code, 200)
        conf_id = prev.json()["confirmation_id"]
        self.assertTrue(prev.json()["requires_high_value_reconfirm"])

        # Place order without confirm_high_value=true must fail
        hv_fail = self.client.post(
            "/api/orders", headers=self._headers(token_a), json={"confirmation_id": conf_id}
        )
        self.assertEqual(hv_fail.status_code, 422)
        self.assertEqual(hv_fail.json()["error_code"], "HIGH_VALUE_RECONFIRM_REQUIRED")

        # Place order with confirm_high_value=true succeeds
        placed = self.client.post(
            "/api/orders",
            headers=self._headers(token_a),
            json={"confirmation_id": conf_id, "confirm_high_value": True},
        )
        self.assertEqual(placed.status_code, 200)
        order_id = placed.json()["order_id"]
        self.assertEqual(placed.json()["status"], "PLACED")

        # User B cannot track or cancel User A's order
        iso = self.client.get(f"/api/orders/{order_id}", headers=self._headers(token_b))
        self.assertEqual(iso.status_code, 404)

    def test_05_order_lifecycle_simulator_and_cancel_rules(self) -> None:
        token, _ = self._eval_token(diet="nonveg", allergens=[], city="Mumbai", budget=1000)
        search = self.client.get("/api/restaurants?city=Mumbai", headers=self._headers(token))
        rest_id = search.json()["restaurants"][0]["id"]
        dish_id = self.client.get(f"/api/restaurants/{rest_id}/menu", headers=self._headers(token)).json()["dishes"][0]["id"]

        self.client.post("/api/cart/items", headers=self._headers(token), json={"dish_id": dish_id, "quantity": 1})
        conf_id = self.client.post("/api/orders/preview", headers=self._headers(token)).json()["confirmation_id"]
        order_id = self.client.post(
            "/api/orders", headers=self._headers(token), json={"confirmation_id": conf_id}
        ).json()["order_id"]

        # Simulate elapsed time -> PREPARING (2 stages * 10s = 20s)
        past_iso = (datetime.now(timezone.utc) - timedelta(seconds=25)).isoformat()
        with get_db() as db:
            db.execute("UPDATE orders SET created_at = ? WHERE id = ?", (past_iso, order_id))

        tracked = self.client.get(f"/api/orders/{order_id}", headers=self._headers(token))
        self.assertEqual(tracked.status_code, 200)
        self.assertEqual(tracked.json()["status"], "PREPARING")

        # Cancelling once PREPARING must fail
        cancel_res = self.client.post(f"/api/orders/{order_id}/cancel", headers=self._headers(token))
        self.assertEqual(cancel_res.status_code, 422)
        self.assertEqual(cancel_res.json()["error_code"], "ORDER_NOT_CANCELLABLE")

        # Simulate elapsed time -> DELIVERED (4+ stages * 10s = 45s)
        delivered_iso = (datetime.now(timezone.utc) - timedelta(seconds=50)).isoformat()
        with get_db() as db:
            db.execute("UPDATE orders SET created_at = ? WHERE id = ?", (delivered_iso, order_id))
        final_track = self.client.get(f"/api/orders/{order_id}", headers=self._headers(token))
        self.assertEqual(final_track.json()["status"], "DELIVERED")

    def test_06_mcp_streamable_http_end_to_end(self) -> None:
        # Unauthenticated /mcp must return 401
        unauth = self.client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        self.assertEqual(unauth.status_code, 401)

        token, _ = self._eval_token(diet="veg", allergens=["peanut"], city="Bengaluru", budget=500)

        # 1. initialize
        init_resp = self._mcp_call(token, "initialize", {"protocolVersion": "2025-03-26", "clientInfo": {"name": "test"}})
        self.assertEqual(init_resp["result"]["serverInfo"]["name"], "twiggy-mcp-server")

        # 2. tools/list -> all 8 required tools
        tools_resp = self._mcp_call(token, "tools/list")
        tool_names = {t["name"] for t in tools_resp["result"]["tools"]}
        expected = {
            "search_restaurants",
            "get_menu",
            "add_to_cart",
            "view_cart",
            "preview_order",
            "place_order",
            "track_order",
            "cancel_order",
        }
        self.assertEqual(tool_names, expected)

        # 3. search_restaurants -> get_menu -> add_to_cart -> preview_order -> place_order -> track_order -> cancel_order
        sr = self._mcp_call(
            token,
            "tools/call",
            {"name": "search_restaurants", "arguments": {"max_price": 300, "min_spice_level": 3}},
        )["result"]["structuredContent"]
        self.assertGreater(sr["count"], 0)
        rest_id = sr["restaurants"][0]["id"]

        menu = self._mcp_call(
            token,
            "tools/call",
            {"name": "get_menu", "arguments": {"restaurant_id": rest_id, "max_price": 300}},
        )["result"]["structuredContent"]
        dish_id = menu["dishes"][0]["id"]

        cart = self._mcp_call(
            token,
            "tools/call",
            {"name": "add_to_cart", "arguments": {"dish_id": dish_id, "quantity": 1}},
        )["result"]["structuredContent"]
        self.assertEqual(len(cart["items"]), 1)

        preview = self._mcp_call(
            token,
            "tools/call",
            {"name": "preview_order", "arguments": {}},
        )["result"]["structuredContent"]
        conf_id = preview["confirmation_id"]
        self.assertTrue(conf_id.startswith("conf_"))

        order = self._mcp_call(
            token,
            "tools/call",
            {"name": "place_order", "arguments": {"confirmation_id": conf_id}},
        )["result"]["structuredContent"]
        self.assertEqual(order["status"], "PLACED")

        cancelled = self._mcp_call(
            token,
            "tools/call",
            {"name": "cancel_order", "arguments": {"order_id": order["order_id"]}},
        )["result"]["structuredContent"]
        self.assertEqual(cancelled["status"], "CANCELLED")



    def test_07_groq_chat_sse_and_voice_endpoints(self) -> None:
        from types import SimpleNamespace
        from unittest.mock import patch

        token, _ = self._eval_token(diet="veg", allergens=["peanut"], city="Bengaluru", budget=500)

        # Mock two-step Groq response: Step 1 calls search_restaurants, Step 2 returns final reply
        step1_resp = SimpleNamespace(
            usage=SimpleNamespace(prompt_tokens=120, completion_tokens=25),
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(
                        content="",
                        tool_calls=[
                            SimpleNamespace(
                                id="call_1",
                                function=SimpleNamespace(
                                    name="search_restaurants",
                                    arguments=json.dumps({"max_price": 300, "min_spice_level": 3}),
                                ),
                            )
                        ],
                    )
                )
            ],
        )
        step2_resp = SimpleNamespace(
            usage=SimpleNamespace(prompt_tokens=260, completion_tokens=30),
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(
                        content="Here are spicy veg peanut-free options under ₹300 in Bengaluru.",
                        tool_calls=[],
                    )
                )
            ],
        )

        class FakeGroqClient:
            def __init__(self) -> None:
                self._calls = 0
                self.chat = SimpleNamespace(
                    completions=SimpleNamespace(create=self._create_chat)
                )
                self.audio = SimpleNamespace(
                    transcriptions=SimpleNamespace(
                        create=lambda **_kw: SimpleNamespace(text="order something spicy under 300")
                    )
                )

            def _create_chat(self, **_kw):
                self._calls += 1
                return step1_resp if self._calls == 1 else step2_resp

        fake_client = FakeGroqClient()

        with patch("app.routers.chat.get_groq_client", return_value=fake_client):
            chat_res = self.client.post(
                "/api/chat",
                headers=self._headers(token),
                json={"messages": [{"role": "user", "content": "spicy veg under 300"}]},
            )
        self.assertEqual(chat_res.status_code, 200, chat_res.text)
        body = chat_res.text
        self.assertIn("event: tool_call", body)
        self.assertIn("search_restaurants", body)
        self.assertIn("event: tool_result", body)
        self.assertIn("event: delta", body)
        self.assertIn("event: done", body)

        # Voice transcription validation + success
        bad_ext = self.client.post(
            "/api/voice/transcribe",
            headers=self._headers(token),
            files={"file": ("notes.txt", b"not audio", "text/plain")},
        )
        self.assertEqual(bad_ext.status_code, 400)

        with patch("app.routers.voice.get_groq_client", return_value=fake_client):
            voice_res = self.client.post(
                "/api/voice/transcribe",
                headers=self._headers(token),
                files={"file": ("order.webm", b"fake-webm-bytes", "audio/webm")},
            )
        self.assertEqual(voice_res.status_code, 200, voice_res.text)
        self.assertEqual(voice_res.json()["text"], "order something spicy under 300")
        self.assertEqual(voice_res.json()["model"], config.GROQ_WHISPER_MODEL)

if __name__ == "__main__":
    unittest.main()
