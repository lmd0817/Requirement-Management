"""交付边界回归。测试不依赖外部服务，不连接真实 PostgreSQL。"""

import ast
import json
import os
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from flowdesk.demo import DEMO_ACCOUNTS
from flowdesk.domain.workflow import Problem
from flowdesk.legacy import connect, initialize, session
from flowdesk.service import dispatch
from scripts.init_secrets import main as generate_secrets

ROOT = Path(__file__).resolve().parents[1]


class ReleaseTest(unittest.TestCase):
    def test_secrets_are_independent_and_not_overwritten(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "keys"
            with patch.dict(os.environ, {"FLOWDESK_SECRETS_DIR": str(folder)}):
                generate_secrets()
                initial = {p.name: p.read_bytes() for p in folder.iterdir()}
                self.assertEqual(set(initial), {"postgres_password", "db_password", "admin_password"})
                self.assertEqual(len(set(initial.values())), 3)
                generate_secrets()
                self.assertTrue(initial == {p.name: p.read_bytes() for p in folder.iterdir()})
                if os.name == "posix":
                    self.assertFalse(folder.stat().st_mode & 0o077)

    def test_production_packaging_and_domain_boundary(self):
        for name in ("init-db.sh", "backup.sh", "restore.sh"):
            self.assertNotIn(b"\r", (ROOT / "deploy" / name).read_bytes())
        self.assertIn("flowdesk/legacy.py", (ROOT / ".dockerignore").read_text(encoding="utf-8"))
        for file in (ROOT / "flowdesk" / "domain").glob("*.py"):
            tree = ast.parse(file.read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                if isinstance(node, ast.ImportFrom):
                    self.assertLessEqual(node.level, 1, file.name)
                    modules = [node.module or ""]
                elif isinstance(node, ast.Import):
                    modules = [name.name for name in node.names]
                else:
                    continue
                for module in modules:
                    self.assertNotIn(module.split(".")[0], {"demo", "legacy", "psycopg", "sqlite3", "fastapi", "flowdesk"})

    def test_notification_runs_after_commit_and_configuration_test_does_not_write(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "test.sqlite"
            initialize(path)

            def api(route, data, token=""):
                return dispatch(lambda: session(path), "/api/" + route,
                                {"Content-Type": "application/json", "Authorization": "Bearer " + token},
                                body=json.dumps(data).encode())

            def login(user):
                name, password = DEMO_ACCOUNTS[user]
                return api("session", dict(username=name, password=password))["token"]

            admin, business = login("admin"), login("su")
            with patch("flowdesk.service.test_webhook_connection", return_value={"ok": True}) as send:
                with self.assertRaises(Problem):
                    api("admin/webhook-test", {}, business)
                send.assert_not_called()
                api("admin/webhook-test", {"webhookUrl": "https://example.invalid/"}, admin)
                send.assert_called_once()
            with closing(connect(path)) as db:
                self.assertEqual(db.execute("SELECT value FROM revision").fetchone()[0], 1)

            def committed(*_):
                with closing(connect(path)) as observer:
                    self.assertEqual(observer.execute("SELECT count(*) FROM requests").fetchone()[0], 49)

            payload = dict(title="试点", project="finance", description="核对交付", clientRequestId="x")
            with patch("flowdesk.service.send_webhook_async", side_effect=committed) as send:
                first = api("requests", payload, business)
                retry = api("requests", payload, business)
                self.assertEqual(first["id"], retry["id"])
                send.assert_called_once()
