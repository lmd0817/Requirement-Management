"""状态契约和显示配置，数据库用例均运行在 test_postgres 的一次性 schema。"""
import unittest
from copy import deepcopy
from datetime import date, datetime, timedelta

import test_postgres
from flowdesk.domain.status import STATES, defaults, describe, validate
from flowdesk.domain.workflow import Problem

TODAY = date(2026, 12, 15)


class StatusTest(unittest.TestCase):
    def test_complete_state_matrix(self):
        cases = [
            ("已提交", {"mode": "direct", "owner": "dev"}, "待接单", 0),
            ("已提交", {"mode": "direct"}, "待重新指定", 0),
            ("已提交", {"mode": "managed"}, "待派单", 0),
            ("已提交", {"mode": "pool"}, "待认领", 0),
            ("评估中", {}, "评估中", 1),
            ("评估中", {"reviewed": True}, "待排期", 1),
            ("评估中", {"reviewed": True, "proposal": {"confirmed": False}}, "待业务确认", 1),
            ("待补充", {}, "待补充", 1),
            ("已排期", {}, "已排期", 2),
            ("开发中", {}, "开发中", 3),
            ("开发中", {"rounds": [{"result": {"pass": False}}]}, "已退回", 3),
            ("开发中", {"recovery": {"from": "dev"}}, "待恢复办理人", 3),
            ("开发中", {"transfer": {"to": "dev"}}, "待接手", 3),
            ("暂缓", {"pausedFrom": "开发中"}, "暂缓", 3),
            ("待验收", {}, "待验收", 4),
            ("已完成", {}, "已完成", 5),
            ("未采纳", {}, "未采纳", 1),
            ("未采纳", {"cancelled": True, "stoppedFrom": "已提交"}, "已撤销", 0),
            ("未采纳", {"cancelled": True, "stoppedFrom": "待验收"}, "已取消", 4),
        ]
        self.assertEqual({c[2] for c in cases}, set(STATES))
        for raw, fields, state, phase in cases:
            record = dict(status=raw, due="2026-12-14", **fields)
            before = deepcopy(record)
            view = describe(record, defaults(), TODAY)
            self.assertEqual((view["state"], view["phase"]), (state, phase))
            self.assertEqual(before, record)
            if view["ended"]:
                self.assertEqual(view["flags"], [])

    def test_flags_and_history(self):
        row = dict(status="开发中", due="2026-12-14", forecastDue="2026-12-20",
                   rounds=[{"result": {"pass": False}}], changes=[{"status": "待业务确认"}],
                   transfer={"to": "new"})
        prefs = validate({"nearDays": 3})

        def flags():
            return {f["key"] for f in describe(row, prefs, TODAY)["flags"]}

        self.assertEqual(flags(), {"overdue", "returned", "change", "transfer"})
        row.update(rounds=[{"result": {"changed": True}}], due="2026-12-18")
        self.assertEqual(flags(), {"forecast", "rework", "change", "transfer"})
        row.update(forecastDue="", changes=[], transfer=None, rounds=[])
        self.assertEqual(flags(), {"near"})
        row.update(events=[{"text": "验收退回 · 调整"}], note="开发最新进展")
        self.assertIn("returned", flags())
        row["events"].append({"text": "提交业务验收 · 重交"})
        self.assertNotIn("returned", flags())
        row.update(due="2026-12-19")
        self.assertFalse(flags())

    def test_intake_timeout_does_not_change_owner(self):
        row = dict(status="已提交", owner="dev", hours=3, created="2026-12-15T00:00:00+08:00")
        at = datetime.fromisoformat(row["created"]) + timedelta(hours=3)
        self.assertFalse(describe(row, defaults(), now=at - timedelta(seconds=1))["flags"])
        self.assertEqual(describe(row, defaults(), now=at)["flags"][0]["key"], "lateIntake")
        self.assertEqual(row["owner"], "dev")
        row["status"] = "评估中"
        self.assertFalse(describe(row, defaults(), now=at)["flags"])

    def test_validation(self):
        for value in [-1, 31, True, 1.5, "7"]:
            with self.assertRaises(Problem):
                validate(dict(nearDays=value))
        for value in ["开发中", "变更重交", "已归档", "验收通过", "已过审", "交接中", "逾期", "<x>"]:
            with self.assertRaises(Problem):
                validate(dict(aliases={"待接单": value}))
        for prefs in [dict(showDates="false"), dict(aliases={"已完成": "处理"}),
                      dict(aliases={"待派单": "确认中", "待认领": "确认中"}),
                      dict(phases=[{"tone": "red", "icon": "doc"}] * 6), {"role": "admin"}]:
            with self.assertRaises(Problem):
                validate(prefs)


@unittest.skipUnless(test_postgres.os.getenv("FLOWDESK_TEST_DSN"), "需要隔离 PostgreSQL")
class DisplayPersistenceTest(unittest.TestCase):
    setUp = test_postgres.ProductionTest.setUp
    api = test_postgres.ProductionTest.api
    login = test_postgres.ProductionTest.login
    change = test_postgres.ProductionTest.change
    user = test_postgres.ProductionTest.user
    setup_team = test_postgres.ProductionTest.setup_team
    create = test_postgres.ProductionTest.create

    def test_separate_versions_permissions_and_projection(self):
        self.setup_team()
        self.create()
        before = self.api("state", token=self.biz)
        common = self.api("admin/settings")["settings"]
        prefs = defaults()
        prefs.update(aliases={"待接单": "待确认接单"}, showDates=False, nearDays=3)
        data = {"version": before["display"]["version"], "prefs": prefs}
        self.api("admin/display", data, self.biz, 403)
        self.api("admin/display", dict(data, prefs={"nearDays": 100}), status=400)
        self.api("admin/display", data)
        self.api("admin/display", data, status=409)
        self.assertEqual(common, self.api("admin/settings")["settings"])
        for user in (self.biz, self.dev, self.lead):
            current = self.api("state", token=user, query={"since": str(before["revision"])})
            self.assertNotIn("webhookUrl", str(current["display"]))
            self.assertEqual(current["display"]["prefs"], prefs)
            row = current["requests"][0]
            self.assertEqual(row["presentation"]["label"], "待确认接单")
            self.assertEqual(row["status"], "已提交")
            self.assertEqual(row["version"], 1)
            query = {"since": str(current["revision"]), "clock": current["clock"]}
            self.assertTrue(self.api("state", token=user, query=query)["unchanged"])
            self.assertIn("requests", self.api("state", token=user, query=dict(query, clock="yesterday")))
        self.api("admin/display", dict(version=current["display"]["version"], prefs=defaults()))
        self.assertEqual(self.api("state", token=self.dev)["display"]["prefs"], defaults())
