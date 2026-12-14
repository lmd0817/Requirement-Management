"""Run locally with python server.py. Standard library and SQLite only."""

import argparse
import base64
import json
import mimetypes
import secrets
import sqlite3
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit

from access import (
    BUSINESS,
    MANAGER,
    can_read,
    has_role,
    manages,
    pages_for_user,
    present_request,
    project_catalog,
)
from accounts import authenticate, change_password, initialize_accounts, session_actor, session_key
from admin_ops import (
    admin_create_user,
    admin_delete_project,
    admin_handover_work,
    admin_overview,
    admin_reset_user_password,
    admin_save_project,
    admin_update_user,
    require_admin,
)
from demo import STATUS, seed_data, snapshot, stamp
from ops_tools import (
    create_sqlite_backup,
    list_backups,
    read_file_blob,
    save_file_blob,
    send_webhook_async,
    test_webhook_connection,
    validate_webhook_url,
)
from store import get_settings, initialize_store, list_users, people_map, project_map, set_settings
from workflow import Problem, actions, add_comment, field, new_record, run_command

ROOT = Path(__file__).resolve().parent
WEB_DIST = ROOT / "web_dist"
WEB = WEB_DIST if (WEB_DIST / "index.html").is_file() else (ROOT / "web")
DEFAULT_DB = ROOT / "data" / "prototype.sqlite"
INLINE_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".pdf"}


