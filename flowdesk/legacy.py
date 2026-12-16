"""SQLite 仅用于离线旧库工具及临时回归环境。本模块不打入生产镜像。"""

import json
import mimetypes
import secrets
import sqlite3
from contextlib import closing, contextmanager
from datetime import datetime
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from .demo import DEMO_ACCOUNTS, PROJECTS, USERS, seed_data
from .directory import DEFAULT_SETTINGS
from .domain.records import ZONE, stamp
from .domain.workflow import Problem
from .files import MAX_BODY
from .repository import unpack
from .security import derive
from .service import dispatch


class DemoConnection(sqlite3.Connection):
    demo = True

    def execute(self, query, parameters=()):
        return super().execute(query.replace("%s", "?"), parameters)

    @property
    def uploads(self):
        return self.path.parent / "uploads"

    def backups(self):
        return list_backups(self.path.parent / "backups")

    def backup_demo(self):
        name, _ = create_sqlite_backup(self.path, self.path.parent / "backups")
        return dict(ok=True, name=name, backups=self.backups())

    def download_backup(self, name):
        if name not in {b["name"] for b in self.backups()}:
            raise Problem("备份不存在", 404)
        return (self.path.parent / "backups" / name).read_bytes(), "application/octet-stream", {}


def connect(path):
    db = sqlite3.connect(path, timeout=8, factory=DemoConnection)
    db.row_factory = sqlite3.Row
    db.path = path
    return db


@contextmanager
def session(path):
    with closing(connect(path)) as db, db:
        yield db


