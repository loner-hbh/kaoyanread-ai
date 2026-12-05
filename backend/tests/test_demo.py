import json
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app

ROOT = Path(__file__).resolve().parents[2]


class DemoSmokeTest(unittest.TestCase):
    """Run in a fresh checkout after python -m app.demo."""

    def test_local_and_static_reader(self):
        static = ROOT / "frontend/public/static-editions"
        for filename in ("index.json", "2026-12-05.json"):
            self.assertEqual((static / filename).read_bytes(), (ROOT / "data/editions" / filename).read_bytes())
        snapshot = json.loads((static / "2026-12-05.json").read_text(encoding="utf-8"))
        article = snapshot["articles"][0]
        with TestClient(app) as client:
            self.assertEqual(client.get("/api/health").json()["mode"], "local_fastapi")
            edition = client.get("/api/editions/2026-12-05").json()
            article_id = edition["articles"][0]["id"]
            local = client.get(f"/api/articles/{article_id}").json()
            self.assertEqual(local["paragraphs"], article["paragraphs"])
            self.assertEqual(local["full_translation"], article["full_translation"])
            for word in article["vocab_items"]:
                result = client.post("/api/lookup/local", json={"text": word["lemma"], "article_id": article_id})
                self.assertTrue(result.json()["found"])
                self.assertEqual(result.json()["article_context_meaning"], word["context_meaning"])
