"""系统管理员专属接口逻辑: 多角色用户管理、交接转派与项目增删改."""

import json
import re
import time
from collections import Counter, defaultdict
from datetime import datetime, timedelta

from .domain import collaboration
from .domain.access import ADMIN, BUSINESS, DELIVERY, MANAGER, enabled, member
from .security import create_account, reset_password
from .domain.records import event, stamp
from .directory import list_projects, people_map, project_map
from .repository import document, is_demo, load_request, save_request, unpack
from .domain.workflow import Problem, field, valid_date

VALID_ROLES = (BUSINESS, DELIVERY, MANAGER, ADMIN)
VALID_COLORS = ("indigo", "blue", "teal", "cyan", "amber", "purple", "rose", "green")
USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{1,31}$")
ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{1,31}$")
CLOSED_STATES = ("已完成", "未采纳")


def require_admin(db, actor):
    ppl = people_map(db)
    if not enabled(ppl.get(actor), ADMIN):
        raise Problem("仅系统管理员可访问此功能", 403)
    return ppl


def _records(db, project=""):
    if project and not is_demo(db):
        rows = db.execute("SELECT body FROM requests WHERE project_id=%s", (project,))
    else:
        rows = db.execute("SELECT body FROM requests")
    return [r for r in map(unpack, rows) if not project or r["project"] == project]


def _business(r):
    return r.get("bizOwner") or r["author"]


def _pending(r):
    return r["status"] not in CLOSED_STATES or any(
        c["status"] == "放到下期" and not c.get("nextId") for c in r.get("changes", [])
    )


def _workers(r):
    if r["status"] in CLOSED_STATES:
        return set()
    ids = {t["owner"] for t in r.get("tasks", []) if not t["done"]}
    if r.get("owner"):
        ids.add(r["owner"])
    return ids


def _invitation(r):
    return {} if collaboration.expired_transfer(r) else r.get("transfer") or {}


def _normalize_roles(d):
    raw = d.get("roles")
    if isinstance(raw, list) and raw:
        roles = []
        for item in raw:
            if not isinstance(item, str) or item not in VALID_ROLES:
                raise Problem("包含无效的角色选项")
            if item not in roles:
                roles.append(item)
        return roles
    single = field(d, "role", "角色", 20)
    if single not in VALID_ROLES:
        raise Problem("角色无效")
    return [single]


def admin_overview(db, actor):
    people = require_admin(db, actor)
    now = int(time.time())
    users = list(people.values())
    projects = list_projects(db, include_history=True)
    by_project = {p["id"]: p for p in projects}
    acc_rows = {
        r["actor"]: r["username"]
        for r in db.execute("SELECT actor, username FROM accounts").fetchall()
    }
    sess_counts = {
        r["actor"]: r["cnt"]
        for r in db.execute(
            "SELECT actor, COUNT(*) AS cnt FROM sessions WHERE expires_at>%s GROUP BY actor",
            (now,),
        ).fetchall()
    }

    pending_counts, req_counts, business_counts = Counter(), Counter(), Counter()
    lead_counts, open_counts = Counter(), Counter()
    recoveries = defaultdict(list)
    assignments = defaultdict(list)
    for r in _records(db):
        pid = r["project"]
        req_counts[pid] += 1
        if not _pending(r):
            continue
        if r.get("mode", "legacy") in ("legacy", "managed"):
            lead_counts[pid] += 1
        if r["status"] not in CLOSED_STATES:
            open_counts[pid] += 1
        business_counts[_business(r)] += 1
        assignments[_business(r), pid, "biz"].append(r)
        workers = _workers(r)
        pending_counts.update(workers)
        for uid in workers:
            assignments[uid, pid, "dev"].append(r)
        if r.get("recovery"):
            invitation = _invitation(r)
            recoveries[r["recovery"]["from"]].append(dict(
                id=r["id"], project=pid, version=r["version"], reason=r["recovery"].get("reason", ""),
                to=invitation.get("to", ""), expires=invitation.get("expires", ""),
            ))

    workloads = defaultdict(list)
    for (uid, pid, role), rows in assignments.items():
        if people.get(uid, {}).get("active"):
            targets = _handover_targets(uid, role, rows, by_project, people)
            workloads[uid].append(dict(project=pid, role=role, targets=sorted(targets),
                                       requestIds=sorted(r["id"] for r in rows)))
    for u in users:
        u["username"] = acc_rows.get(u["id"], "")
        u["activeSessions"] = sess_counts.get(u["id"], 0)
        u["pendingWorkCount"] = pending_counts.get(u["id"], 0)
        u["businessCount"] = business_counts[u["id"]]
        u["recoveryRequests"] = recoveries[u["id"]]
        u["workloads"] = workloads[u["id"]]

    base_counts = {}
    for row in db.execute("SELECT body FROM baselines").fetchall():
        pid = unpack(row).get("project")
        base_counts[pid] = base_counts.get(pid, 0) + 1
    for p in projects:
        p["requestCount"] = req_counts.get(p["id"], 0)
        p["baselineCount"] = base_counts.get(p["id"], 0)
        p["openCount"] = open_counts[p["id"]]
        p["leadRequiredCount"] = lead_counts[p["id"]]

    return dict(users=users, projects=projects, roles=list(VALID_ROLES), allowCascade=is_demo(db))