def initialize(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with session(path) as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript("""
        CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS baselines (id TEXT PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, name TEXT NOT NULL, data BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, actor TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS accounts (username TEXT PRIMARY KEY, actor TEXT UNIQUE, salt BLOB, verifier BLOB);
        CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, role TEXT, roles TEXT,
            team TEXT, color TEXT, active INTEGER, must_change_password INTEGER, created_at TEXT,
            version INTEGER DEFAULT 1);
        CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT, color TEXT, team TEXT,
            owner TEXT, manager TEXT, version INTEGER DEFAULT 1, scope_version INTEGER DEFAULT 1);
        CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
        CREATE TABLE IF NOT EXISTS revision (id INTEGER PRIMARY KEY, value INTEGER);
        CREATE TABLE IF NOT EXISTS counters (kind TEXT PRIMARY KEY, value INTEGER);
        CREATE TABLE IF NOT EXISTS idempotency (actor TEXT, key TEXT, digest TEXT, request_id TEXT, PRIMARY KEY(actor,key));
        CREATE TABLE IF NOT EXISTS audit_log (actor TEXT, action TEXT, target TEXT);
        CREATE TABLE IF NOT EXISTS login_failures (username TEXT PRIMARY KEY, fails INTEGER, locked_until INTEGER);
        INSERT OR IGNORE INTO revision VALUES(1,1);
        """)
        db.execute("BEGIN IMMEDIATE")
        if not any(col["name"] == "expires_at" for col in db.execute("PRAGMA table_info(sessions)")):
            db.execute("ALTER TABLE sessions ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0")
        project_columns = {c["name"] for c in db.execute("PRAGMA table_info(projects)")}
        for column, spec in {
            "mode": "TEXT NOT NULL DEFAULT 'legacy'",
            "members": "TEXT NOT NULL DEFAULT '[]'",
            "proxy": "TEXT",
            "proxy_until": "TEXT NOT NULL DEFAULT ''",
            "hours": "INTEGER NOT NULL DEFAULT 24",
            "transfer_hours": "INTEGER NOT NULL DEFAULT 24",
            "history": "TEXT NOT NULL DEFAULT '[]'",
        }.items():
            if column not in project_columns:
                db.execute(f"ALTER TABLE projects ADD COLUMN {column} {spec}")
        if db.execute("SELECT 1 FROM counters LIMIT 1").fetchone():
            return
        for person in USERS + [dict(id="admin", name="系统管理员", role="系统管理员", team="系统运维部", color="indigo")]:
            db.execute("INSERT INTO users VALUES(?,?,?,?,?,?,1,0,?,1)",
                       (person["id"], person["name"], person["role"], json.dumps([person["role"]]),
                        person["team"], person["color"], stamp()))
            name, password = DEMO_ACCOUNTS[person["id"]]
            salt = secrets.token_bytes(16)
            db.execute("INSERT INTO accounts VALUES(?,?,?,?)", (name, person["id"], salt, derive(password, salt)))
        for p in PROJECTS:
            db.execute("INSERT INTO projects(id,name,color,team,owner,manager) VALUES(?,?,?,?,?,?)",
                       (p["id"], p["name"], p["color"], p["team"], p["owner"], p["manager"]))
        if not db.execute("SELECT 1 FROM requests LIMIT 1").fetchone():
            rows, baselines = seed_data()
            db.executemany("INSERT INTO requests VALUES(?,?)", [(r["id"], json.dumps(r)) for r in rows])
            db.executemany("INSERT INTO baselines VALUES(?,?)", [(b["id"], json.dumps(b)) for b in baselines])
        db.executemany("INSERT INTO counters VALUES(?,?)", [("request",1048), ("baseline",3)])
        db.executemany("INSERT INTO settings VALUES(?,?)", DEFAULT_SETTINGS.items())


def create_sqlite_backup(db_path, backup_dir):
    """使用 SQLite backup API 执行一致性在线热备份."""
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp_str = datetime.now(ZONE).strftime("%Y%m%d-%H%M%S")
    filename = f"flowdesk-backup-{stamp_str}.sqlite"
    dest = backup_dir / filename
    src = sqlite3.connect(db_path, timeout=8)
    dst = sqlite3.connect(dest)
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    return filename, dest


def list_backups(backup_dir):
    if not backup_dir.exists():
        return []
    files = sorted(backup_dir.glob("flowdesk-backup-*.sqlite"), reverse=True)
    return [
        {
            "name": f.name,
            "size": f.stat().st_size,
            "modified": datetime.fromtimestamp(f.stat().st_mtime, ZONE).isoformat(timespec="seconds"),
        }
        for f in files[:20]
    ]


def delete_demo_project(db, pid, force):
    target_reqs = [
        (r["id"], unpack(r))
        for r in db.execute("SELECT id, body FROM requests").fetchall()
        if unpack(r).get("project") == pid
    ]
    target_base_ids = [
        b["id"]
        for b in db.execute("SELECT id, body FROM baselines").fetchall()
        if unpack(b).get("project") == pid
    ]

    if (target_reqs or target_base_ids) and not force:
        raise Problem(
            f"该项目下共有 {len(target_reqs)} 条需求和 {len(target_base_ids)} 份范围基线, 请确认级联删除",
            409,
        )

    for rid, _ in target_reqs:
        db.execute("DELETE FROM requests WHERE id=%s", (rid,))
    for bid in target_base_ids:
        db.execute("DELETE FROM baselines WHERE id=%s", (bid,))
    db.execute("DELETE FROM projects WHERE id=%s", (pid,))

    if target_reqs:
        referenced_fids = set()
        for row in db.execute("SELECT body FROM requests").fetchall():
            body = unpack(row)
            for a in body.get("attachments", []):
                referenced_fids.add(a["id"])
            for c in body.get("comments", []):
                for a in c.get("files", []):
                    referenced_fids.add(a["id"])
        for frow in db.execute("SELECT id FROM files").fetchall():
            if frow["id"] not in referenced_fids:
                db.execute("DELETE FROM files WHERE id=%s", (frow["id"],))

    return {"ok": True, "deletedRequests": len(target_reqs), "deletedBaselines": len(target_base_ids)}


WEB = Path(__file__).resolve().parents[1] / "web_dist"


class Handler(BaseHTTPRequestHandler):
    """测试夹具只在测试代码选定的临时回环端口监听。"""

    def respond(self, value, status=200):
        if isinstance(value, tuple):
            body, mime, headers = value
        else:
            body, mime, headers = json.dumps(value, ensure_ascii=False).encode(), "application/json", {}
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        for k, v in headers.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlsplit(self.path)
        path = unquote(parsed.path)
        try:
            if path.startswith("/api/"):
                args = {k: v[0] for k, v in parse_qs(parsed.query).items()}
                self.respond(dispatch(lambda: session(self.server.db), path, self.headers, args))
                return
            target = (WEB / (path.lstrip("/") or "index.html")).resolve()
            if WEB not in target.parents or not target.is_file():
                raise Problem("页面不存在", 404)
            mime = {".js": "text/javascript", ".css": "text/css", ".html": "text/html"}.get(
                target.suffix, mimetypes.guess_type(target.name)[0] or "application/octet-stream")
            self.respond((target.read_bytes(), mime, {}))
        except Problem as exc:
            self.respond({"error": str(exc)}, exc.status)

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 <= size <= MAX_BODY:
                raise Problem("请求内容过大", 413)
            self.respond(dispatch(lambda: session(self.server.db), urlsplit(self.path).path,
                                  self.headers, body=self.rfile.read(size)))
        except Problem as exc:
            self.respond({"error": str(exc)}, exc.status)
