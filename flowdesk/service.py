"""API 共享事务边界。仅在提交成功后投递通知。"""

import json
from urllib.parse import urlsplit

from .admin import admin_overview, require_admin
from .commands import execute
from .directory import get_settings
from .domain.workflow import Problem
from .files import MAX_BODY, attachment
from .notifications import send_webhook_async, test_webhook_connection
from .queries import workspace
from .repository import begin_write, is_demo
from .security import authenticate, session_key, session_user


def parse_payload(headers, body):
    if len(body) > MAX_BODY:
        raise Problem("请求内容过大，请减少单次上传文件数", 413)
    origin = headers.get("Origin")
    if origin and urlsplit(origin).netloc != headers.get("Host"):
        raise Problem("请求来源无效", 403)
    if not headers.get("Content-Type", "").startswith("application/json"):
        raise Problem("请使用 JSON 请求", 415)
    data = json.loads(body)
    if not isinstance(data, dict):
        raise Problem("请求格式不正确")
    return data


def read(db, path, token, query):
    if path == "/api/config":
        return {"demo": is_demo(db)}
    db.execute("BEGIN" if is_demo(db) else "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
    session = session_user(db, token, allow_pending=path == "/api/state")
    actor = session["actor"]
    if path == "/api/state":
        return workspace(db, session, query.get("since"), query.get("clock"))
    if path == "/api/admin/overview":
        return admin_overview(db, actor)
    if path == "/api/admin/settings":
        require_admin(db, actor)
        return dict(settings=get_settings(db), database="sqlite" if is_demo(db) else "postgresql",
                    backups=db.backups() if is_demo(db) else [])
    if path.startswith("/api/admin/backup/") and is_demo(db):
        require_admin(db, actor)
        return db.download_backup(path.rsplit("/", 1)[1])
    if path.startswith("/api/files/"):
        return attachment(db, actor, path.split("/")[-1], query.get("inline") == "1")
    raise Problem("接口不存在", 404)


def write(db, path, data, token, messages):
    if path == "/api/session":
        if is_demo(db):
            db.execute("BEGIN IMMEDIATE")
        try:
            return authenticate(db, data)
        except Problem:
            db.commit()  # 失败计数独立于业务事务。
            raise
    if path == "/api/logout":
        db.execute("DELETE FROM sessions WHERE token=%s", (session_key(token),))
        return {"ok": True}
    begin_write(db, path, data)
    actor = session_user(db, token, allow_pending=path == "/api/password")["actor"]
    result = execute(db, path, data, actor, token, messages)
    if not result.get("replayed"):
        db.execute("UPDATE revision SET value=value+1 WHERE id=1")
        if path.startswith("/api/admin/") or path == "/api/password":
            target = str(result.get("id") or data.get("id") or data.get("fromUser") or actor)
            db.execute("INSERT INTO audit_log(actor,action,target) VALUES(%s,%s,%s)",
                       (actor, path, target[:80]))
    return result


def dispatch(connection, path, headers, query=None, body=None):
    scheme, _, token = headers.get("Authorization", "").partition(" ")
    if scheme != "Bearer":
        token = ""
    messages = []
    try:
        data = parse_payload(headers, body) if body is not None else None
        if path == "/api/admin/webhook-test" and data is not None:
            with connection() as db:
                user = session_user(db, token)
                require_admin(db, user["actor"])
                url = data.get("webhookUrl") or get_settings(db)["webhookUrl"]
            return test_webhook_connection(url)
        with connection() as db:
            if data is None:
                return read(db, path, token, query or {})
            result = write(db, path, data, token, messages)
            settings = get_settings(db) if messages else None
    except (ValueError, TypeError, KeyError, RecursionError):
        raise Problem("请求数据格式错误，请检查输入", 400)
    for message in messages:
        send_webhook_async(settings, message)
    return result
