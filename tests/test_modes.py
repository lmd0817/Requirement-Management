"""协作模式、异常与责任人规则均在内存校验，无需连接数据库。"""

from copy import deepcopy
from datetime import datetime, timedelta
import unittest

from flowdesk.domain import access, workflow
from flowdesk.domain.records import ZONE


DUE = "2099-01-05"
TERMS = dict(acceptance="核对合计", due=DUE)


class ModeTest(unittest.TestCase):
    def setUp(self):
        self.people = {
            name: dict(name=name, roles=[role], active=True, team="财务")
            for name, role in [
                ("biz", access.BUSINESS), ("other", access.BUSINESS),
                ("dev", access.DELIVERY), ("next", access.DELIVERY),
                ("external", access.DELIVERY), ("manager", access.MANAGER),
                ("proxy", access.MANAGER),
            ]
        }
        self.project = dict(
            id="p", team="财务", members=["dev", "next"], manager="manager", version=4,
            hours=12, transferHours=8, mode="direct",
        )
        self.projects = {"p": self.project}

    def create(self, mode="direct", **kwargs):
        self.project["mode"] = mode
        data = dict(
            title="核账", description="账务核对", project="p", acceptance=TERMS["acceptance"],
            wanted=DUE, preferred="dev", policyVersion=4,
        )
        data.update(kwargs)
        self.r = workflow.new_record(data, "1", "biz", self.people, self.projects)
        return self.r

    def run_cmd(self, who, cmd, **data):
        workflow.run_command(self.r, who, cmd, data, self.people, self.projects)

    def actions(self, who):
        return workflow.actions(self.r, who, self.people, self.projects)

    def denied(self, who, cmd, status=403, **data):
        before = deepcopy(self.r)
        with self.assertRaises(workflow.Problem) as result:
            self.run_cmd(who, cmd, **data)
        self.assertEqual(status, result.exception.status)
        self.assertEqual(before, self.r)

    def step(self, actor, action):
        item = workflow.next_step(self.r, self.people, self.projects)
        self.assertEqual((actor, action), (item["actor"], item["action"]))
        if actor:
            self.assertIn(action, self.actions(actor))

    def develop(self, mode="direct"):
        self.create(mode)
        if mode == "managed":
            self.run_cmd("manager", "assign", owner="dev")
        self.run_cmd("dev", "claim")
        self.run_cmd("dev", "assess", **TERMS)
        if mode == "managed":
            self.run_cmd("manager", "plan")
        self.run_cmd("dev", "start")
        return self.r

    def test_bind_policy_snapshot_and_eligibility(self):
        for version in (None, True, "4", 3):
            with self.assertRaises(workflow.Problem) as result:
                self.create(policyVersion=version)
            self.assertEqual(409, result.exception.status)
        self.people["biz"]["roles"].append(access.DELIVERY)
        self.project["members"].append("biz")
        for preferred in ("", "biz", "external"):
            with self.assertRaises(workflow.Problem):
                self.create(preferred=preferred)
        r = self.create()
        self.project.update(mode="managed", hours=48, version=5)
        self.assertEqual(("direct", 4, 12, 8), tuple(r[k] for k in ("mode", "policyVersion", "hours", "transferHours")))
        self.step("dev", "claim")
        for who in ("next", "manager", "biz", "external"):
            self.denied(who, "claim")
        self.denied("manager", "assign", owner="next")
        self.run_cmd("dev", "decline", note="优先级冲突")
        self.step("biz", "assign")
        self.run_cmd("biz", "assign", owner="next")
        self.assertIn("assignedAt", r)
        self.step("next", "claim")

    def test_pool_release_and_difference(self):
        r = self.create("pool")
        self.assertEqual(("", "dev"), (r["owner"], r["preferred"]))
        self.step("", "claim")
        self.denied("external", "claim")
        self.run_cmd("next", "claim")
        self.denied("dev", "claim")
        self.run_cmd("next", "ask", note="缺明细")
        self.step("biz", "supplement")
        self.run_cmd("biz", "supplement", note="附明细")
        self.run_cmd("next", "assess", acceptance="调整明细", due=DUE)
        self.step("biz", "confirm_terms")
        self.run_cmd("next", "release", note="待其他开发认领")
        self.assertNotIn("proposal", r)
        self.run_cmd("dev", "take", acceptance="调整明细", due=DUE, begin=True)
        self.denied("next", "confirm_terms")
        self.run_cmd("biz", "revise_terms", note="维持原验收条件")
        self.step("dev", "assess")
        self.run_cmd("dev", "assess", acceptance=TERMS["acceptance"], due="2099-01-06", begin=True)
        self.step("biz", "confirm_terms")
        self.run_cmd("biz", "confirm_terms")
        self.assertEqual("biz", r["proposal"]["confirmedBy"])
        self.assertEqual("开发中", r["status"])

    def test_managed_proxy_plan_reject_and_resume(self):
        self.project.update(proxy="proxy", proxyUntil=DUE)
        r = self.create("managed")
        self.step("proxy", "assign")
        self.denied("manager", "assign", owner="dev")
        self.run_cmd("proxy", "assign", owner="dev")
        self.denied("dev", "take", **TERMS)
        self.run_cmd("dev", "claim")
        self.denied("proxy", "plan")
        self.run_cmd("dev", "assess", acceptance="调整", due=DUE)
        self.denied("proxy", "plan")
        self.run_cmd("biz", "confirm_terms")
        self.step("proxy", "plan")
        self.denied("proxy", "plan", 400, acceptance="擅改")
        self.run_cmd("proxy", "defer", note="等待资源", review=DUE)
        self.project.update(proxyUntil="2000-01-01")
        self.step("manager", "resume")
        self.run_cmd("manager", "resume")
        self.step("manager", "plan")
        self.run_cmd("manager", "revise_terms", note="重估")
        self.run_cmd("manager", "reject", note="不实施")
        self.assertFalse(r["cancelled"])
        self.step("", "")

    def test_managed_consent_reassessment_and_pause(self):
        r = self.develop("managed")
        self.run_cmd("biz", "request_change", kind="暂停需求", reason="等待外部依赖", review=DUE)
        self.denied("dev", "deliver", 400, note="完成")
        self.denied("dev", "impact", 409, item=2, impact="影响排期")
        self.run_cmd("dev", "impact", item=1, impact="影响排期")
        self.step("biz", "consent")
        self.denied("manager", "decide", item=1, decision="同意暂停需求", note="确认")
        self.run_cmd("biz", "consent", item=1, choice="不同意调整", note="影响大")
        self.denied("manager", "decide", 400, item=1, decision="同意暂停需求", note="确认")
        self.run_cmd("manager", "decide", item=1, decision="退回重评", note="重估风险")
        change = r["changes"][0]
        self.assertEqual("不同意调整", change["revisions"][0]["consent"]["choice"])
        self.assertNotIn("consent", change)
        self.run_cmd("dev", "impact", item=1, impact="不影响交付")
        self.run_cmd("biz", "consent", item=1, choice="同意调整", note="无异议")
        self.run_cmd("manager", "decide", item=1, decision="同意暂停需求", note="批准暂停")
        self.assertEqual(("开发中", "暂缓"), (r["pausedFrom"], r["status"]))
        self.denied("manager", "resume")
        for who in ("dev", "biz", "manager"):
            self.step(who, "resume")
            self.run_cmd(who, "resume")
        self.assertEqual(("开发中", DUE), (r["status"], r["due"]))

    def test_tasks_transfer_and_expiry(self):
        r = self.develop("pool")
        self.denied("dev", "add_task", 400, owner="external", title="核账")
        self.run_cmd("dev", "add_task", owner="dev", title="核账")
        self.denied("dev", "deliver", 400, note="已完成")
        self.denied("dev", "handover", 400, owner="next", taskIds=[2], note="交接")
        self.run_cmd("dev", "handover", owner="next", taskIds=[1], note="交接")
        self.step("next", "receive")
        self.denied("dev", "deliver", note="已完成")
        self.run_cmd("next", "cancel_handover", note="拒绝")
        self.assertEqual("dev", r["owner"])
        self.run_cmd("dev", "handover", owner="next", taskIds=[1], note="交接")
        r["transfer"]["expires"] = "2000-01-01T00:00:00+08:00"
        self.assertTrue(workflow.expired_transfer(r))
        self.denied("next", "receive")
        self.assertTrue(workflow.reconcile(r, self.people, self.projects))
        self.assertFalse(workflow.reconcile(r, self.people, self.projects))
        self.run_cmd("dev", "handover", owner="next", taskIds=[1], note="交接")
        self.run_cmd("next", "receive")
        self.assertEqual(("next", "next"), (r["owner"], r["tasks"][0]["owner"]))
        self.run_cmd("next", "task", item=1)
        self.step("next", "deliver")

    def test_delivery_rounds_and_rework(self):
        r = self.develop()
        self.run_cmd("dev", "deliver", note="初版")
        self.run_cmd("biz", "return", note="核账失败")
        self.run_cmd("dev", "deliver", note="修复")
        self.run_cmd("biz", "request_change", reason="补功能", proposal="新增列", acceptance="增加明细")
        self.denied("biz", "accept", 400)
        self.run_cmd("dev", "impact", item=1, due=DUE, impact="工期不变")
        self.run_cmd("biz", "decide", item=1, decision="本期增加", note="确认")
        self.assertEqual("开发中", r["status"])
        self.run_cmd("dev", "deliver", note="增加列")
        self.run_cmd("biz", "handover", owner="next", note="开发离职")
        self.run_cmd("next", "receive")
        r["bizOwner"] = "other"
        self.denied("biz", "accept")
        self.run_cmd("other", "accept", note="通过")
        first, second, third = r["rounds"]
        self.assertFalse(first["result"]["pass"])
        self.assertTrue(second["result"]["changed"])
        self.assertNotIn("pass", second["result"])
        self.assertTrue(third["result"]["pass"])
        self.assertEqual(("dev", "other", "增加明细"), (third["who"], third["result"]["who"], third["acceptance"]))
        self.assertEqual("biz", r["author"])

    def test_recovery_withdraw_and_cancel(self):
        r = self.develop()
        self.run_cmd("biz", "request_change", kind="取消需求", reason="业务变更")
        self.run_cmd("biz", "withdraw", item=1, note="误发")
        self.run_cmd("biz", "request_change", kind="取消需求", reason="确定变更")
        self.run_cmd("dev", "impact", item=2, impact="确认无遗留工作")
        r["recovery"] = {"from": "dev"}
        self.people["dev"]["active"] = False
        self.denied("biz", "decide", item=2, decision="同意取消需求", note="取消")
        r["transfer"] = {"from": "dev", "to": "next", "who": "admin",
                         "expires": DUE + "T12:00:00+08:00", "recovery": True}
        self.run_cmd("next", "receive")
        self.step("next", "impact")
        self.run_cmd("next", "impact", item=2, impact="确认无遗留工作")
        self.run_cmd("biz", "decide", item=2, decision="同意取消需求", note="取消")
        self.assertEqual(("未采纳", "开发中", True), (r["status"], r["stoppedFrom"], r["cancelled"]))
        self.assertFalse(r["scope"])
        self.assertFalse(self.actions("next"))

    def test_legacy_retain_claim_plan_and_record_unknown_delivery(self):
        r = self.create("legacy", policyVersion=None)
        self.assertNotIn("mode", r)
        self.project.update(mode="direct", version=5)
        self.run_cmd("external", "take", acceptance=TERMS["acceptance"])
        self.step("manager", "plan")
        self.run_cmd("manager", "plan", **TERMS)
        self.run_cmd("external", "start")
        self.run_cmd("external", "deliver", note="历史交付")
        r.pop("rounds")
        self.run_cmd("biz", "accept")
        self.assertTrue(r["rounds"][0]["legacy"])
        self.assertEqual("", r["rounds"][0]["who"])

    def test_legacy_business_cannot_take_own_work_or_sign_own_delivery(self):
        self.people["biz"]["roles"].append(access.DELIVERY)
        r = self.create("legacy", policyVersion=None)
        self.denied("biz", "claim")
        self.denied("biz", "take", **TERMS)
        self.denied("manager", "assign", 400, owner="biz")
        self.denied("manager", "arrange", 400, owner="biz", **TERMS)
        r.update(owner="biz", status="评估中", reviewed=True)
        self.step("manager", "assign")
        self.denied("manager", "plan", **TERMS)
        self.run_cmd("manager", "assign", owner="dev")
        self.run_cmd("manager", "plan", **TERMS)
        self.denied("dev", "add_task", 400, title="子任务", owner="biz")
        r.update(status="待验收", rounds=[dict(who="biz")])
        self.step("", "")
        self.denied("biz", "accept")
        self.denied("biz", "return", note="本人退回")
        r["bizOwner"] = "other"
        self.step("other", "accept")
        self.run_cmd("other", "accept")

    def test_hidden_tasks_cannot_be_transferred_by_business(self):
        r = self.create()
        self.run_cmd("dev", "take", begin=True, **TERMS)
        self.run_cmd("dev", "add_task", title="准备数据", owner="dev")
        self.denied("biz", "handover", owner="next", note="移交", taskIds=[1])
        self.run_cmd("biz", "handover", owner="next", note="仅交接主单")
        self.run_cmd("next", "receive")
        self.assertEqual((r["owner"], r["tasks"][0]["owner"]), ("next", "dev"))

    def test_legacy_no_change_keeps_round_unless_rework_explicit(self):
        r = self.create("legacy", policyVersion=None)
        self.run_cmd("manager", "arrange", owner="dev", **TERMS)
        self.run_cmd("dev", "start")
        self.run_cmd("dev", "deliver", note="首轮")
        for item, due, rework in [(1, DUE, False), (2, "2099-01-07", False), (3, "2099-01-07", True)]:
            self.run_cmd("biz", "request_change", proposal="细节核对", reason="调整", acceptance=r["acceptance"])
            self.run_cmd("dev", "impact", item=item, due=due, impact="完成")
            self.run_cmd("manager", "decide", item=item, decision="本期增加", rework=rework, note="确认")
            self.assertEqual("开发中" if rework else "待验收", r["status"])
            self.assertEqual("result" in r["rounds"][0], rework)
        self.assertEqual("维持原约定", r["changes"][0]["status"])
        self.assertTrue(r["rounds"][0]["result"]["changed"])

    def test_backdated_proposals_require_audited_reason(self):
        yesterday = (datetime.now(ZONE).date() - timedelta(days=1)).isoformat()
        terms = dict(TERMS, due=yesterday)
        for cmd in ("take", "assess"):
            with self.subTest(cmd=cmd):
                r = self.create()
                if cmd == "assess":
                    self.run_cmd("dev", "claim")
                self.denied("dev", cmd, 400, **terms)
                self.run_cmd("dev", cmd, pastReason="线下已确认", **terms)
                self.assertEqual("线下已确认", r["proposal"]["pastReason"])
                self.assertIn("线下已确认", r["events"][-1]["text"])
                self.run_cmd("biz", "request_change", proposal="加列", reason="补录", acceptance="增加明细")
                impact = dict(item=1, impact="已完成", due=yesterday)
                self.denied("dev", "impact", 400, pastReason="   ", **impact)
                self.run_cmd("dev", "impact", pastReason="事后登记", **impact)
                self.assertIn("事后登记", r["events"][-1]["text"])
                self.run_cmd("biz", "decide", item=1, decision="退回重评", note="需重新核实")
                change = r["changes"][0]
                self.assertNotIn("pastReason", change)
                self.assertEqual("事后登记", change["revisions"][0]["pastReason"])
        self.create("legacy", policyVersion=None)
        self.run_cmd("dev", "take", **terms)
        self.run_cmd("manager", "plan", **terms)