def pack(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def connect(path):
    db = sqlite3.connect(path, timeout=8)
    db.row_factory = sqlite3.Row
    return db


def initialize(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(connect(path)) as db, db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript(
            """
        CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS baselines (id TEXT PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, name TEXT NOT NULL, data BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, actor TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS revision (id INTEGER PRIMARY KEY CHECK(id=1), value INTEGER NOT NULL);
        INSERT OR IGNORE INTO revision VALUES(1,1);
        """
        )
        db.execute("BEGIN IMMEDIATE")
        initialize_store(db)
        initialize_accounts(db)
        if not db.execute("SELECT 1 FROM requests LIMIT 1").fetchone():
            rows, baselines = seed_data()
            db.executemany("INSERT INTO requests VALUES(?,?)", [(r["id"], pack(r)) for r in rows])
            db.executemany("INSERT INTO baselines VALUES(?,?)", [(b["id"], pack(b)) for b in baselines])


def rows(db, table):
    return [json.loads(r[0]) for r in db.execute("SELECT body FROM " + table)]


def save_attachments(db, d, uploads_dir):
    items = []
    if d.get("file"):
        items.append(d["file"])
    if isinstance(d.get("files"), list):
        items.extend(d["files"])
    if len(items) > 8:
        raise Problem("单次最多上传 8 个附件")
    external = get_settings(db).get("externalUploads", False)
    saved = []
    for item in items:
        if not isinstance(item, dict):
            continue
        name = field(item, "name", "附件名称", 200)
        blob = base64.b64decode(item["content"], validate=True)
        if len(blob) > 2097152:
            raise Problem(f"附件「{name}」超过 2 MB 上限")
        fid = secrets.token_hex(12)
        save_file_blob(db, fid, name, blob, uploads_dir, external=external)
        saved.append(dict(id=fid, name=name))
    return saved


class Handler(BaseHTTPRequestHandler):
    server_version = "DemandDesk/3"

    def _uploads_dir(self):
        return Path(self.server.db).parent / "uploads"

    def _backups_dir(self):
        return Path(self.server.db).parent / "backups"

    def respond(self, obj, status=200, ctype="application/json; charset=utf-8", headers=None):
        body = obj if isinstance(obj, bytes) else pack(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "same-origin")
        for key, val in (headers or {}).items():
            self.send_header(key, val)
        self.end_headers()
        self.wfile.write(body)

    def token(self):
        scheme, _, token = self.headers.get("Authorization", "").partition(" ")
        return token if scheme == "Bearer" else ""

    def actor(self, db):
        return session_actor(db, self.token())

    def do_GET(self):
        parsed = urlsplit(self.path)
        path = unquote(parsed.path)
        qs = parse_qs(parsed.query)
        try:
            if path.startswith("/api/"):
                with closing(connect(self.server.db)) as db, db:
                    who = self.actor(db)
                    if path == "/api/state":
                        db.execute("BEGIN")
                        ppl = people_map(db)
                        projs = project_map(db)
                        all_rows = rows(db, "requests")
                        by_id = {r["id"]: r for r in all_rows}
                        visible = [r for r in all_rows if can_read(who, r, ppl, projs)]
                        ids = {r["id"] for r in visible}
                        req = [
                            dict(present_request(who, r, ids, by_id, ppl, projs), actions=actions(r, who, ppl, projs))
                            for r in visible
                        ]
                        pages = pages_for_user(ppl[who])
                        bases = [b for b in rows(db, "baselines") if manages(who, b["project"], ppl, projs)]
                        acc_row = db.execute("SELECT username FROM accounts WHERE actor=?", (who,)).fetchone()
                        return self.respond(
                            dict(
                                workspaceVersion=3,
                                platformVersion=3,
                                me=who,
                                myUsername=acc_row["username"] if acc_row else who,
                                mustChangePassword=ppl[who].get("mustChangePassword", False),
                                users=list_users(db),
                                projects=project_catalog(who, visible, ppl, projs),
                                statuses=STATUS,
                                requests=req,
                                baselines=bases,
                                pages=pages,
                                home=pages[0],
                                canCreate=has_role(ppl[who], BUSINESS),
                                revision=db.execute("SELECT value FROM revision").fetchone()[0],
                            )
                        )
                    if path == "/api/admin/overview":
                        return self.respond(admin_overview(db, who))
                    if path == "/api/admin/settings":
                        require_admin(db, who)
                        return self.respond(dict(settings=get_settings(db), backups=list_backups(self._backups_dir())))
                    if path.startswith("/api/admin/backup/"):
                        require_admin(db, who)
                        bname = Path(path).name
                        target = (self._backups_dir() / bname).resolve()
                        if self._backups_dir().resolve() not in target.parents or not target.is_file():
                            raise Problem("备份文件不存在", 404)
                        return self.respond(
                            target.read_bytes(),
                            ctype="application/octet-stream",
                            headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(bname)}"},
                        )
                    if path.startswith("/api/files/"):
                        fid = path.split("/")[-1]
                        ppl = people_map(db)
                        projs = project_map(db)
                        has_access = any(
                            can_read(who, r, ppl, projs)
                            and (
                                any(a["id"] == fid for a in r.get("attachments", []))
                                or any(a["id"] == fid for c in r.get("comments", []) for a in c.get("files", []))
                            )
                            for r in rows(db, "requests")
                        )
                        if not has_access:
                            raise Problem("未找到该附件", 404)
                        loaded = read_file_blob(db, fid, self._uploads_dir())
                        if not loaded:
                            raise Problem("未找到该附件", 404)
                        fname, fbytes = loaded
                        ext = Path(fname).suffix.lower()
                        inline = qs.get("inline") == ["1"] and ext in INLINE_EXTS
                        ctype = (mimetypes.guess_type(fname)[0] or "application/octet-stream") if inline else "application/octet-stream"
                        disp = "inline" if inline else f"attachment; filename*=UTF-8''{quote(fname)}"
                        return self.respond(fbytes, ctype=ctype, headers={"Content-Disposition": disp})
                    raise Problem("接口不存在", 404)

            target = (WEB / (path.lstrip("/") or "index.html")).resolve()
            if WEB not in target.parents or not target.is_file():
                raise Problem("页面不存在", 404)
            typ = {".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".webp": "image/webp"}.get(target.suffix, "application/octet-stream")
            self.respond(target.read_bytes(), ctype=typ + "; charset=utf-8" if typ.startswith("text/") else typ)
        except Problem as exc:
            self.respond({"error": str(exc)}, exc.status)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def do_POST(self):
        try:
            if self.headers.get("Origin") and urlsplit(self.headers["Origin"]).netloc != self.headers.get("Host"):
                raise Problem("请求来源无效", 403)
            if not self.headers.get("Content-Type", "").startswith("application/json"):
                raise Problem("请使用 JSON 请求", 415)
            size = int(self.headers.get("Content-Length", 0))
            if size > 18000000:
                raise Problem("请求内容过大, 请减少单次上传文件数", 413)
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise Problem("请求格式不正确")
            with closing(connect(self.server.db)) as db, db:
                path = urlsplit(self.path).path
                if path == "/api/session":
                    result = authenticate(db, data)
                elif path == "/api/logout":
                    db.execute("DELETE FROM sessions WHERE token=?", (session_key(self.token()),))
                    result = {"ok": True}
                else:
                    db.execute("BEGIN IMMEDIATE")
                    actor = self.actor(db)
                    result = self.mutate(db, path, data, actor)
                    db.execute("UPDATE revision SET value=value+1 WHERE id=1")
            self.respond(result)
        except Problem as exc:
            self.respond({"error": str(exc)}, exc.status)
        except (ValueError, TypeError, KeyError):
            self.respond({"error": "请求数据格式错误，请检查输入"}, 400)
        except sqlite3.OperationalError:
            self.respond({"error": "存储暂时不可用，请稍后重试"}, 503)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def mutate(self, db, path, d, actor):
        ppl = people_map(db)
        projs = project_map(db)
        if path == "/api/password":
            change_password(db, actor, d.get("oldPassword"), d.get("newPassword"))
            return {"ok": True}
        if path == "/api/admin/users":
            return admin_create_user(db, actor, d)
        if path == "/api/admin/users/update":
            return admin_update_user(db, actor, d)
        if path == "/api/admin/users/reset-password":
            return admin_reset_user_password(db, actor, d)
        if path == "/api/admin/users/handover":
            return admin_handover_work(db, actor, d)
        if path == "/api/admin/projects":
            return admin_save_project(db, actor, d)
        if path == "/api/admin/projects/delete":
            return admin_delete_project(db, actor, d)
        if path == "/api/admin/settings":
            require_admin(db, actor)
            if "webhookUrl" in d:
                d["webhookUrl"] = validate_webhook_url(d["webhookUrl"])
            set_settings(db, d)
            return dict(ok=True, settings=get_settings(db))
        if path == "/api/admin/webhook-test":
            require_admin(db, actor)
            return test_webhook_connection(d.get("webhookUrl") or get_settings(db).get("webhookUrl", ""))
        if path == "/api/admin/backup":
            require_admin(db, actor)
            name, _ = create_sqlite_backup(self.server.db, self._backups_dir())
            return dict(ok=True, name=name, backups=list_backups(self._backups_dir()))
        if path == "/api/requests":
            if not has_role(ppl.get(actor), BUSINESS):
                raise Problem("业务人员可提交新需求", 403)
            number = db.execute("SELECT COALESCE(MAX(CAST(substr(id,5) AS INTEGER)),1000)+1 FROM requests").fetchone()[0]
            r = new_record(d, f"REQ-{number}", actor, people=ppl, projects=projs)
            r["attachments"].extend(save_attachments(db, d, self._uploads_dir()))
            db.execute("INSERT INTO requests VALUES(?,?)", (r["id"], pack(r)))
            send_webhook_async(get_settings(db), f"[Flowdesk] 新需求 {r['id']}「{r['title']}」由 {ppl[actor]['name']} 提交至 {projs[r['project']]['name']}")
            return {"id": r["id"]}
        if path == "/api/baselines":
            if not has_role(ppl.get(actor), MANAGER):
                raise Problem("由项目负责人确认本期范围", 403)
            p = d.get("project")
            if not manages(actor, p, ppl, projs):
                raise Problem("无权确认此项目的范围", 403)
            if d.get("revision") != db.execute("SELECT value FROM revision").fetchone()[0]:
                raise Problem("工作区数据已更新，请查看最新范围后再确认", 409)
            items = [snapshot(r) for r in rows(db, "requests") if r["project"] == p and r["scope"]]
            if not items:
                raise Problem("该项目当前没有已确认的需求")
            bid = "BL-%03d" % (db.execute("SELECT COUNT(*)+1 FROM baselines").fetchone()[0])
            b = dict(id=bid, project=p, name=field(d, "name", "范围名称", 80), at=stamp(), owner=actor, items=items)
            db.execute("INSERT INTO baselines VALUES(?,?)", (bid, pack(b)))
            return {"id": bid}
        if path.startswith("/api/requests/") and path.endswith("/comments"):
            rid = path.split("/")[-2]
            row = db.execute("SELECT body FROM requests WHERE id=?", (rid,)).fetchone()
            if not row:
                raise Problem("需求不存在", 404)
            r = json.loads(row[0])
            files = save_attachments(db, d, self._uploads_dir())
            comment = add_comment(r, actor, d.get("text", ""), files, people=ppl, projects=projs)
            db.execute("UPDATE requests SET body=? WHERE id=?", (pack(r), rid))
            return comment
        if path.startswith("/api/requests/"):
            rid = path.split("/")[-1]
            row = db.execute("SELECT body FROM requests WHERE id=?", (rid,)).fetchone()
            if not row:
                raise Problem("需求不存在", 404)
            r = json.loads(row[0])
            if not can_read(actor, r, ppl, projs):
                raise Problem("需求不存在或无权查看", 404)
            if d.get("version") != r["version"]:
                raise Problem("另一位成员已更新此单，请核对最新内容后再提交", 409)
            if d.get("cmd") == "link":
                if "link" not in actions(r, actor, ppl, projs):
                    raise Problem("当前角色或需求状态无法执行此操作", 403)
                target = d.get("related")
                if not target:
                    raise Problem("请选择关联原单")
                visited = {rid}
                while target:
                    if target in visited:
                        raise Problem("需求关联不能形成循环")
                    visited.add(target)
                    found = db.execute("SELECT body FROM requests WHERE id=?", (target,)).fetchone()
                    if not found:
                        raise Problem("关联需求不存在")
                    linked = json.loads(found[0])
                    if target == d["related"] and not can_read(actor, linked, ppl, projs):
                        raise Problem("关联需求不存在", 404)
                    target = linked["related"]
            cmd_name = d.get("cmd")
            run_command(r, actor, cmd_name, d, people=ppl, projects=projs)
            if cmd_name in ("supplement", "deliver"):
                r["attachments"].extend(save_attachments(db, d, self._uploads_dir()))
            db.execute("UPDATE requests SET body=? WHERE id=?", (pack(r), rid))
            if cmd_name in ("deliver", "return", "request_change", "impact"):
                send_webhook_async(get_settings(db), f"[Flowdesk] {r['id']}「{r['title']}」状态更新为「{r['status']}」(操作人: {ppl[actor]['name']})")
            return {"id": rid}
        raise Problem("接口不存在", 404)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1", help="监听地址, 多人局域网访问请传 0.0.0.0")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--db", type=Path, default=DEFAULT_DB)
    args = parser.parse_args()
    initialize(args.db)
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    server.db = args.db
    display_host = "127.0.0.1" if args.host == "0.0.0.0" else args.host
    print(f"需求管理平台 http://{display_host}:{server.server_port} (listen={args.host})", flush=True)
    server.serve_forever()
