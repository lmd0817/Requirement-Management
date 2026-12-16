"""管理员项目配置、职责交接和人员停用的目录回归。"""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from flowdesk import admin, commands
from flowdesk.directory import people_map, project_map
from flowdesk.domain import access, workflow
from flowdesk.domain.records import Problem, basics, stamp
from flowdesk.legacy import initialize, session
from flowdesk.repository import load_request, save_request


class ProjectTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "demo.sqlite"
        with patch("flowdesk.legacy.derive", return_value=b"demo"):
            initialize(self.path)
        self.policy = dict(
            id="work", name="跨组协作", team="数据产品组", mode="managed", owner="dev",
            members=["dev", "xu"], manager="lin", proxy="lead", proxyUntil="2099-01-01",
            hours=48, transferHours=12,
        )
        with session(self.path) as db:
            for uid, role in (("lead", access.MANAGER), ("dev", access.DELIVERY)):
                db.execute("INSERT INTO users VALUES(?,?,?,?,?,?,1,0,?,1)",
                           (uid, uid, role, json.dumps([role]), "协作组", "blue", stamp()))
            admin.admin_save_project(db, "admin", self.policy)
            r = basics("REQ-1234", "成员试用", "work", "su", "原诉求", "验收条件", stamp())
            r.update(mode="managed", policyVersion=1, owner="dev", status="开发中", transferHours=12)
            db.execute("INSERT INTO requests VALUES (?,?)", (r["id"], json.dumps(r)))

    def test_upgrade_and_delegate_visibility(self):
        initialize(self.path)
        with session(self.path) as db:
            people, projects = people_map(db), project_map(db)
            self.assertEqual(projects["finance"]["mode"], "legacy")
            p = projects["work"]
            self.assertEqual((p["version"], p["effectiveManager"]), (1, "lead"))
            self.assertNotIn("history", p)
            r = load_request(db, "REQ-1234")
            self.assertTrue(access.can_read("lead", r, people, projects))
            self.assertFalse(access.can_read("lin", r, people, projects))
            self.assertFalse(access.can_read("chen", r, people, projects))
            self.assertTrue(access.can_read("xu", r, people, projects))
            p["proxyUntil"] = "2000-01-01"
            self.assertFalse(access.can_read("lead", r, people, projects))
            self.assertTrue(access.can_read("lin", r, people, projects))
            r["mode"] = "direct"
            self.assertFalse(access.can_read("lin", r, people, projects))

    def test_guard_publication_and_preserve_policy(self):
        with session(self.path) as db:
            for changed in (dict(proxy="lin"), dict(proxyUntil="2020-01-01"), dict(hours=True),
                            dict(transferHours=721), dict(members=["dev", "dev"]), dict(members=["su"]),
                            dict(mode="direct", manager="", proxy="", proxyUntil=""),
                            dict(mode="pool", members=["xu"], owner="xu")):
                with self.subTest(changed=changed), self.assertRaises(Problem):
                    admin.admin_save_project(db, "admin", {**self.policy, "version": 1, **changed})
            admin.admin_save_project(db, "admin", dict(self.policy, mode="pool", version=1))
            r = load_request(db, "REQ-1234")
            self.assertEqual((r["mode"], r["policyVersion"]), ("managed", 1))
            info = admin.admin_overview(db, "admin")
            work = next(p for p in info["projects"] if p["id"] == "work")
            self.assertEqual(work["leadRequiredCount"], 1)
            self.assertEqual([p["mode"] for p in work["history"]], ["managed", "pool"])
            self.assertNotIn("history", work["history"][-1])

    def test_handover_reset_approvals_keep_author_and_round(self):
        with session(self.path) as db:
            r = load_request(db, "REQ-1234")
            r.update(resumeBiz=True, resumeDev=True,
                     rounds=[dict(who="dev", result={"pass": False})],
                     changes=[dict(status="待决策", impact="延期", assessor="dev",
                                   consent=dict(who="su", choice="同意"))])
            save_request(db, r)
            data = dict(project="work", fromUser="su", toUser="lu", role="biz")
            self.assertEqual(admin.admin_handover_work(db, "admin", data)["transferredRequests"], 1)
            r = load_request(db, "REQ-1234")
            self.assertEqual((r["author"], r["bizOwner"]), ("su", "lu"))
            self.assertEqual(r["changes"][0]["status"], "待业务确认")
            self.assertNotIn("consent", r["changes"][0])
            self.assertNotIn("resumeBiz", r)
            self.assertTrue(r["resumeDev"])
            data = dict(project="work", fromUser="dev", toUser="chen")
            with self.assertRaises(Problem):
                admin.admin_handover_work(db, "admin", data)
            admin.admin_handover_work(db, "admin", dict(data, toUser="xu"))
            r = load_request(db, "REQ-1234")
            self.assertNotIn("resumeDev", r)
            self.assertEqual((r["owner"], r["rounds"][0]["who"]), ("xu", "dev"))
            change = r["changes"][0]
            self.assertEqual(change["status"], "待评估")
            self.assertNotIn("impact", change)
            self.assertEqual(change["revisions"][0]["consent"]["who"], "su")
            self.assertEqual(change["revisions"][1]["assessor"], "dev")

    def test_handover_group_intersection_and_stale_list(self):
        with session(self.path) as db:
            r = basics("REQ-1235", "第二张单", "work", "lu", "问题", "结果", stamp())
            r.update(mode="managed", owner="dev", status="已排期", policyVersion=1)
            db.execute("INSERT INTO requests VALUES (?,?)", (r["id"], json.dumps(r)))
            people = {u["id"]: u for u in admin.admin_overview(db, "admin")["users"]}
            self.assertEqual(people["dev"]["workloads"], [
                dict(project="work", role="dev", requestIds=["REQ-1234", "REQ-1235"], targets=["xu"])
            ])
            biz = next(w for w in people["su"]["workloads"] if w["project"] == "work")
            self.assertEqual(biz, dict(project="work", role="biz", requestIds=["REQ-1234"], targets=["lu"]))
            data = dict(fromUser="dev", toUser="xu", project="work", role="dev",
                        version=people["dev"]["version"], requestIds=["REQ-1234"])
            with self.assertRaises(Problem) as stale:
                admin.admin_handover_work(db, "admin", data)
            self.assertEqual(stale.exception.status, 409)
            self.assertEqual(load_request(db, "REQ-1234")["owner"], "dev")
            data["requestIds"] = people["dev"]["workloads"][0]["requestIds"]
            self.assertEqual(admin.admin_handover_work(db, "admin", data)["transferredRequests"], 2)

    def test_closed_deferred_change_retains_business_until_converted(self):
        with session(self.path) as db:
            db.execute("INSERT INTO users VALUES(?,?,?,?,?,?,1,0,?,1)",
                       ("prior", "前经办人", access.BUSINESS, "[]", "业务组", "blue", stamp()))
            sources = {}
            for mode in ("legacy", "managed", "direct", "pool"):
                rid = "REQ-" + mode
                r = basics(rid, "已完成", "work", "prior", "原诉求", "标准", stamp())
                r.update(owner="dev", status="已完成", changes=[
                    dict(id=1, status="放到下期", proposal="调整金额", acceptance="金额一致")
                ])
                if mode != "legacy":
                    r["mode"] = mode
                db.execute("INSERT INTO requests VALUES (?,?)", (rid, json.dumps(r)))
                sources[rid] = "lead" if mode in ("legacy", "managed") else "lu"
            prior = next(u for u in admin.admin_overview(db, "admin")["users"] if u["id"] == "prior")
            self.assertEqual(prior["businessCount"], 4)
            self.assertEqual(prior["workloads"][0]["requestIds"], sorted(sources))
            with self.assertRaises(Problem) as blocked:
                admin.admin_update_user(db, "admin", dict(prior, active=False))
            self.assertEqual(blocked.exception.status, 409)
            result = admin.admin_handover_work(db, "admin", dict(
                project="work", role="biz", fromUser="prior", toUser="lu", requestIds=list(sources),
                deactivate=True, version=prior["version"],
            ))
            self.assertEqual(result["transferredRequests"], 4)
            people, projects = people_map(db), project_map(db)
            self.assertFalse(people["prior"]["active"])
            next_ids = []
            for rid, actor in sources.items():
                data = dict(cmd="convert", version=2, policyVersion=1, item=1)
                res = commands.update_request(db, actor, "/api/requests/" + rid, data, people, projects, [])
                source = load_request(db, rid)
                self.assertEqual((source["author"], source["bizOwner"]), ("prior", "lu"))
                self.assertEqual(source["changes"][0]["nextId"], res["nextId"])
                self.assertEqual(load_request(db, res["nextId"])["author"], "lu")
                next_ids.append(res["nextId"])
            successor = next(u for u in admin.admin_overview(db, "admin")["users"] if u["id"] == "lu")
            work = next(w for w in successor["workloads"] if w["project"] == "work")
            self.assertEqual(work["requestIds"], sorted(next_ids))

    def test_legacy_handover_separates_business_from_development_and_delivery(self):
        with session(self.path) as db:
            db.execute("UPDATE users SET roles=? WHERE id IN ('dev','su','xu')",
                       (json.dumps([access.BUSINESS, access.DELIVERY]),))
            r = load_request(db, "REQ-1234")
            r.pop("mode")
            r.update(status="待验收", rounds=[dict(who="xu")])
            save_request(db, r)
            users = {u["id"]: u for u in admin.admin_overview(db, "admin")["users"]}
            dev = next(w for w in users["dev"]["workloads"] if w["project"] == "work")
            biz = next(w for w in users["su"]["workloads"] if w["project"] == "work")
            self.assertNotIn("su", dev["targets"])
            self.assertEqual(biz["targets"], ["lu"])
            for source, target, role in (("dev", "su", "dev"), ("su", "dev", "biz"), ("su", "xu", "biz")):
                with self.assertRaises(Problem) as blocked:
                    admin.admin_handover_work(db, "admin", dict(
                        project="work", fromUser=source, toUser=target, role=role,
                    ))
                self.assertEqual(blocked.exception.status, 409)
            # 历史兼任者曾自行交付，业务可交给合格人员，历史署名保留。
            r.update(owner="su", rounds=[dict(who="xu", result={"pass": False}), dict(who="su")])
            save_request(db, r)
            data = dict(project="work", fromUser="su", toUser="xu", role="biz")
            with self.assertRaises(Problem):
                admin.admin_handover_work(db, "admin", data)
            admin.admin_handover_work(db, "admin", dict(data, toUser="lu"))
            r = load_request(db, r["id"])
            workflow.run_command(r, "lu", "accept", {}, people_map(db), project_map(db))
            self.assertEqual((r["author"], r["owner"], r["bizOwner"]), ("su", "su", "lu"))
            self.assertEqual(r["rounds"][-1]["result"]["who"], "lu")

    def test_suspension_rollback_when_no_candidate_then_retry(self):
        data = dict(id="dev", version=1, reason="人员交接")
        with session(self.path) as db:
            admin.admin_save_project(db, "admin", dict(self.policy, version=1, members=["dev"]))
        with self.assertRaises(Problem), session(self.path) as db:
            admin.admin_suspend_user(db, "admin", data)
        with session(self.path) as db:
            self.assertNotIn("recovery", load_request(db, "REQ-1234"))
            self.assertTrue(people_map(db)["dev"]["active"])
            admin.admin_save_project(db, "admin", dict(self.policy, version=2))
            admin.admin_suspend_user(db, "admin", data)
            people, projects = people_map(db), project_map(db)
            self.assertFalse(people["dev"]["active"])
            self.assertEqual(projects["work"]["members"], ["xu"])
            self.assertFalse(projects["work"]["owner"])
            with self.assertRaises(Problem):
                admin.admin_update_user(db, "admin", dict(people["dev"], active=True))
            command = dict(id="dev", request="REQ-1234", version=2, toUser="xu")
            admin.admin_recover_work(db, "admin", command)
            with self.assertRaises(Problem):
                admin.admin_recover_work(db, "admin", dict(command, version=3))
            r = load_request(db, "REQ-1234")
            r["transfer"]["taskIds"] = [1]
            public = access.present_request("su", r, set(), {}, people, projects)
            self.assertNotIn("reason", public["recovery"])
            self.assertNotIn("taskIds", public["transfer"])
            self.assertEqual(r["recovery"]["reason"], data["reason"])
            r["transfer"]["expires"] = "2000-01-01T00:00:00+08:00"
            save_request(db, r)
            admin.admin_recover_work(db, "admin", dict(command, version=3))
            self.assertEqual(load_request(db, "REQ-1234")["version"], 4)
        initialize(self.path)
        with session(self.path) as db:
            people = people_map(db)
            reactivate = dict(people["dev"], active=True)
            with self.assertRaises(Problem):
                admin.admin_update_user(db, "admin", reactivate)
            r = load_request(db, "REQ-1234")
            workflow.run_command(r, "xu", "receive", {}, people, project_map(db))
            save_request(db, r)
            admin.admin_update_user(db, "admin", reactivate)
            self.assertTrue(people_map(db)["dev"]["active"])
            self.assertEqual(load_request(db, r["id"])["owner"], "xu")
            self.assertNotIn("recovery", load_request(db, r["id"]))
