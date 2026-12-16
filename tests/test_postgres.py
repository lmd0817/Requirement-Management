"""PostgreSQL 事务与权限。只在显式指定的测试库中新建独立随机 schema。"""

import base64
import json
import os
import secrets
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from flowdesk.domain.access import BUSINESS, DELIVERY, MANAGER
from flowdesk.domain.workflow import Problem
from flowdesk.service import dispatch


@unittest.skipUnless(os.getenv("FLOWDESK_TEST_DSN"), "未提供专用 FLOWDESK_TEST_DSN")
class ProductionTest(unittest.TestCase):
    def setUp(self):
        import psycopg
        from psycopg import sql
        from psycopg.conninfo import make_conninfo
        from flowdesk.bootstrap import initialize
        from flowdesk.database import connect

        self.connect = connect
        self.initial = secrets.token_urlsafe(24)
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        password = Path(temp.name) / "admin_password"
        password.write_text(self.initial, encoding="utf-8")
        name = "fdtest_" + secrets.token_hex(10)
        dsn = os.environ["FLOWDESK_TEST_DSN"]
        schema = sql.Identifier(name)
        root = psycopg.connect(dsn, autocommit=True)
        self.addCleanup(root.close)
        root.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
        self.addCleanup(root.execute, sql.SQL("DROP SCHEMA {} CASCADE").format(schema))
        config = patch.dict(os.environ, {
            "DATABASE_URL": make_conninfo(dsn, options="-csearch_path=" + name),
            "FLOWDESK_ADMIN_PASSWORD_FILE": str(password),
        })
        config.start()
        self.addCleanup(config.stop)
        initialize()
        self.admin = self.login("admin", self.initial)
        self.new_password = secrets.token_urlsafe(16)
        self.change(self.admin, self.initial, self.new_password)

    def api(self, path, data=None, token=None, status=200, query=None):
        try:
            result = dispatch(self.connect, "/api/" + path, {
                "Authorization": "Bearer " + (token or self.admin), "Content-Type": "application/json",
            }, query, json.dumps(data).encode() if data is not None else None)
        except Problem as exc:
            self.assertEqual(status, exc.status, str(exc))
            return
        self.assertEqual(status, 200, path)
        return result

    def login(self, username, password):
        return self.api("session", dict(username=username, password=password), token="none")["token"]

    def change(self, token, old, new):
        self.api("password", dict(oldPassword=old, newPassword=new), token)

    def user(self, name, *roles, team="data"):
        password = secrets.token_urlsafe(18)
        self.api("admin/users", dict(username=name, name=name, team=team,
                                    roles=roles, password=password, mustChangePassword=False))
        return self.login(name, password)

    def setup_team(self):
        self.biz = self.user("business", BUSINESS)
        self.dev = self.user("delivery", DELIVERY)
        self.lead = self.user("manager", MANAGER)
        self.project = dict(id="fin", name="财务", team="data", manager="manager", owner="delivery")
        self.api("admin/projects", self.project)

    def create(self, **extra):
        payload = dict(title="测试", description="说明", project="fin")
        return self.api("requests", {**payload, **extra}, self.biz)["id"]

    def test_production_bootstrap_credentials_and_admin_conflicts(self):
        from flowdesk.bootstrap import initialize
        initialize()
        state = self.api("state")
        self.assertEqual([u["id"] for u in state["users"]], ["admin"])
        self.assertFalse(state["projects"] or state["requests"])
        self.api("session", dict(username="admin", password=self.initial), status=401)
        self.api("admin/backup", {}, status=404)
        settings = self.api("admin/settings")["settings"]
        response = self.api("admin/settings", settings)
        self.assertGreater(response["settings"]["version"], settings["version"])
        self.api("admin/settings", settings, status=409)
        self.api("admin/settings", dict(response["settings"], externalUploads=True), status=400)
        self.setup_team()
        project = self.api("admin/overview")["projects"][0]
        self.api("admin/projects", dict(project, name="财务更新"))
        self.api("admin/projects", project, status=409)
        self.assertEqual(self.api("admin/overview")["projects"][0]["name"], "财务更新")
        self.api("admin/users/reset-password", dict(id="business", version=1, password=self.initial))
        self.api("state", token=self.biz, status=401)
        token = self.login("business", self.initial)
        state = self.api("state", token=token)
        self.assertTrue(state["mustChangePassword"])
        self.assertEqual((len(state["users"]), len(state["projects"])), (1, 0))
        self.api("requests", {}, token, 403)
        self.change(token, self.initial, self.new_password)
        self.assertTrue(self.api("state", token=token)["canCreate"])

    def test_concurrent_creation_edit_files_and_baselines(self):
        self.setup_team()
        payload = dict(clientRequestId="one", files=[dict(name="test.txt", content=base64.b64encode(b"ok").decode())])
        with ThreadPoolExecutor(5) as pool:
            ids = list(pool.map(lambda _: self.create(**payload), range(5)))
        self.assertEqual(set(ids), {"REQ-1001"})
        self.api("requests", dict(title="不同", clientRequestId="one"), self.biz, 409)
        state = self.api("state", token=self.dev)
        same = self.api("state", token=self.dev, query={"since": str(state["revision"])})
        self.assertTrue(same["unchanged"])
        self.assertNotIn("requests", same)
        record = state["requests"][0]
        path = "requests/" + record["id"]
        fid = record["attachments"][0]["id"]
        self.assertEqual(self.api("files/" + fid, token=self.dev)[0], b"ok")
        self.api("files/" + fid, token=self.admin, status=404)
        self.api("admin/projects/delete", dict(id="fin", version=1, force=True), status=409)

        def compete(i):
            try:
                data = dict(cmd="take", acceptance="对账", version=1)
                if i:
                    data = dict(cmd="assign", owner="delivery", version=1)
                dispatch(self.connect, "/api/" + path, {
                    "Authorization": "Bearer " + (self.lead if i else self.dev),
                    "Content-Type": "application/json",
                }, body=json.dumps(data).encode())
                return 200
            except Problem as exc:
                return exc.status

        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(compete, (0, 1))), [200, 409])
        self.api(path, dict(cmd="plan", due="2027-12-31", version=2, acceptance="对账"), self.lead)
        scope = self.api("state", token=self.lead)["projects"][0]["scopeVersion"]
        self.api("admin/projects", dict(self.project, id="other"))
        self.create(project="other")
        snap = dict(project="fin", scopeVersion=scope, name="一期")
        self.assertEqual(self.api("baselines", snap, self.lead)["id"], "BL-001")
        self.api("baselines", snap, self.lead, 409)
        self.api(path + "/comments", dict(text="复核", files=payload["files"]), self.biz)
        with self.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) AS n FROM files").fetchone()["n"], 2)

    def test_transfer_rolls_back_and_checks_active_owner(self):
        self.setup_team()
        replacement = self.user("backup", DELIVERY, team="backup")
        rid = self.create()
        path = "requests/" + rid
        self.api(path, dict(cmd="claim", version=1), self.dev)
        handover = dict(fromUser="delivery", toUser="backup", deactivate=True, version=1)
        self.api("admin/users/handover", handover, status=409)
        self.assertEqual(self.api("state", token=self.lead)["requests"][0]["owner"], "delivery")
        self.api("admin/projects", dict(self.project, version=1, owner="backup"))
        self.api("admin/users/handover", dict(handover, version=99), status=409)
        self.api("admin/users/handover", handover)
        self.api("state", token=self.dev, status=401)
        self.assertEqual(self.api("state", token=replacement)["requests"][0]["owner"], "backup")
        self.api(path, dict(cmd="assign", owner="delivery", version=3), self.lead, 400)
        with self.connect() as db:
            db.execute("UPDATE users SET active=0 WHERE id='backup'")
        self.api(path, dict(cmd="plan", acceptance="测试", due="2027-12-31", version=3), self.lead, 400)

    def test_related_visibility_normalized_and_throttling(self):
        self.setup_team()
        other = self.user("other", MANAGER, team="other")
        self.api("admin/projects", dict(self.project, id="secret", manager="other"))
        source = self.create()
        hidden = self.create(project="secret")
        self.assertEqual(self.api("state", token=other)["requests"][0]["id"], hidden)
        self.api("requests/" + source, dict(cmd="link", version=1, related=" " + hidden + " "), self.lead, 404)
        for i in range(5):
            self.api("session", dict(username="other", password="bad"), status=429 if i == 4 else 401)
