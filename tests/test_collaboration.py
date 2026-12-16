"""三种协作方式通过正式 dispatch、登录会话和独立 PostgreSQL 事务运行。"""

import json
import os
import secrets
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from threading import Barrier
from unittest.mock import patch

from flowdesk.domain.access import BUSINESS, DELIVERY, MANAGER
from flowdesk.domain.records import ZONE
from flowdesk.domain.workflow import Problem
from flowdesk.service import dispatch


@unittest.skipUnless(os.getenv("FLOWDESK_TEST_DSN"), "需要显式指定专用 PostgreSQL 测试库")
class CollaborationTest(unittest.TestCase):
    def setUp(self):
        import psycopg
        from psycopg import sql
        from psycopg.conninfo import make_conninfo
        from flowdesk.bootstrap import initialize
        from flowdesk.database import connect

        # 每例独立 schema，业务连接不将 public 放入 search_path。
        dsn = os.environ["FLOWDESK_TEST_DSN"]
        name = "collab_" + secrets.token_hex(10)
        schema = sql.Identifier(name)
        root = psycopg.connect(dsn, autocommit=True)
        self.addCleanup(root.close)
        root.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
        self.addCleanup(root.execute, sql.SQL("DROP SCHEMA {} CASCADE").format(schema))
        secret = secrets.token_urlsafe(20)
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        password = Path(temp.name) / "admin_password"
        password.write_text(secret, encoding="utf-8")
        env = patch.dict(os.environ, {
            "DATABASE_URL": make_conninfo(dsn, options="-csearch_path=" + name),
            "FLOWDESK_ADMIN_PASSWORD_FILE": str(password),
        })
        env.start()
        self.addCleanup(env.stop)
        self.connect = connect
        initialize()
        self.tokens = {"anonymous": ""}
        self.login("admin", secret)
        self.call("admin", "password", dict(oldPassword=secret, newPassword=secrets.token_urlsafe(20)))
        self.user("biz", BUSINESS)
        self.user("dev", DELIVERY)
        self.user("second", DELIVERY, team="跨组成员")
        self.due = (datetime.now(ZONE).date() + timedelta(days=5)).isoformat()

    def call(self, who, path, payload=None):
        headers = {"Authorization": "Bearer " + self.tokens[who], "Content-Type": "application/json"}
        body = json.dumps(payload).encode() if payload is not None else None
        return dispatch(self.connect, "/api/" + path, headers, body=body)

    def denied(self, code, who, path, payload):
        with self.assertRaises(Problem) as failure:
            self.call(who, path, payload)
        self.assertEqual(failure.exception.status, code, str(failure.exception))

    def login(self, who, password):
        data = dict(username=who, password=password)
        self.tokens[who] = self.call("anonymous", "session", data)["token"]

    def user(self, who, *roles, team="开发组"):
        password = secrets.token_urlsafe(20)
        self.call("admin", "admin/users", dict(
            name=who, username=who, roles=roles, team=team, password=password, mustChangePassword=False,
        ))
        self.login(who, password)

    def publish(self, mode, **extra):
        payload = dict(id="qa", name="质检工具", mode=mode, owner="dev", team="开发组",
                       members=["dev", "second"], manager="lead" if mode == "managed" else "",
                       hours=24, transferHours=24, proxy="", proxyUntil="")
        payload.update(extra)
        self.call("admin", "admin/projects", payload)
        project = self.call("admin", "admin/overview")["projects"][0]
        self.assertEqual(project["mode"], mode)
        self.assertEqual(project["manager"], payload["manager"])
        self.assertEqual(project["version"], payload.get("version", 0) + 1)
        return project

    def payload(self, **extra):
        return dict(dict(project="qa", title="复核人", description="增加复核人", originalExpectation="显示复核人",
                         wanted=self.due, policyVersion=1, preferred="dev"), **extra)

    def read(self, rid, who="biz"):
        values = [r for r in self.call(who, "state")["requests"] if r["id"] == rid]
        self.assertEqual(len(values), 1, (who, rid))
        return values[0]

    def command(self, who, rid, cmd, **extra):
        before = self.read(rid, who)
        self.assertIn(cmd, before["actions"], (who, before["status"]))
        self.call(who, "requests/" + rid, dict(cmd=cmd, version=before["version"], **extra))
        after = self.read(rid)
        self.assertEqual(after["version"], before["version"] + 1)
        return after

    def check_state(self, row, phase, state, action=None, actor=None):
        view = row["presentation"]
        self.assertEqual((view["phase"], view["state"]), (phase, state))
        self.assertTrue(view["title"] and row["nextStep"]["label"])
        for flag in view["flags"]:
            self.assertTrue(flag["label"] and flag["tone"])
        if action is not None:
            self.assertEqual(row["nextStep"]["action"], action)
        if actor is not None:
            self.assertEqual(row["nextStep"]["actor"], actor)
        return {flag["key"] for flag in view["flags"]}

    def test_direct_assignment_confirmation_and_signed_rounds(self):
        self.publish("direct")
        self.denied(400, "biz", "requests", self.payload(preferred=""))
        # 伪造模板字段不能把指定开发者的直派单改成其他流程或改派。
        data = self.payload(clientRequestId="same-submit", mode="pool", owner="second", hours=720)
        rid = self.call("biz", "requests", data)["id"]
        self.assertEqual(self.call("biz", "requests", data), dict(id=rid, replayed=True))
        self.denied(409, "biz", "requests", dict(data, title="同一标识不同内容"))
        self.assertEqual(len(self.call("biz", "state")["requests"]), 1)
        row = self.read(rid)
        self.assertEqual((row["mode"], row["policyVersion"], row["owner"]), ("direct", 1, "dev"))
        self.assertEqual(row["hours"], 24)
        self.check_state(row, 0, "待接单", "claim", "dev")
        self.assertNotIn("claim", self.read(rid, "second")["actions"])
        self.denied(403, "second", "requests/" + rid, dict(cmd="claim", version=row["version"]))
        row = self.command("dev", rid, "decline", note="排期冲突")
        self.check_state(row, 0, "待重新指定", "assign", "biz")
        row = self.command("biz", rid, "assign", owner="second", note="转给跨组成员")
        self.command("second", rid, "claim")
        self.denied(409, "second", "requests/" + rid, dict(cmd="claim", version=row["version"]))
        self.check_state(self.command("second", rid, "ask", note="需要示例"), 1, "待补充")
        self.command("biz", rid, "supplement", note="示例已补充")
        row = self.command("second", rid, "assess", acceptance="显示姓名和工号", due=self.due)
        self.check_state(row, 1, "待业务确认", "confirm_terms", "biz")
        self.denied(403, "second", "requests/" + rid, dict(cmd="start", version=row["version"]))
        self.check_state(self.command("biz", rid, "confirm_terms"), 2, "已排期", "start", "second")
        self.command("second", rid, "start")
        row = self.command("second", rid, "deliver", note="首轮交付")
        self.check_state(row, 4, "待验收", "accept", "biz")
        self.denied(403, "second", "requests/" + rid, dict(cmd="accept", version=row["version"]))
        row = self.command("biz", rid, "return", note="缺少工号")
        self.assertIn("returned", self.check_state(row, 3, "已退回"))
        self.command("second", rid, "deliver", note="已补工号")
        row = self.command("biz", rid, "accept", note="符合条件")
        self.assertEqual(self.check_state(row, 5, "已完成"), set())
        first, final = row["rounds"]
        self.assertEqual((first["who"], first["text"], final["who"], final["text"]),
                         ("second", "首轮交付", "second", "已补工号"))
        for receipt, decision, text in [(first, False, "缺少工号"), (final, True, "符合条件")]:
            result = receipt["result"]
            self.assertEqual((result["who"], result["pass"], result["text"]), ("biz", decision, text))
            self.assertTrue(receipt["at"] and result["at"])

    def test_pool_membership_concurrent_claim_release_and_change(self):
        self.user("outsider", DELIVERY)
        self.publish("pool")
        rid = self.call("biz", "requests", self.payload())["id"]
        row = self.read(rid)
        self.check_state(row, 0, "待认领", "claim", "")
        self.assertEqual((row["owner"], row["preferred"]), ("", "dev"))
        self.assertEqual(self.call("outsider", "state")["requests"], [])
        claim = dict(cmd="claim", version=row["version"])
        self.denied(404, "outsider", "requests/" + rid, claim)
        for who in ("dev", "second"):
            self.assertIn("claim", self.read(rid, who)["actions"])
        barrier = Barrier(2, timeout=10)

        def compete(who):
            barrier.wait()
            try:
                self.call(who, "requests/" + rid, claim)
            except Problem as exc:
                return who, exc.status
            return who, 200

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = dict(pool.map(compete, ["dev", "second"]))
        self.assertEqual(sorted(results.values()), [200, 409])
        winner, other = sorted(results, key=results.get)
        claimed = self.read(rid)
        self.assertEqual((claimed["version"], claimed["owner"]), (row["version"] + 1, winner))
        self.assertEqual(len(claimed["events"]), len(row["events"]) + 1)
        self.assertNotIn("claim", self.read(rid, other)["actions"])
        self.check_state(self.command(winner, rid, "release", note="退回队列"), 0, "待认领")
        self.command(other, rid, "claim")
        self.command(other, rid, "assess", acceptance="显示复核人", due=self.due)
        self.assertNotIn("release", self.read(rid, other)["actions"])
        self.command(other, rid, "start")
        self.command("biz", rid, "request_change", proposal="增加工号", reason="同名", acceptance="含工号")
        self.assertNotIn("deliver", self.read(rid, other)["actions"])
        self.command(other, rid, "impact", item=1, impact="可按期完成", due=self.due)
        row = self.command("biz", rid, "decide", item=1, decision="本期增加", note="同意")
        self.assertEqual(row["acceptance"], "含工号")
        self.command(other, rid, "deliver", note="按新约定交付")
        self.check_state(self.command("biz", rid, "accept"), 5, "已完成")

    def test_managed_change_requires_business_consent_and_does_not_fake_a_return(self):
        self.user("lead", MANAGER)
        self.publish("managed")
        rid = self.call("biz", "requests", self.payload())["id"]
        self.check_state(self.read(rid), 0, "待派单", "assign", "lead")
        self.assertNotIn("claim", self.read(rid, "dev")["actions"])
        row = self.command("lead", rid, "assign", owner="second")
        self.assertEqual((row["owner"], row["preferred"]), ("second", "dev"))
        self.command("second", rid, "claim")
        row = self.command("second", rid, "assess", acceptance="显示复核人", due=self.due)
        self.check_state(row, 1, "待排期", "plan", "lead")
        self.command("lead", rid, "plan")
        self.command("second", rid, "start")
        self.command("second", rid, "deliver", note="第一版")
        self.command("biz", rid, "request_change", proposal="增加姓名", reason="核对", acceptance="含姓名")
        row = self.command("second", rid, "impact", item=1, impact="需重交", due=self.due)
        self.assertIn("change", self.check_state(row, 4, "待验收", "consent", "biz"))
        self.assertNotIn("accept", self.read(rid)["actions"])
        decision = dict(item=1, decision="本期增加", note="变更验收条件")
        self.denied(403, "lead", "requests/" + rid, dict(cmd="decide", version=row["version"], **decision))
        self.command("biz", rid, "consent", item=1, choice="同意调整", note="范围已核对")
        row = self.command("lead", rid, "decide", **decision)
        self.assertEqual(self.check_state(row, 3, "开发中"), {"rework"})
        self.assertTrue(row["rounds"][0]["result"]["changed"])
        self.command("second", rid, "deliver", note="第二版")
        self.check_state(self.command("biz", rid, "accept"), 5, "已完成")

    def test_publication_preserves_inflight_policy_and_rejects_stale_forms(self):
        self.user("lead", MANAGER)
        first = self.publish("managed")
        old = self.call("biz", "requests", self.payload())["id"]
        self.denied(409, "admin", "admin/projects", dict(first, mode="pool", manager=""))
        self.denied(400, "admin", "admin/projects", dict(first, members=["dev", "dev"]))
        current = self.publish("pool", version=1, manager="lead", hours=48)
        self.assertEqual([(v["version"], v["mode"]) for v in current["history"]],
                         [(1, "managed"), (2, "pool")])
        self.denied(409, "admin", "admin/projects", first)
        self.denied(409, "biz", "requests", self.payload())
        new = self.call("biz", "requests", self.payload(policyVersion=2))["id"]
        for rid, contract in [(old, ("managed", 1, 24)), (new, ("pool", 2, 48))]:
            row = self.read(rid)
            self.assertEqual((row["mode"], row["policyVersion"], row["hours"]), contract)
        self.check_state(self.read(old), 0, "待派单", "assign", "lead")
        self.check_state(self.read(new), 0, "待认领", "claim", "")
        self.command("lead", old, "assign", owner="second")
        self.command("second", old, "claim")
        self.command("dev", new, "claim")
        before_removal = self.call("admin", "admin/overview")["projects"][0]
        self.denied(409, "admin", "admin/projects", dict(before_removal, members=["dev"]))
        self.assertEqual(self.call("admin", "admin/overview")["projects"][0], before_removal)

    def test_dual_role_cannot_delegate_to_self(self):
        self.user("dual", BUSINESS, DELIVERY)
        self.publish("direct", members=["dual", "dev"])
        self.denied(400, "dual", "requests", self.payload(preferred="dual"))
        self.denied(400, "dual", "requests", self.payload(preferred="second"))
        self.assertFalse(self.call("dual", "state")["requests"])
        rid = self.call("dual", "requests", self.payload())["id"]
        self.assertNotIn("claim", self.read(rid, "dual")["actions"])
        self.denied(403, "dual", "requests/" + rid, dict(cmd="claim", version=1))

    def test_next_period_conversion_is_atomic_and_uses_current_policy(self):
        self.publish("direct")
        rid = self.call("biz", "requests", self.payload())["id"]
        self.command("dev", rid, "take", acceptance="显示复核人", due=self.due, begin=True)
        self.command("biz", rid, "request_change", proposal="导出复核记录", reason="追溯", acceptance="含工号")
        self.command("dev", rid, "impact", item=1, impact="本期无法完成", due=self.due)
        old = self.command("biz", rid, "decide", item=1, decision="放到下期", note="不改变本期约定")
        self.assertIn("convert", old["actions"])
        self.publish("pool", version=1)
        path = "requests/" + rid
        convert = dict(cmd="convert", version=old["version"], item=1, preferred="second", policyVersion=2)
        self.denied(403, "dev", path, convert)
        self.denied(409, "biz", path, dict(convert, policyVersion=1))
        self.assertEqual(self.read(rid), old)
        self.assertEqual(len(self.call("biz", "state")["requests"]), 1)
        new_id = self.call("biz", path, convert)["nextId"]
        self.denied(409, "biz", path, convert)
        self.assertEqual(len(self.call("biz", "state")["requests"]), 2)
        source, new = self.read(rid), self.read(new_id)
        self.assertNotIn("convert", source["actions"])
        self.assertEqual(source["changes"][0]["nextId"], new_id)
        self.assertEqual((source["mode"], source["acceptance"]), ("direct", "显示复核人"))
        self.assertEqual(new["origin"], dict(id=rid, change=1))
        self.assertEqual((new["mode"], new["policyVersion"], new["preferred"]), ("pool", 2, "second"))
        self.assertEqual(new["originalExpectation"], "含工号")
        self.check_state(new, 0, "待认领", "claim", "")

    def test_emergency_recovery_requires_receipt_and_preserves_original_delivery(self):
        self.publish("direct", owner="second")
        rid = self.call("biz", "requests", self.payload())["id"]
        self.command("dev", rid, "take", acceptance="显示复核人", due=self.due, begin=True)
        submitted = self.command("dev", rid, "deliver", note="张贴复核记录")
        suspend = dict(id="dev", version=1, reason="内部停用原因")
        self.denied(403, "biz", "admin/users/suspend", suspend)
        self.call("admin", "admin/users/suspend", suspend)
        self.denied(401, "dev", "state", None)
        blocked = self.read(rid)
        self.assertNotIn(suspend["reason"], str(blocked))
        self.assertIn("blocked", self.check_state(blocked, 4, "待恢复办理人", "", ""))
        self.assertNotIn("accept", blocked["actions"])
        self.denied(403, "biz", "requests/" + rid, dict(cmd="accept", version=blocked["version"]))
        recover = dict(id="dev", request=rid, version=blocked["version"], toUser="second")
        self.denied(409, "admin", "admin/users/recover", dict(recover, version=submitted["version"]))
        self.call("admin", "admin/users/recover", recover)
        pending = self.read(rid)
        self.assertIn("transfer", self.check_state(pending, 4, "待接手", "receive", "second"))
        self.assertEqual(pending["owner"], "dev")
        self.assertNotIn("accept", pending["actions"])
        restored = self.command("second", rid, "receive")
        self.assertEqual(restored["owner"], "second")
        self.assertEqual(restored["rounds"], submitted["rounds"])
        self.check_state(restored, 4, "待验收", "accept", "biz")
        final = self.command("biz", rid, "accept")
        self.check_state(final, 5, "已完成", "", "")
        self.assertEqual(final["rounds"][0]["who"], "dev")
