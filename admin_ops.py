"""系统管理员专属接口逻辑: 多角色用户管理、交接转派与项目增删改."""

import json
import re
import time

from access import ADMIN, BUSINESS, DELIVERY, MANAGER, has_role
from accounts import create_account, reset_password
from demo import event, stamp
from store import list_projects, list_users, people_map
from workflow import Problem, field

VALID_ROLES = (BUSINESS, DELIVERY, MANAGER, ADMIN)
VALID_COLORS = ("indigo", "blue", "teal", "cyan", "amber", "purple", "rose", "green")
USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{1,31}$")
ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{1,31}$")
CLOSED_STATES = ("已完成", "未采纳")


def require_admin(db, actor):
    ppl = people_map(db)
    if not has_role(ppl.get(actor), ADMIN):
        raise Problem("仅系统管理员可访问此功能", 403)
    return ppl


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
    require_admin(db, actor)
    now = int(time.time())
    users = list_users(db)
    acc_rows = {
        r["actor"]: r["username"]
        for r in db.execute("SELECT actor, username FROM accounts").fetchall()
    }
    sess_counts = {
        r["actor"]: r["cnt"]
        for r in db.execute(
            "SELECT actor, COUNT(*) AS cnt FROM sessions WHERE expires_at>? GROUP BY actor",
            (now,),
        ).fetchall()
    }

    pending_counts = {}
    req_counts = {}
    for row in db.execute("SELECT body FROM requests").fetchall():
        r = json.loads(row[0])
        pid = r.get("project")
        req_counts[pid] = req_counts.get(pid, 0) + 1
        if r.get("status") not in CLOSED_STATES:
            involved = set()
            if r.get("owner"):
                involved.add(r["owner"])
            for t in r.get("tasks", []):
                if not t.get("done") and t.get("owner"):
                    involved.add(t["owner"])
            for uid in involved:
                pending_counts[uid] = pending_counts.get(uid, 0) + 1

    for u in users:
        u["username"] = acc_rows.get(u["id"], "")
        u["activeSessions"] = sess_counts.get(u["id"], 0)
        u["pendingWorkCount"] = pending_counts.get(u["id"], 0)

    projects = list_projects(db)
    base_counts = {}
    for row in db.execute("SELECT body FROM baselines").fetchall():
        pid = json.loads(row[0]).get("project")
        base_counts[pid] = base_counts.get(pid, 0) + 1
    for p in projects:
        p["requestCount"] = req_counts.get(p["id"], 0)
        p["baselineCount"] = base_counts.get(p["id"], 0)

    return dict(users=users, projects=projects, roles=list(VALID_ROLES))


def admin_create_user(db, actor, d):
    require_admin(db, actor)
    username = field(d, "username", "登录账号", 32).lower()
    if not USERNAME_RE.match(username):
        raise Problem("登录账号需为 2-32 位小写字母、数字或 ._- 组合")
    if db.execute("SELECT 1 FROM accounts WHERE username=?", (username,)).fetchone():
        raise Problem("该登录账号已存在")

    uid = username.replace(".", "_")
    if db.execute("SELECT 1 FROM users WHERE id=?", (uid,)).fetchone():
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
        "INSERT INTO users(id,name,role,roles,team,color,active,must_change_password,created_at) VALUES(?,?,?,?,?,?,1,?,?)",
        (uid, name, roles[0], json.dumps(roles, ensure_ascii=False), team, color, 1 if require_change else 0, now),
    )
    return {"id": uid, "username": username}


def admin_update_user(db, actor, d):
    require_admin(db, actor)
    uid = field(d, "id", "用户ID", 40)
    if not db.execute("SELECT 1 FROM users WHERE id=?", (uid,)).fetchone():
        raise Problem("用户不存在", 404)

    name = field(d, "name", "姓名", 40)
    roles = _normalize_roles(d)
    team = field(d, "team", "所属部门/团队", 40)
    active = bool(d.get("active", True))

    if uid == actor and (not active or ADMIN not in roles):
        raise Problem("不能停用当前登录的管理员账号或取消自身的管理员角色")

    db.execute(
        "UPDATE users SET name=?, role=?, roles=?, team=?, active=? WHERE id=?",
        (name, roles[0], json.dumps(roles, ensure_ascii=False), team, 1 if active else 0, uid),
    )
    if not active:
        db.execute("DELETE FROM sessions WHERE actor=?", (uid,))
    return {"ok": True}


def admin_reset_user_password(db, actor, d):
    require_admin(db, actor)
    uid = field(d, "id", "用户ID", 40)
    if not db.execute("SELECT 1 FROM users WHERE id=?", (uid,)).fetchone():
        raise Problem("用户不存在", 404)
    require_change = bool(d.get("mustChangePassword", True))
    reset_password(db, uid, d.get("password", ""), revoke=(uid != actor), require_change=require_change)
    return {"ok": True}


