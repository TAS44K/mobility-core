import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import ops_pages as pages
from production_launch import load


def config():
    return dict(load(pages.TEMPLATE), apiOrigin="https://api.production.trotxi.com",
                googleClientId="123456789012-approved.apps.googleusercontent.com")


class OpsPagesTests(unittest.TestCase):
    def test_configuration_fails_closed_without_production_inputs(self):
        invalid = [load(pages.TEMPLATE), dict(config(), token="must-not-be-published")]
        invalid += [dict(config(), **{field: value}) for field, value in [
            ("apiOrigin", "https://trotxi-api-staging.onrender.com"),
            ("apiOrigin", "http://localhost:4000"), ("apiOrigin", pages.OPS_ORIGIN),
            ("apiOrigin", "https://api.trotxi.com/"), ("apiOrigin", "https://user:pass@api.trotxi.com"),
            ("apiOrigin", "https://api.trotxi.com\r\nX-Injected: true"),
            ("apiOrigin", "https://api.trotxi.com\n"),
            ("googleClientId", "431341307838-staging.apps.googleusercontent.com"),
            ("googleClientId", ""), ("projectName", "trotxi-legal"),
            ("opsOrigin", "https://trotxi-ops-staging.onrender.com"), ("schemaVersion", True),
        ]]
        for value in invalid:
            with self.subTest(value=value), self.assertRaises(ValueError):
                pages.validate(value)

    def test_pending_page_cannot_contact_google_or_any_backend(self):
        with tempfile.TemporaryDirectory() as directory:
            output = pages.prepare(Path(directory) / "pending")
            self.assertEqual({p.name for p in output.iterdir()},
                             {"index.html", "launch.css", "_headers", "robots.txt", "deployment.json"})
            html = (output / "index.html").read_text()
            self.assertNotIn("<script", html)
            self.assertNotIn("<form", html)
            self.assertIn("Production access is not available yet", html)
            headers = (output / "_headers").read_text()
            self.assertIn("default-src 'none'", headers)
            self.assertIn("no-store, no-transform", headers)
            self.assertIn("noindex, nofollow", headers)
            self.assertEqual(json.loads((output / "deployment.json").read_text())["status"], "pending")
            with self.assertRaises(ValueError):
                pages.prepare(output)

    def test_active_build_uses_only_approved_environment_and_pages_spa_fallback(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            dist = root / "apps/ops/dist"
            (dist / "assets").mkdir(parents=True)
            (dist / "index.html").write_text("<html>Trotxi Operations</html>")
            (dist / "privacy.html").write_text("<html>Privacy</html>")
            (dist / "assets/app-abcd1234.js").write_text("export const built=true;")
            with patch.dict("os.environ", {"VITE_API_BASE_URL": "https://staging.example", "VITE_UNEXPECTED": "discard"}), \
                    patch.object(pages.subprocess, "run") as run:
                output = pages.prepare(root / "publication", config(), root=root, revision="a" * 40)
                env = run.call_args.kwargs["env"]
                self.assertEqual(env["VITE_API_BASE_URL"], config()["apiOrigin"])
                self.assertEqual(env["VITE_GOOGLE_CLIENT_ID"], config()["googleClientId"])
                self.assertNotIn("VITE_UNEXPECTED", env)
            headers = (output / "_headers").read_text()
            self.assertIn(config()["apiOrigin"], headers)
            self.assertNotIn("staging", headers)
            self.assertIn("/assets/*\n  ! Cache-Control\n", headers)
            self.assertIn("worker-src 'self'", headers)
            self.assertTrue((output / "privacy.html").is_file())
            self.assertFalse((output / "404.html").exists())
            self.assertTrue((output / "assets/404.html").exists())
            self.assertEqual(json.loads((output / "deployment.json").read_text())["status"], "active")
            (dist / "assets/app.js.map").write_text("source")
            with self.assertRaises(ValueError):
                pages.prepare(root / "unsafe", config(), build=False, root=root, revision="a" * 40)


if __name__ == "__main__":
    unittest.main()
