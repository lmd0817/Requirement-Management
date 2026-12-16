"""Exercise the public HTTP entry points against an isolated workspace."""

import base64
import json
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from flowdesk.demo import DEMO_ACCOUNTS
from flowdesk.security import session_key
from flowdesk.demo import PROJECT
from contextlib import contextmanager
from flowdesk.legacy import Handler, initialize, connect
from contextlib import closing


class QuietHandler(Handler):
    def log_message(self, *args):
        pass


class WorkflowTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        path = Path(self.tmp.name) / "test.sqlite"
        initialize(path)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        self.server.db = path
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_port}/api/"
        self.tokens = {}
        for actor in ("lin", "chen", "su", "zhou", "lu"):
            name, password = DEMO_ACCOUNTS[actor]
            self.tokens[actor] = self.call(
                "session", dict(username=name, password=password)
            )[1]["token"]

    def tearDown(self):
        self.server.shutdown()
        self.thread.join()
        self.server.server_close()
        self.tmp.cleanup()

    def call(self, path, body=None, actor=""):
        req = Request(
            self.url + path,
            data=None if body is None else json.dumps(body).encode(),
            headers={
                "Content-Type": "application/json",
                "Authorization": "Bearer " + self.tokens.get(actor, ""),
            },
        )
        try:
            with urlopen(req, timeout=5) as resp:
                content = resp.read()
                return resp.status, (
                    json.loads(content)
                    if "json" in resp.headers.get("Content-Type", "")
                    else content
                )
        except HTTPError as exc:
            return exc.code, json.load(exc)

    def state(self, actor="lin"):
        return self.call("state", actor=actor)[1]

    def get(self, rid, actor="lin"):
        return next(r for r in self.state(actor)["requests"] if r["id"] == rid)

    def cmd(self, rid, actor, cmd, status=200, **kwargs):
        r = self.get(rid)
        code, body = self.call(
            "requests/" + rid, dict(cmd=cmd, version=r["version"], **kwargs), actor
        )
        self.assertEqual(code, status, body)
        return self.get(rid, actor) if status == 200 else r

    def create(self):
        code, body = self.call(
            "requests",
            dict(
                title="财务测试需求",
                project="finance",
                description="按门店对账",
                acceptance="总额一致",
                wanted="2027-01-30",
            ),
            "su",
        )
        self.assertEqual(code, 200, body)
        return body["id"]

    def test_delivery_change_baseline_and_return(self):
        rid = self.create()
        self.cmd(rid, "zhou", "claim", 404)
        self.cmd(rid, "chen", "claim")
        self.cmd(rid, "chen", "ask", note="请提供样例")
        blob = {"name": "示例.txt", "content": base64.b64encode(b"demo").decode()}
        r = self.cmd(rid, "su", "supplement", note="门店样例已附上", file=blob)
        self.assertEqual(
            self.call("files/" + r["attachments"][0]["id"], actor="chen"),
            (200, b"demo"),
        )
        self.cmd(
            rid, "chen", "assess", note="核对样例确认可行", acceptance="门店合计一致"
        )
        self.cmd(rid, "su", "plan", 403, due="2027-01-29", acceptance="门店合计一致")
        self.cmd(rid, "lin", "plan", due="2027-01-29", acceptance="门店合计一致")
        base = dict(
            project="finance", name="本期范围", revision=self.state()["revision"]
        )
        self.assertEqual(self.call("baselines", base, "su")[0], 403)
        code, b = self.call("baselines", base, "lin")
        self.assertEqual(code, 200)
        self.assertEqual(self.call("baselines", base, "lin")[0], 409)
        self.cmd(rid, "chen", "start")
        self.cmd(rid, "chen", "add_task", title="核对导出", owner="zhou")
        self.assertEqual(self.get(rid, "su")["tasks"], [])
        self.cmd(rid, "chen", "deliver", 400, note="交付")
        self.cmd(rid, "zhou", "task", item=1)
        self.cmd(
            rid,
            "su",
            "request_change",
            reason="区域需要核对",
            proposal="增加区域",
            acceptance="门店和区域均一致",
        )
        self.cmd(rid, "chen", "deliver", 400, note="交付")
        self.cmd(rid, "chen", "impact", item=1, impact="增加两天", due="2027-01-31")
        r = self.cmd(
            rid, "lin", "decide", item=1, decision="本期增加", note="同意增加核对范围"
        )
        self.assertEqual(
            (r["status"], r["due"], r["acceptance"]),
            ("开发中", "2027-01-31", "门店和区域均一致"),
        )
        snapshot = next(x for x in self.state()["baselines"] if x["id"] == b["id"])
        original = next(i for i in snapshot["items"] if i["id"] == rid)
        self.assertEqual(
            (original["due"], original["acceptance"]), ("2027-01-29", "门店合计一致")
        )
        self.cmd(rid, "chen", "deliver", note="请核对")
        self.cmd(rid, "lu", "accept", 404)
        self.cmd(rid, "su", "return", note="区域小计有误")
        self.cmd(rid, "chen", "deliver", note="已修正区域合计")
        self.assertEqual(self.cmd(rid, "su", "accept")["status"], "已完成")
        self.assertEqual(
            self.cmd(rid, "lin", "scope", note="移交下一期")["scope"], False
        )

    def test_concurrent_assignment_and_links(self):
        rid = self.create()
        version = self.get(rid)["version"]
        barrier = threading.Barrier(2)

        def assign(owner):
            barrier.wait(timeout=5)
            return self.call(
                "requests/" + rid,
                dict(version=version, cmd="assign", owner=owner),
                "lin",
            )[0]

        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(assign, ("chen", "zhou"))), [200, 409])
        r = self.get(rid)
        self.assertEqual(r["version"], version + 1)
        self.assertEqual(len(r["events"]), 2)
        other = self.create()
        self.cmd(rid, "lin", "link", related=other)
        self.cmd(other, "lin", "link", 400, related=rid)
        self.assertEqual(self.call("state")[0], 401)

    def test_role_workspaces_shortened_handoffs(self):
        code, result = self.call("requests", {
            "title": "导出报表", "project": "finance", "description": "月底需要核对金额"
        }, "su")
        self.assertEqual(code, 200, result)
        rid = result["id"]
        self.assertEqual(self.get(rid)["acceptance"], "")
        self.cmd(rid, "zhou", "take", 404, acceptance="金额一致")
        self.cmd(rid, "su", "take", 403, acceptance="金额一致")
        self.cmd(rid, "chen", "take", 400, acceptance=" ")
        self.assertEqual(self.get(rid)["version"], 1)
        self.assertNotIn("arrange", self.get(rid, "chen")["actions"])
        taken = self.cmd(rid, "chen", "take", acceptance="金额一致")
        self.assertEqual((taken["owner"], taken["reviewed"], taken["status"]), ("chen", True, "评估中"))
        self.assertIn("等待项目负责人排期", taken["events"][-1]["text"])
        self.assertNotIn("take", taken["actions"])
        self.cmd(rid, "lin", "plan", due="2027-01-01", acceptance=taken["acceptance"])
        self.cmd(rid, "chen", "start")
        self.cmd(rid, "chen", "deliver", note="导出结果与月结表一致")
        self.assertEqual(self.cmd(rid, "su", "accept")["status"], "已完成")

    @contextmanager
    def different_manager(self):
        with closing(connect(self.server.db)) as db, db:
            db.execute("UPDATE projects SET manager='other' WHERE id='finance'")
        try:
            yield
        finally:
            with closing(connect(self.server.db)) as db, db:
                db.execute("UPDATE projects SET manager='lin' WHERE id='finance'")

    def test_assign_and_schedule_is_scoped_and_atomic(self):
        rid = self.create()
        values = {"owner":"chen", "due":"2027-01-01", "acceptance":"金额一致"}
        self.cmd(rid, "su", "arrange", 403, **values)
        self.cmd(rid, "chen", "arrange", 403, **values)
        with self.different_manager():
            self.assertEqual(self.call("requests/" + rid, dict(cmd="arrange",version=1,**values), "lin")[0], 404)
        for invalid in ({"owner":"su"}, {"due":"invalid"}, {"acceptance":""}):
            self.cmd(rid, "lin", "arrange", 400, **{**values, **invalid})
        first = self.get(rid)
        self.assertEqual((first["owner"], first["version"], first["scope"]), ("", 1, False))
        arranged = self.cmd(rid, "lin", "arrange", **values)
        self.assertEqual((arranged["owner"], arranged["status"], arranged["due"], arranged["scope"]), ("chen", "已排期", values["due"], True))
        self.assertEqual(len(arranged["events"]), 2)
        self.assertIn("陈思远", arranged["events"][-1]["text"])
        self.assertNotIn("arrange", arranged["actions"])

    def test_legacy_migration_preserves_records_and_invalidates_old_sessions(self):
        path = Path(self.tmp.name) / "legacy.sqlite"
        with closing(connect(path)) as db, db:
            db.execute(
                "CREATE TABLE sessions (token TEXT PRIMARY KEY, actor TEXT NOT NULL)"
            )
            db.execute("INSERT INTO sessions VALUES('previous-demo-token','lin')")
            db.execute("CREATE TABLE requests (id TEXT PRIMARY KEY,body TEXT NOT NULL)")
            db.execute("INSERT INTO requests VALUES ('existing','original')")
        initialize(path)
        with closing(connect(path)) as db, db:
            self.assertEqual(
                db.execute("SELECT body FROM requests").fetchone()[0], "original"
            )
            self.assertEqual(
                db.execute("SELECT expires_at FROM sessions").fetchone()[0], 0
            )
            verifier = db.execute(
                "SELECT verifier FROM accounts WHERE actor='lin'"
            ).fetchone()[0]
        initialize(path)
        with closing(connect(path)) as db:
            self.assertEqual(
                db.execute(
                    "SELECT verifier FROM accounts WHERE actor='lin'"
                ).fetchone()[0],
                verifier,
            )

    def test_credentials_revocation_and_expiry(self):
        for payload in (
            {},
            {"actor": "lin"},
            {"username": "project", "password": "wrong"},
        ):
            self.assertEqual(self.call("session", payload)[0], 401)
        self.assertEqual(self.call("logout", {}, "su")[0], 200)
        self.assertEqual(self.call("state", actor="su")[0], 401)
        self.assertEqual(self.call("state", actor="chen")[0], 200)
        with closing(connect(self.server.db)) as db, db:
            db.execute(
                "UPDATE sessions SET expires_at=0 WHERE token=?",
                (session_key(self.tokens["chen"]),),
            )
        self.assertEqual(self.call("state", actor="chen")[0], 401)

    def test_scopes_attachments_and_baselines(self):
        biz = self.state("su")
        delivery = self.state("chen")
        self.assertTrue(biz["requests"])
        self.assertTrue(
            all(r["author"] == "su" and not r["tasks"] for r in biz["requests"])
        )
        self.assertFalse(biz["baselines"])
        self.assertFalse(delivery["baselines"])
        self.assertTrue(
            all(
                PROJECT[r["project"]]["team"] == "数据产品组"
                or r["owner"] == "chen"
                or r["author"] == "chen"
                or any(t["owner"] == "chen" for t in r["tasks"])
                for r in delivery["requests"]
            )
        )
        self.assertGreater(len(self.state()["requests"]), len(delivery["requests"]))
        self.assertEqual(self.call("requests", {}, "chen")[0], 403)
        rid = self.create()
        self.cmd(rid, "chen", "claim")
        self.cmd(rid, "chen", "ask", note="样例")
        r = self.cmd(
            rid,
            "su",
            "supplement",
            note="已补充",
            file={"name": "样例.txt", "content": "YWJj"},
        )
        fid = r["attachments"][0]["id"]
        self.assertEqual(self.call("files/" + fid, actor="lu")[0], 404)
        self.assertEqual(self.call("files/" + fid, actor="chen"), (200, b"abc"))
        with self.different_manager():
            self.assertFalse(
                any(r["project"] == "finance" for r in self.state()["requests"])
            )
            self.assertFalse(
                any(b["project"] == "finance" for b in self.state()["baselines"])
            )
            self.assertEqual(
                self.call("baselines", dict(project="finance", name="范围"), "lin")[0],
                403,
            )
            self.assertEqual(
                self.call(
                    "requests/" + rid,
                    dict(cmd="assign", version=r["version"], owner="chen"),
                    "lin",
                )[0],
                404,
            )

    def test_private_related_request_and_collaborator(self):
        rid = self.create()
        self.cmd(rid, "lin", "link", related="REQ-1047")
        own = self.get(rid, "su")
        self.assertFalse(own["related"])
        self.assertIn("status", own["relatedProgress"])
        self.assertNotIn("REQ-1047", json.dumps(own, ensure_ascii=False))
        self.cmd(rid, "chen", "claim")
        self.cmd(rid, "lin", "plan", due="2027-01-29", acceptance="门店合计一致")
        self.cmd(rid, "chen", "add_task", owner="zhou", title="协作核对")
        self.assertIn("task", self.get(rid, "zhou")["actions"])
        self.assertNotIn("deliver", self.get(rid, "zhou")["actions"])

    def test_deferred_change_preserves_commitment(self):
        rid = "REQ-1048"
        original = self.get(rid)
        self.cmd(
            rid,
            "su",
            "request_change",
            proposal="增加币种",
            reason="按币种核对",
            acceptance="币种一致",
        )
        self.cmd(rid, "chen", "impact", item=2, impact="增加三天", due="2027-02-01")
        r = self.cmd(
            rid, "lin", "decide", item=2, decision="放到下期", note="不影响本期月结"
        )
        self.assertEqual(
            (r["due"], r["acceptance"]), (original["due"], original["acceptance"])
        )
        self.assertEqual(r["changes"][-1]["status"], "放到下期")

    def test_forecasts_and_original_expectation_across_roles(self):
        rid = self.create()
        self.cmd(rid, "chen", "take", acceptance="按店核对")
        self.cmd(rid, "lin", "plan", acceptance="门店合计一致", due="2027-01-29")
        code, base = self.call("baselines", {
            "project": "finance", "name": "验收范围", "revision": self.state()["revision"]
        }, "lin")
        self.assertEqual(code, 200)
        self.cmd(rid, "chen", "start")
        self.cmd(rid, "chen", "progress", note="核对门店样本", due="2027-02-01")
        self.cmd(rid, "chen", "progress", note="已复核两家门店")
        for actor in ("su", "chen", "lin"):
            self.assertEqual(self.state(actor)["workspaceVersion"], 3)
            record = self.get(rid, actor)
            self.assertEqual(record["originalExpectation"], "总额一致")
            self.assertEqual(record["acceptance"], "门店合计一致")
            self.assertEqual((record["due"], record["forecastDue"]), ("2027-01-29", "2027-02-01"))
            self.assertFalse(record["events"][-2]["scopeChanged"])
        baseline = next(b for b in self.state()["baselines"] if b["id"] == base["id"])
        item = next(i for i in baseline["items"] if i["id"] == rid)
        self.assertEqual(item["due"], record["due"])
        self.assertNotIn("forecastDue", item)
        revision = record["version"]
        self.cmd(rid, "chen", "progress", 400, note="错误日期", forecastDue="2027-99-12")
        self.assertEqual(self.get(rid)["version"], revision)
        cleared = self.cmd(rid, "chen", "progress", note="重新估期", forecastDue="")
        self.assertEqual((cleared["due"], cleared["forecastDue"]), ("2027-01-29", ""))

    def test_pending_change_blocks_only_conflicting_actions_and_keeps_snapshots(self):
        rid = self.create()
        self.cmd(rid, "lin", "arrange", owner="chen", acceptance="门店小计一致", due="2027-01-29")
        self.cmd(rid, "chen", "start")
        self.cmd(rid, "chen", "progress", note="门店样本晚到", forecastDue="2027-02-01")
        self.cmd(rid, "chen", "deliver", note="门店明细已交付，供核对")
        self.cmd(rid, "lin", "scope", note="转出本期范围")
        change = dict(proposal="增加区域合计", reason="按区对账", acceptance="门店与区域合计一致")
        self.cmd(rid, "su", "request_change", **change)
        for actor in ("su", "chen", "lin"):
            self.assertNotIn("request_change", self.get(rid, actor)["actions"])
        self.assertNotIn("accept", self.get(rid, "su")["actions"])
        self.assertIn("return", self.get(rid, "su")["actions"])
        self.cmd(rid, "su", "accept", 400)
        self.cmd(rid, "su", "request_change", 400, **change)
        self.cmd(rid, "lin", "impact", 403, item=1, impact="两天", due="2027-02-03")
        self.cmd(rid, "lin", "decide", 403, item=1, decision="本期增加", note="批准")
        self.cmd(rid, "lin", "scope", note="纳回本期验收")
        self.cmd(rid, "chen", "impact", item=1, impact="多两天", due="2027-02-03")
        done = self.cmd(rid, "lin", "decide", item=1, decision="本期增加", note="同意调整")
        revision = done["changes"][-1]
        self.assertFalse(revision["before"]["scope"])
        self.assertTrue(revision["decisionBefore"]["scope"])
        self.assertEqual(revision["decisionBefore"]["due"], "2027-01-29")
        self.assertEqual(revision["after"]["due"], "2027-02-03")
        self.assertLessEqual(revision["at"], revision["assessed"])
        self.assertLessEqual(revision["assessed"], revision["decided"])
        self.assertTrue(done["events"][-1]["scopeChanged"])
        self.assertEqual(done["status"], "开发中")
        self.assertEqual(done["forecastDue"], "")
        self.assertEqual(done["originalExpectation"], "总额一致")
        self.assertIn("deliver", self.get(rid, "chen")["actions"])

    def test_new_intake_and_unrecorded_legacy_expectations(self):
        code, result = self.call("requests", {
            "title": "月结", "project": "finance", "description": "按店核对",
            "originalExpectation": "直接生成门店明细"
        }, "su")
        self.assertEqual(code, 200)
        self.assertEqual(self.get(result["id"])["originalExpectation"], "直接生成门店明细")
        rid = "REQ-1048"
        with closing(connect(self.server.db)) as db, db:
            record = json.loads(db.execute("SELECT body FROM requests WHERE id=?", (rid,)).fetchone()[0])
            del record["originalExpectation"]
            del record["forecastDue"]
            db.execute("UPDATE requests SET body=? WHERE id=?", (json.dumps(record), rid))
        updated = self.cmd(rid, "chen", "progress", forecastDue="2027-02-01", note="补充最新进度")
        self.assertNotIn("originalExpectation", updated)
        self.assertEqual(updated["due"], record["due"])


if __name__ == "__main__":
    unittest.main()