def admin_handover_work(db, actor, d):
    """批量将离职/待停用人员的在办需求与未完成子任务转交给新接手人."""
    ppl = require_admin(db, actor)
    from_uid = field(d, "fromUser", "原人员", 40)
    to_uid = field(d, "toUser", "接手人", 40)
    if from_uid == to_uid:
        raise Problem("原人员与接手人不能相同")
    if from_uid not in ppl:
        raise Problem("原人员不存在", 404)
    target = ppl.get(to_uid)
    if not target or not target["active"] or not has_role(target, DELIVERY):
        raise Problem("请选择已启用且拥有开发人员角色的接手人")

    now = stamp()
    updated_count = 0
    for row in db.execute("SELECT id, body FROM requests").fetchall():
        r = json.loads(row["body"])
        if r.get("status") in CLOSED_STATES:
            continue
        changed = False
        if r.get("owner") == from_uid:
            r["owner"] = to_uid
            changed = True
        for t in r.get("tasks", []):
            if not t.get("done") and t.get("owner") == from_uid:
                t["owner"] = to_uid
                changed = True
        if changed:
            r["version"] = r.get("version", 1) + 1
            r["updated"] = now
            r.setdefault("events", []).append(
                event(actor, f"管理员批量转交工作: {ppl[from_uid]['name']} → {target['name']}", now)
            )
            db.execute(
                "UPDATE requests SET body=? WHERE id=?",
                (json.dumps(r, ensure_ascii=False, separators=(",", ":")), row["id"]),
            )
            updated_count += 1
    return {"ok": True, "transferredRequests": updated_count}


def admin_save_project(db, actor, d):
    ppl = require_admin(db, actor)
    pid = field(d, "id", "项目标识", 32).lower()
    if not ID_RE.match(pid):
        raise Problem("项目标识需为 2-32 位小写字母、数字或 _- 组合")
    name = field(d, "name", "项目名称", 50)
    team = field(d, "team", "负责交付团队", 40)
    color = d.get("color", "blue")
    if color not in ("blue", "teal", "purple"):
        color = "blue"

    manager = field(d, "manager", "项目负责人", 40)
    if not has_role(ppl.get(manager), MANAGER):
        raise Problem("请选择拥有项目负责人角色的人员")
    owner = field(d, "owner", "默认开发负责人", 40)
    if not has_role(ppl.get(owner), DELIVERY):
        raise Problem("请选择拥有开发人员角色的人员")

    if db.execute("SELECT 1 FROM projects WHERE id=?", (pid,)).fetchone():
        db.execute(
            "UPDATE projects SET name=?, color=?, team=?, owner=?, manager=? WHERE id=?",
            (name, color, team, owner, manager, pid),
        )
    else:
        db.execute(
            "INSERT INTO projects(id,name,color,team,owner,manager) VALUES(?,?,?,?,?,?)",
            (pid, name, color, team, owner, manager),
        )
    return {"id": pid}


def admin_delete_project(db, actor, d):
    require_admin(db, actor)
    pid = field(d, "id", "项目标识", 32)
    if not db.execute("SELECT 1 FROM projects WHERE id=?", (pid,)).fetchone():
        raise Problem("项目不存在", 404)

    target_reqs = [
        (r["id"], json.loads(r["body"]))
        for r in db.execute("SELECT id, body FROM requests").fetchall()
        if json.loads(r["body"]).get("project") == pid
    ]
    target_base_ids = [
        b["id"]
        for b in db.execute("SELECT id, body FROM baselines").fetchall()
        if json.loads(b["body"]).get("project") == pid
    ]

    if (target_reqs or target_base_ids) and not bool(d.get("force", False)):
        raise Problem(
            f"该项目下共有 {len(target_reqs)} 条需求和 {len(target_base_ids)} 份范围基线, 请确认级联删除",
            409,
        )

    for rid, _ in target_reqs:
        db.execute("DELETE FROM requests WHERE id=?", (rid,))
    for bid in target_base_ids:
        db.execute("DELETE FROM baselines WHERE id=?", (bid,))
    db.execute("DELETE FROM projects WHERE id=?", (pid,))

    if target_reqs:
        referenced_fids = set()
        for row in db.execute("SELECT body FROM requests").fetchall():
            body = json.loads(row["body"])
            for a in body.get("attachments", []):
                referenced_fids.add(a["id"])
            for c in body.get("comments", []):
                for a in c.get("files", []):
                    referenced_fids.add(a["id"])
        for frow in db.execute("SELECT id FROM files").fetchall():
            if frow["id"] not in referenced_fids:
                db.execute("DELETE FROM files WHERE id=?", (frow["id"],))

    return {"ok": True, "deletedRequests": len(target_reqs), "deletedBaselines": len(target_base_ids)}