def admin_create_user(db, actor, d):
    require_admin(db, actor)
    username = field(d, "username", "登录账号", 32).lower()
    if not USERNAME_RE.match(username):
        raise Problem("登录账号需为 2-32 位小写字母、数字或 ._- 组合")
    if db.execute("SELECT 1 FROM accounts WHERE username=%s", (username,)).fetchone():
        raise Problem("该登录账号已存在")

    uid = username.replace(".", "_")
    if db.execute("SELECT 1 FROM users WHERE id=%s", (uid,)).fetchone():
        uid = f"u_{int(time.time())}"

    name = field(d, "name", "真实姓名", 40)
    roles = _normalize_roles(d)
    team = field(d, "team", "所属部门/团队", 40)
    color = d.get("color", "indigo")
    if color not in VALID_COLORS:
        color = "indigo"
    password = d.get("password", "")
    require_change = bool(d.get("mustChangePassword", True))

    now = stamp()
    create_account(db, username, uid, password)
    db.execute(
        "INSERT INTO users(id,name,role,roles,team,color,active,must_change_password,created_at) VALUES(%s,%s,%s,%s,%s,%s,1,%s,%s)",
        (uid, name, roles[0], json.dumps(roles, ensure_ascii=False), team, color, 1 if require_change else 0, now),
    )
    return {"id": uid, "username": username}


def check_version(db, current, data):
    if not current:
        raise Problem("记录不存在", 404)
    if current["version"] != data.get("version") and not (is_demo(db) and "version" not in data):
        raise Problem("记录已更新，请刷新后重新操作", 409)


def _has_business(r, uid):
    # 下期转单沿用当前业务经办人，即使由项目负责人执行转单也需保留这份职责。
    return _business(r) == uid and _pending(r)


def _release_projects(db, actor, uid, roles, *, emergency=False):
    """人员失去开发资格时同步更新项目名单，逐项校验在办需求仍可继续办理。"""
    for p in list_projects(db):
        proxy = p["proxy"] == uid and p["proxyUntil"] >= stamp()[:10]
        if MANAGER not in roles and (p["manager"] == uid or proxy):
            raise Problem("请先更换项目负责人或有效代理", 409)
        if DELIVERY in roles:
            continue
        if p["owner"] == uid:
            if not emergency or p["mode"] == "legacy":
                raise Problem("请先更换项目默认或推荐开发人员", 409)
            p["owner"] = ""
        if uid in p["members"]:
            p["members"].remove(uid)
            if not p["members"] and p["mode"] != "legacy":
                raise Problem("请先补充可接单的项目成员", 409)
            admin_save_project(db, actor, p)


def check_assignments(db, uid, roles):
    for r in _records(db):
        if r.get("recovery", {}).get("from") == uid:
            raise Problem("请先完成暂停需求的恢复办理", 409)
        if BUSINESS not in roles and _has_business(r, uid):
            raise Problem("此人还有在办业务需求，请先完成业务交接", 409)
        if DELIVERY not in roles and (uid in _workers(r) or _invitation(r).get("to") == uid):
            raise Problem("请先交接在办需求和任务，处理待确认的接手邀请", 409)


