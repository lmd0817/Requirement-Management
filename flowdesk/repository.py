"""持久化边界。生产使用 PostgreSQL JSONB，测试适配器使用 JSON 文本。"""

import json

from .domain.access import BUSINESS, DELIVERY, can_read, has_role, manages
from .domain.workflow import Problem


def is_demo(db):
    return getattr(db, "demo", False)


def document(db, value):
    if is_demo(db):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    from psycopg.types.json import Jsonb
    return Jsonb(value)


def unpack(row):
    value = row["body"]
    return json.loads(value) if isinstance(value, str) else value


def next_number(db, kind):
    row = db.execute(
        "UPDATE counters SET value=value+1 WHERE kind=%s RETURNING value", (kind,)
    ).fetchone()
    return row["value"]


def revision(db):
    return db.execute("SELECT value FROM revision WHERE id=1").fetchone()["value"]


def begin_write(db, path, data):
    if is_demo(db):
        db.execute("BEGIN IMMEDIATE")
        return
    db.execute("SET LOCAL lock_timeout = '8s'")
    # 管理操作与关联链写入独占工作区门锁。普通写共享此锁，并锁定相应单据。
    if path.startswith("/api/admin/") or data.get("cmd") == "link" or path == "/api/password":
        db.execute("SELECT pg_advisory_xact_lock(7162348)")
    else:
        db.execute("SELECT pg_advisory_xact_lock_shared(7162348)")


def load_request(db, rid, lock=False):
    sql = "SELECT body FROM requests WHERE id=%s"
    if lock and not is_demo(db):
        sql += " FOR UPDATE"
    row = db.execute(sql, (rid,)).fetchone()
    if not row:
        raise Problem("需求不存在或无权查看", 404)
    return unpack(row)


def save_request(db, record):
    db.execute("UPDATE requests SET body=%s WHERE id=%s", (document(db, record), record["id"]))


def visible_requests(db, actor, people, projects, fid=None):
    user = people[actor]
    if is_demo(db):
        rows = db.execute("SELECT body FROM requests ORDER BY rowid")
    else:
        # 先按可见范围缩小候选集，最终仍由业务权限规则裁决。
        developer = has_role(user, DELIVERY)
        pids = [pid for pid, project in projects.items()
                if manages(actor, pid, people, projects)
                or (developer and (project["team"] == user["team"] or actor in project["members"]))]
        terms = ["project_id = ANY(%s::text[])"]
        params = [pids]
        if developer or has_role(user, BUSINESS):
            terms.append("body->>'author'=%s")
            params.append(actor)
        if has_role(user, BUSINESS):
            terms.append("body->>'bizOwner'=%s")
            params.append(actor)
        if developer:
            terms.extend(["body->>'owner'=%s", "body->'tasks' @> %s"])
            params.extend([actor, document(db, [{"owner": actor}])])
        sql = "SELECT body FROM requests WHERE (" + " OR ".join(terms) + ")"
        if fid:
            sql += " AND (body->'attachments' @> %s OR body->'comments' @> %s)"
            params.extend([document(db, [{"id": fid}]), document(db, [{"files": [{"id": fid}]}])])
        rows = db.execute(sql + " ORDER BY body->>'created' DESC,id DESC", params)
    return [r for r in map(unpack, rows) if can_read(actor, r, people, projects)]


def related_progress(db, missing):
    if not missing:
        return {}
    if is_demo(db):
        return {r["id"]: r for r in map(unpack, db.execute("SELECT body FROM requests"))
                if r["id"] in missing}
    rows = db.execute(
        "SELECT id,body->>'status' AS status,body->>'due' AS due FROM requests WHERE id=ANY(%s)",
        (list(missing),),
    )
    return {row["id"]: row for row in rows}


def project_baselines(db, managed):
    if not managed:
        return []
    if is_demo(db):
        return [b for b in map(unpack, db.execute("SELECT body FROM baselines")) if b["project"] in managed]
    return list(map(unpack, db.execute(
        "SELECT body FROM baselines WHERE project_id=ANY(%s) ORDER BY body->>'at',id", (list(managed),)
    )))


def scoped_requests(db, project):
    if is_demo(db):
        rows = db.execute("SELECT body FROM requests")
    else:
        rows = db.execute("SELECT body FROM requests WHERE project_id=%s ORDER BY id", (project,))
    return [r for r in map(unpack, rows) if r["project"] == project and r["scope"]
            and r.get("mode", "legacy") in ("legacy", "managed")]
