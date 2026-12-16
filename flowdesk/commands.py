"""业务命令。所有变更与审计、幂等记录在同一事务中提交。"""

import hashlib
import json

from . import admin
from .directory import get_settings, people_map, project_map, set_settings
from .domain.access import BUSINESS, can_read, has_role, manages
from .display import save_display
from .domain import workflow
from .domain.records import event, snapshot, stamp
from .domain.workflow import Problem, actions, add_comment, field, new_record, run_command
from .files import save_attachments
from .notifications import validate_webhook_url
from .repository import (
    document, is_demo, load_request, next_number, revision, save_request, scoped_requests,
)
from .security import change_password

ADMIN_ACTIONS = {
    "/api/admin/users": admin.admin_create_user,
    "/api/admin/users/update": admin.admin_update_user,
    "/api/admin/users/reset-password": admin.admin_reset_user_password,
    "/api/admin/users/handover": admin.admin_handover_work,
    "/api/admin/projects": admin.admin_save_project,
    "/api/admin/projects/delete": admin.admin_delete_project,
}


def create_request(db, actor, data, people, projects, messages):
    if not has_role(people[actor], BUSINESS):
        raise Problem("业务人员可提交新需求", 403)
    key = field(data, "clientRequestId", "提交标识", 100, required=False)
    if key:
        digest = hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
        if not is_demo(db):
            db.execute("SELECT pg_advisory_xact_lock(713, hashtext(%s))", (actor + ":" + key,))
        previous = db.execute(
            "SELECT request_id,digest FROM idempotency WHERE actor=%s AND key=%s", (actor, key)
        ).fetchone()
        if previous:
            if previous["digest"] != digest:
                raise Problem("同一提交标识对应不同内容，请重新核对", 409)
            return {"id": previous["request_id"], "replayed": True}
    rid = f"REQ-{next_number(db, 'request')}"
    record = new_record(data, rid, actor, people=people, projects=projects)
    record["attachments"] = save_attachments(db, data)
    db.execute("INSERT INTO requests(id,body) VALUES(%s,%s)", (rid, document(db, record)))
    if key:
        db.execute(
            "INSERT INTO idempotency(actor,key,digest,request_id) VALUES (%s,%s,%s,%s)",
            (actor, key, digest, rid),
        )
    messages.append(f"[Flowdesk] 新需求 {rid}「{record['title']}」由 {people[actor]['name']} "
                    f"提交至 {projects[record['project']]['name']}")
    return {"id": rid}


def capture_baseline(db, actor, data, people, projects):
    pid = data.get("project")
    if not manages(actor, pid, people, projects):
        raise Problem("无权确认此项目的范围", 403)
    lock = "" if is_demo(db) else " FOR UPDATE"
    project = db.execute(
        "SELECT scope_version FROM projects WHERE id=%s" + lock, (pid,)
    ).fetchone()
    if "scopeVersion" in data:
        stale = data["scopeVersion"] != project["scope_version"]
    else:
        stale = data.get("revision") != revision(db)
    if stale:
        raise Problem("项目范围已更新，请查看最新范围后再确认", 409)
    items = [snapshot(r) for r in scoped_requests(db, pid)]
    if not items:
        raise Problem("该项目当前没有已确认的需求")
    bid = f"BL-{next_number(db, 'baseline'):03d}"
    baseline = dict(id=bid, project=pid, name=field(data, "name", "范围名称", 80),
                    at=stamp(), owner=actor, items=items)
    db.execute("INSERT INTO baselines(id,body) VALUES(%s,%s)", (bid, document(db, baseline)))
    db.execute("UPDATE projects SET scope_version=scope_version+1 WHERE id=%s", (pid,))
    return {"id": bid}


def validate_link(db, actor, record, data, people, projects):
    if "link" not in actions(record, actor, people, projects):
        raise Problem("当前角色或需求状态无法执行此操作", 403)
    first = target = field(data, "related", "关联原单", 32)
    visited = {record["id"]}
    while target:
        if target in visited:
            raise Problem("需求关联不能形成循环")
        visited.add(target)
        linked = load_request(db, target)
        if target == first and not can_read(actor, linked, people, projects):
            raise Problem("关联需求不存在", 404)
        target = linked.get("related")