def admin_update_user(db, actor, d):
    require_admin(db, actor)
    uid = field(d, "id", "用户ID", 40)
    check_version(db, db.execute("SELECT version FROM users WHERE id=%s", (uid,)).fetchone(), d)

    name = field(d, "name", "姓名", 40)
    roles = _normalize_roles(d)
    team = field(d, "team", "所属部门/团队", 40)
    active = bool(d.get("active", True))

    if uid == actor and (not active or ADMIN not in roles):
        raise Problem("不能停用当前登录的管理员账号或取消自身的管理员角色")

    check_assignments(db, uid, roles if active else [])
    _release_projects(db, actor, uid, roles if active else [])
    db.execute(
        "UPDATE users SET name=%s, role=%s, roles=%s, team=%s, active=%s, version=version+1 WHERE id=%s",
        (name, roles[0], json.dumps(roles, ensure_ascii=False), team, 1 if active else 0, uid),
    )
    if not active:
        db.execute("DELETE FROM sessions WHERE actor=%s", (uid,))
    return {"ok": True}


def admin_reset_user_password(db, actor, d):
    require_admin(db, actor)
    uid = field(d, "id", "用户ID", 40)
    check_version(db, db.execute("SELECT version FROM users WHERE id=%s", (uid,)).fetchone(), d)
    require_change = bool(d.get("mustChangePassword", True))
    if uid == actor:
        raise Problem("请通过个人改密入口修改自己的密码")
    reset_password(db, uid, d.get("password", ""), require_change=require_change)
    return {"ok": True}


def _record_change(db, r, actor, text, *, internal=False):
    r["version"] += 1
    r["updated"] = stamp()
    detail = event(actor, text, r["updated"])
    if internal:
        detail["internal"] = True
    r.setdefault("events", []).append(detail)
    save_request(db, r)


def admin_suspend_user(db, actor, d):
    """紧急停用只冻结在办主责单据，完成恢复需由接手人逐单确认。"""
    ppl = require_admin(db, actor)
    uid = field(d, "id", "用户ID", 40)
    reason = field(d, "reason", "停用原因", 150)
    check_version(db, ppl.get(uid), d)
    if actor == uid or not enabled(ppl[uid], DELIVERY):
        raise Problem("仅支持紧急停用其他已启用的开发人员", 409)
    suspended, cancellations = [], []
    for r in _records(db):
        if _has_business(r, uid):
            raise Problem("请先交接在办业务需求", 409)
        if r["status"] in CLOSED_STATES:
            continue
        if any(t["owner"] == uid and not t["done"] for t in r["tasks"]):
            raise Problem("请先完成或交接此人的内部任务", 409)
        if r.get("owner") == uid:
            if r.get("mode", "legacy") == "legacy":
                raise Problem("请先交接旧版项目的在办需求", 409)
            suspended.append(r)
        elif _invitation(r).get("to") == uid:
            cancellations.append(r)
    if not suspended:
        raise Problem("此人当前没有可暂停的在办需求", 409)
    for r in suspended:
        r.pop("transfer", None)
        r["recovery"] = {"at": stamp(), "from": uid, "reason": reason}
        _record_change(db, r, actor, "开发人员停用，暂停办理，等待管理员指定接手人")
    for r in cancellations:
        r.pop("transfer")
        _record_change(db, r, actor, "接手人停用，取消原交接")
    _release_projects(db, actor, uid, [], emergency=True)
    db.execute("UPDATE users SET active=0,version=version+1 WHERE id=%s", (uid,))
    db.execute("DELETE FROM sessions WHERE actor=%s", (uid,))
    return {"ok": True, "suspendedRequests": len(suspended)}