def convert_change(db, source, data, actor, people, projects, messages):
    """在原单锁内创建下期需求和双向关联，版本冲突时两者一起回滚。"""
    if "convert" not in actions(source, actor, people, projects):
        raise Problem("无可转单的变更或无权办理", 403)
    change = next((c for c in source["changes"] if str(c["id"]) == str(data.get("item"))), None)
    if not change or change["status"] != "放到下期" or change.get("nextId"):
        raise Problem("变更已转单或不在下期列表中", 409)
    author = source.get("bizOwner") or source["author"]
    if not has_role(people.get(author), BUSINESS) or not people[author]["active"]:
        raise Problem("请先完成业务经办人交接")
    payload = dict(project=source["project"], policyVersion=data.get("policyVersion"),
                   preferred=data.get("preferred", ""), title=data.get("title") or change["proposal"][:100],
                   description=change["proposal"], originalExpectation=change["acceptance"],
                   wanted=data.get("wanted", ""), priority=source["priority"])
    rid = f"REQ-{next_number(db, 'request')}"
    new = new_record(payload, rid, author, people=people, projects=projects)
    new["origin"] = dict(id=source["id"], change=change["id"])
    new["events"][0] = event(actor, "将下期变更转为新需求")
    db.execute("INSERT INTO requests(id,body) VALUES(%s,%s)", (rid, document(db, new)))
    change["nextId"] = rid
    source["version"] += 1
    source["updated"] = stamp()
    source["events"].append(event(actor, "下期变更已转单", source["updated"]))
    messages.append(f"[Flowdesk] 下期需求 {rid} 已创建")
    return dict(id=source["id"], nextId=rid)


def update_request(db, actor, path, data, people, projects, messages):
    parts = path.split("/")
    comment = len(parts) == 5 and parts[-1] == "comments"
    if not comment and len(parts) != 4:
        raise Problem("接口不存在", 404)
    rid = parts[3]
    record = load_request(db, rid, lock=True)
    if not can_read(actor, record, people, projects):
        raise Problem("需求不存在或无权查看", 404)
    workflow.reconcile(record, people, projects)
    if comment:
        result = add_comment(record, actor, data.get("text", ""), save_attachments(db, data),
                             people=people, projects=projects)
    else:
        if data.get("version") != record["version"]:
            raise Problem("另一位成员已更新此单，请核对最新内容后再提交", 409)
        cmd = data.get("cmd")
        if cmd == "convert":
            result = convert_change(db, record, data, actor, people, projects, messages)
            save_request(db, record)
            return result
        if cmd == "link":
            validate_link(db, actor, record, data, people, projects)
        run_command(record, actor, cmd, data, people=people, projects=projects)
        if cmd in ("supplement", "deliver"):
            uploaded = save_attachments(db, data)
            record["attachments"].extend(uploaded)
            if cmd == "deliver" and record.get("rounds"):
                record["rounds"][-1]["files"] = uploaded
        if record["events"][-1].get("scopeChanged"):
            db.execute("UPDATE projects SET scope_version=scope_version+1 WHERE id=%s",
                       (record["project"],))
        if cmd in ("deliver", "return", "request_change", "impact"):
            messages.append(f"[Flowdesk] {rid}「{record['title']}」状态更新为「{record['status']}」"
                            f"（操作人 {people[actor]['name']}）")
        result = {"id": rid}
    save_request(db, record)
    return result


def execute(db, path, data, actor, token, messages):
    if path == "/api/password":
        change_password(db, actor, data.get("oldPassword"), data.get("newPassword"), token)
        return {"ok": True}
    if path in ADMIN_ACTIONS:
        return ADMIN_ACTIONS[path](db, actor, data)
    if path.startswith("/api/admin/"):
        admin.require_admin(db, actor)
        if path == "/api/admin/display":
            return save_display(db, data)
        if path == "/api/admin/users/suspend":
            return admin.admin_suspend_user(db, actor, data)
        if path == "/api/admin/users/recover":
            return admin.admin_recover_work(db, actor, data)
        if path == "/api/admin/settings":
            admin.check_version(db, get_settings(db), data)
            if not is_demo(db) and data.get("externalUploads"):
                raise Problem("生产附件统一保存在 PostgreSQL")
            if "webhookUrl" in data:
                data["webhookUrl"] = validate_webhook_url(data["webhookUrl"])
            set_settings(db, data)
            return dict(ok=True, settings=get_settings(db))
        if path == "/api/admin/backup" and is_demo(db):
            return db.backup_demo()
        raise Problem("接口不存在", 404)
    people, projects = people_map(db), project_map(db)
    if path == "/api/requests":
        return create_request(db, actor, data, people, projects, messages)
    if path == "/api/baselines":
        return capture_baseline(db, actor, data, people, projects)
    if path.startswith("/api/requests/"):
        return update_request(db, actor, path, data, people, projects, messages)
    raise Problem("接口不存在", 404)