def admin_recover_work(db, actor, d):
    ppl = require_admin(db, actor)
    uid = field(d, "id", "原开发人员", 40)
    rid = field(d, "request", "需求单号", 60)
    target = field(d, "toUser", "接手人", 40)
    r = load_request(db, rid, lock=True)
    check_version(db, r, d)
    if (uid not in ppl or ppl[uid]["active"] or r["owner"] != uid or
            r.get("recovery", {}).get("from") != uid or r["status"] in CLOSED_STATES):
        raise Problem("该需求不在此人的待恢复清单中", 409)
    projects = project_map(db)
    collaboration.reconcile(r, ppl, projects)
    if r.get("transfer"):
        raise Problem("接手邀请尚在有效期内，请等待对方确认", 409)
    if not collaboration.eligible(r, target, ppl, projects[r["project"]]):
        raise Problem("请选择业务经办人以外的合格项目开发人员")
    now = stamp()
    expires = datetime.fromisoformat(now) + timedelta(hours=r.get("transferHours", 24))
    r["transfer"] = {
        "from": uid, "to": target, "who": actor, "at": now, "recovery": True,
        "reason": "恢复暂停的办理工作", "expires": expires.isoformat(timespec="microseconds"),
    }
    _record_change(db, r, actor, f"管理员指定 {ppl[target]['name']} 接手，等待本人确认")
    return {"ok": True, "version": r["version"]}


def _is_lead(uid, project):
    return uid == project["manager"] or (
        uid == project["proxy"] and project["proxyUntil"] >= stamp()[:10]
    )


def _reset_approvals(r, actor, role):
    """经办人变更只重置未确认事项，原提交人、验收轮次和既有承诺均保留。"""
    if r.get("mode", "legacy") == "legacy" or r["status"] in CLOSED_STATES:
        return
    if r.pop("transfer", None):
        r["events"].append(event(actor, "经办人变更，取消原交接"))
    if role == "dev":
        r.pop("resumeDev", None)
    r.pop("resumeBiz", None)
    if r.get("proposal") and r.get("pausedFrom", r["status"]) not in collaboration.COMMITTED:
        collaboration.reset_assessment(r)
        r["events"].append(event(actor, "经办人变更，请重新评估交付约定"))
    change = collaboration.pending(r)
    if not change:
        return
    if role == "dev" and change["status"] != "待评估":
        collaboration.reassess(change, actor, "开发交接后重新评估")
    elif role == "biz" and change.get("consent") and change["status"] == "待决策":
        change.setdefault("revisions", []).append(dict(
            who=actor, at=stamp(), note="业务交接后重新确认", consent=change.pop("consent"),
        ))
        change["status"] = "待业务确认"


def _handover_targets(uid, role, rows, projects, people):
    """同一组的接任人须符合每张单据的资格。目录预览和写入时共用这套规则。"""
    required = BUSINESS if role == "biz" else DELIVERY
    targets = {key for key, person in people.items() if key != uid and enabled(person, required)}
    for r in rows:
        project = projects[r["project"]]
        mode = r.get("mode", "legacy")
        if role == "dev":
            if mode == "legacy":
                targets.discard(_business(r))
            else:
                targets.intersection_update(collaboration.candidates(r, people, project))
            continue
        targets.difference_update(_workers(r))
        targets.discard(r.get("owner"))
        targets.discard(_invitation(r).get("to"))
        rounds = r.get("rounds") or []
        targets.difference_update(item.get("who") for item in (rounds if mode == "legacy" else rounds[-1:]))
        if mode == "managed":
            targets.discard(project["manager"])
            if project["proxyUntil"] >= stamp()[:10]:
                targets.discard(project["proxy"])
        if mode != "legacy":
            active = [key for key in project["members"] if member(key, project, people)]
            if not active:
                return set()
            if len(active) == 1:
                targets.discard(active[0])
    return targets


def admin_handover_work(db, actor, d):
    """按业务或开发职责批量交接，也可按项目分别选择接任人。"""
    ppl = require_admin(db, actor)
    from_uid = field(d, "fromUser", "原人员", 40)
    to_uid = field(d, "toUser", "接手人", 40)
    pid = field(d, "project", "项目", 32, required=False)
    role = d.get("role", "dev")
    if role not in ("biz", "dev"):
        raise Problem("请选择需要交接的职责")
    projects = project_map(db)
    if pid and pid not in projects:
        raise Problem("项目不存在", 404)
    if from_uid == to_uid:
        raise Problem("原人员与接手人不能相同")
    if from_uid not in ppl:
        raise Problem("原人员不存在", 404)
    deactivate = d.get("deactivate") is True
    source = ppl[from_uid]
    if deactivate or "version" in d:
        check_version(db, source, d)
    if (deactivate and actor == from_uid) or not source["active"]:
        raise Problem("不能停用当前管理员或交接已停用人员", 409)
    target = ppl.get(to_uid)
    if not enabled(target, BUSINESS if role == "biz" else DELIVERY):
        raise Problem("请选择已启用且拥有对应角色的接手人")

    rows = [r for r in _records(db, pid)
            if (_has_business(r, from_uid) if role == "biz" else from_uid in _workers(r))]
    if "requestIds" in d:
        ids = d["requestIds"]
        if not isinstance(ids, list) or not all(isinstance(i, str) for i in ids):
            raise Problem("需求清单格式错误")
        if sorted(ids) != sorted(r["id"] for r in rows):
            raise Problem("交接需求清单已变化，请刷新后重新确认", 409)
    if to_uid not in _handover_targets(from_uid, role, rows, projects, ppl):
        raise Problem("接手人未满足全部需求的成员资格或存在职责冲突，请分项目交接", 409)
    updated_count = 0
    for r in rows:
        internal = False
        if role == "biz":
            r["bizOwner"] = to_uid
        else:
            if r["owner"] == from_uid:
                r["owner"] = to_uid
            else:
                internal = True
            for task in r["tasks"]:
                if task["owner"] == from_uid and not task["done"]:
                    task["owner"] = to_uid
        if not internal:
            _reset_approvals(r, actor, role)
        work = "内部任务" if internal else "业务工作" if role == "biz" else "开发工作"
        _record_change(db, r, actor, f"管理员转交{work} · {source['name']} → {target['name']}",
                       internal=internal)
        updated_count += 1
    if deactivate:
        # 与上述工作转交共用事务。仍有项目、业务或开发职责时整批回滚。
        admin_update_user(db, actor, {**source, "active": False})
    return {"ok": True, "transferredRequests": updated_count, "deactivated": deactivate}


def _check_project_work(records, p, ppl):
    for r in records:
        if not _pending(r):
            continue
        mode = r.get("mode", "legacy")
        if mode in ("managed", "legacy") and not p["manager"]:
            raise Problem("仍有在办的统筹或旧版需求，请保留项目负责人或指定接任者", 409)
        if mode == "legacy":
            continue
        if mode == "managed" and _is_lead(_business(r), p):
            raise Problem("在办统筹需求的业务经办人不能兼任项目负责人或代理", 409)
        if not any(uid != _business(r) and member(uid, p, ppl) for uid in p["members"]):
            raise Problem("仍有需求缺少业务经办人以外的可接单成员，请补充开发人员", 409)
        workers = _workers(r)
        if r.get("recovery"):
            workers.discard(r["recovery"]["from"])
        if _invitation(r):
            workers.add(r["transfer"]["to"])
        if workers.difference(p["members"]):
            raise Problem("成员仍有在办需求、任务或待确认交接，请先完成交接", 409)


def _project_policy(d, current, ppl):
    data = {**current, **d}
    mode = data.get("mode", "legacy")
    if mode not in ("legacy", "managed", "direct", "pool"):
        raise Problem("请选择有效的协作模式")
    members = data.get("members", [])
    if not isinstance(members, list) or not all(isinstance(uid, str) and
            enabled(ppl.get(uid), DELIVERY) for uid in members):
        raise Problem("项目开发成员必须是已启用的开发人员")
    if len(set(members)) != len(members) or (mode != "legacy" and not members):
        raise Problem("请选择至少一位开发人员，且成员不能重复")
    owner = field(data, "owner", "推荐开发人员", 40, required=mode == "legacy")
    if owner and (not enabled(ppl.get(owner), DELIVERY) or (mode != "legacy" and owner not in members)):
        raise Problem("请选择已启用且符合项目资格的开发人员")
    manager = field(data, "manager", "项目负责人", 40, required=mode in ("legacy", "managed"))
    if manager and not enabled(ppl.get(manager), MANAGER):
        raise Problem("请选择已启用且拥有项目负责人角色的人员")
    proxy = field(data, "proxy", "代理负责人", 40, required=False)
    until = valid_date(data, "proxyUntil", "代理截止日", required=bool(proxy))
    if proxy:
        if not manager or proxy == manager or not enabled(ppl.get(proxy), MANAGER):
            raise Problem("请选择与负责人不同且已启用的项目负责人进行代理")
        if until < stamp()[:10] and (proxy, until) != (current.get("proxy"), current.get("proxyUntil")):
            raise Problem("代理截止日不能早于今天")
    elif until:
        raise Problem("请同时指定代理负责人和截止日")
    hours, transfer = data.get("hours", 24), data.get("transferHours", 24)
    if not all(type(h) is int and 1 <= h <= 720 for h in (hours, transfer)):
        raise Problem("接单与交接时限须为 1 到 720 的整数小时")
    return dict(mode=mode, members=members, owner=owner, manager=manager, proxy=proxy,
                proxyUntil=until, hours=hours, transferHours=transfer)


def admin_save_project(db, actor, d):
    ppl = require_admin(db, actor)
    pid = field(d, "id", "项目标识", 32).lower()
    if not ID_RE.fullmatch(pid):
        raise Problem("项目标识需为 2-32 位小写字母、数字或 _- 组合")
    projects = list_projects(db, include_history=True)
    current = next((p for p in projects if p["id"] == pid), {})
    if current:
        if "version" not in d:
            raise Problem("该项目标识已存在，请刷新项目列表", 409)
        check_version(db, current, d)
    elif "version" in d:
        raise Problem("项目已删除，请刷新项目列表", 409)

    name = field(d, "name", "项目名称", 50)
    team = field(d, "team", "负责交付团队", 40)
    color = d.get("color", current.get("color", "blue"))
    if color not in ("blue", "teal", "purple"):
        color = "blue"
    policy = _project_policy(d, current, ppl)
    if policy["mode"] != "legacy" and any(
        p["id"] != pid and p["name"].casefold() == name.casefold() for p in projects
    ):
        raise Problem("该项目名称已存在", 409)
    if current:
        _check_project_work(_records(db, pid), policy, ppl)
    history = current.get("history", [])
    if current and not history:
        history.append({k: current[k] for k in (*policy, "name", "team", "version")})
    version = current.get("version", 0) + 1
    history.append(dict(**policy, version=version, at=stamp(), by=actor, name=name, team=team))
    values = (name, color, team, policy["owner"] or None, policy["manager"] or None, policy["mode"],
              document(db, policy["members"]), policy["proxy"] or None, policy["proxyUntil"],
              policy["hours"], policy["transferHours"], document(db, history), pid)
    if current:
        db.execute(
            "UPDATE projects SET name=%s,color=%s,team=%s,owner=%s,manager=%s,mode=%s,members=%s,"
            "proxy=%s,proxy_until=%s,hours=%s,transfer_hours=%s,history=%s,version=version+1 WHERE id=%s",
            values,
        )
    else:
        db.execute(
            "INSERT INTO projects(name,color,team,owner,manager,mode,members,proxy,proxy_until,hours,"
            "transfer_hours,history,id) VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)", values,
        )
    return {"id": pid, "version": version}


def admin_delete_project(db, actor, d):
    require_admin(db, actor)
    pid = field(d, "id", "项目标识", 32)
    check_version(db, db.execute("SELECT version FROM projects WHERE id=%s", (pid,)).fetchone(), d)
    if not is_demo(db):
        if db.execute(
            "SELECT 1 FROM requests WHERE project_id=%s UNION ALL "
            "SELECT 1 FROM baselines WHERE project_id=%s LIMIT 1", (pid, pid)
        ).fetchone():
            raise Problem("保留含需求或基线的项目，禁止级联删除", 409)
        db.execute("DELETE FROM projects WHERE id=%s", (pid,))
        return {"ok": True, "deletedRequests": 0, "deletedBaselines": 0}
    from .legacy import delete_demo_project
    return delete_demo_project(db, pid, bool(d.get("force")))
