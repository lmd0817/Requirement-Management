"""将停写后的 Flowdesk SQLite 快照一次性导入空 PostgreSQL 工作区。"""

import argparse
import hashlib
import hmac
import json
import re
import secrets
import sqlite3
from contextlib import closing
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

from .database import connect, migrate
from .demo import DEMO_ACCOUNTS
from .domain.access import ADMIN, PAGES_BY_ROLE
from .security import derive, read_admin_password


def _open_snapshot(path):
    # immutable 保证 SQLite 不会创建共享内存或日志文件。避免忽略未合并的 WAL。
    path = path.resolve(strict=True)
    for suffix in ("-wal", "-journal"):
        journal = path.with_name(path.name + suffix)
        if journal.exists() and journal.stat().st_size:
            raise ValueError("快照旁仍有未合并的日志，请使用停止写入后的 SQLite 完整备份")
    db = sqlite3.connect(path.as_uri() + "?mode=ro&immutable=1", uri=True)
    db.row_factory = sqlite3.Row
    return db


def _require_empty(db):
    db.execute(
        """LOCK TABLE users, accounts, sessions, projects, requests, baselines, files,
           settings, idempotency, login_failures, revision, counters, audit_log
           IN SHARE ROW EXCLUSIVE MODE"""
    )
    if db.execute(
        """SELECT 1 FROM users UNION ALL SELECT 1 FROM accounts
           UNION ALL SELECT 1 FROM sessions UNION ALL SELECT 1 FROM projects
           UNION ALL SELECT 1 FROM requests UNION ALL SELECT 1 FROM baselines
           UNION ALL SELECT 1 FROM files UNION ALL SELECT 1 FROM settings
           UNION ALL SELECT 1 FROM idempotency UNION ALL SELECT 1 FROM login_failures
           UNION ALL SELECT 1 FROM audit_log UNION ALL SELECT 1 FROM revision WHERE value <> 1
           UNION ALL SELECT 1 FROM counters
             WHERE (kind, value) NOT IN (('request', 1000), ('baseline', 0))
           LIMIT 1"""
    ).fetchone():
        raise ValueError("仅允许导入空工作区，目标数据库已有数据")


def _copy_people(src, db, password):
    accounts = {a["actor"]: a for a in src.execute("SELECT * FROM accounts")}
    if "admin" not in accounts or accounts["admin"]["username"] != "admin":
        raise ValueError("源库缺少标准管理员账号，请先核实旧库版本")
    disabled = 0
    count = 0
    for user in src.execute("SELECT * FROM users"):
        uid = user["id"]
        account = accounts.pop(uid, None)
        if not account:
            raise ValueError(f"用户缺少登录账号 {uid}")
        active, reset = user["active"], user["must_change_password"]
        roles = json.loads(user["roles"]) or [user["role"]]
        if not isinstance(roles, list) or not all(
            isinstance(role, str) and role in PAGES_BY_ROLE for role in roles
        ):
            raise ValueError(f"用户角色格式不正确 {uid}")
        salt, verifier = account["salt"], account["verifier"]
        if uid == "admin":
            if ADMIN not in roles:
                raise ValueError("源库 admin 没有管理员角色")
            active, reset = 1, 1
            salt = secrets.token_bytes(16)
            verifier = derive(password, salt)
        elif uid in DEMO_ACCOUNTS and hmac.compare_digest(
            verifier, derive(DEMO_ACCOUNTS[uid][1], salt)
        ):
            # 即使之后误点启用，也不能用公开的体验口令登录。
            active, reset = 0, 1
            salt, verifier = secrets.token_bytes(16), secrets.token_bytes(32)
            disabled += 1
        db.execute(
            """INSERT INTO users
               (id, name, role, roles, team, color, active, must_change_password, created_at)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (uid, user["name"], user["role"], json.dumps(roles, ensure_ascii=False),
             user["team"], user["color"], active, reset, user["created_at"]),
        )
        db.execute(
            "INSERT INTO accounts (username, actor, salt, verifier) VALUES (%s, %s, %s, %s)",
            (account["username"], uid, salt, verifier),
        )
        count += 1
    if accounts:
        raise ValueError("源库存在无对应用户的登录账号")
    return {"users": count, "disabledDemoAccounts": disabled}


def _copy_files(src, db, uploads):
    copied = set()
    for f in src.execute("SELECT id, name, data FROM files"):
        fid, data = f["id"], f["data"]
        if not re.fullmatch(r"[A-Za-z0-9_-]+", fid):
            raise ValueError("附件编号格式无效")
        path = uploads / fid
        if path.is_symlink() or path.resolve().parent != uploads:
            raise ValueError(f"外置附件路径无效 {fid}")
        if path.is_file():
            content = path.read_bytes()
            if data and data != content:
                raise ValueError(f"外置附件与库内副本不一致 {fid}")
            data = content
        if not data:
            # 旧版用空 BLOB 表示外置文件，无法区分零字节的库内附件。失败优先于静默丢失。
            raise ValueError(f"附件内容为空，请提供外置文件或核对零字节附件 {fid}")
        saved = db.execute(
            """INSERT INTO files (id, name, data) VALUES (%s, %s, %s)
               RETURNING sha256(data) AS digest""", (fid, f["name"], data),
        ).fetchone()
        if saved["digest"] != hashlib.sha256(data).digest():
            raise ValueError(f"附件 SHA-256 校验失败 {fid}")
        copied.add(fid)
    return copied


def _number(value, prefix):
    match = re.fullmatch(prefix + r"-([0-9]+)", value or "")
    return int(match.group(1)) if match else 0


def _copy_records(src, db, uploads, request_floor, baseline_floor):
    projects = 0
    for p in src.execute("SELECT id, name, color, team, owner, manager FROM projects"):
        db.execute(
            """INSERT INTO projects (id, name, color, team, owner, manager)
               VALUES (%s, %s, %s, %s, %s, %s)""", tuple(p),
        )
        projects += 1
    files = _copy_files(src, db, uploads)
    request_floor = max(1000, request_floor)
    baseline_floor = max(0, baseline_floor)
    requests = baselines = 0
    for r in src.execute("SELECT id, body FROM requests"):
        body = json.loads(r["body"])
        refs = list(body.get("attachments", []))
        for comment in body.get("comments", []):
            refs.extend(comment.get("files", []))
        if any(ref["id"] not in files for ref in refs):
            raise ValueError(f"需求 {r['id']} 引用了文件表中不存在的附件")
        db.execute(
            "INSERT INTO requests (id, body) VALUES (%s, %s)", (r["id"], Jsonb(body)),
        )
        request_floor = max(request_floor, _number(r["id"], "REQ"), _number(body.get("related"), "REQ"))
        requests += 1
    for b in src.execute("SELECT id, body FROM baselines"):
        body = json.loads(b["body"])
        db.execute(
            "INSERT INTO baselines (id, body) VALUES (%s, %s)", (b["id"], Jsonb(body)),
        )
        for item in body["items"]:
            request_floor = max(request_floor, _number(item["id"], "REQ"))
        baseline_floor = max(baseline_floor, _number(b["id"], "BL"))
        baselines += 1
    db.execute("UPDATE counters SET value=%s WHERE kind='request'", (request_floor,))
    db.execute("UPDATE counters SET value=%s WHERE kind='baseline'", (baseline_floor,))
    return {
        "projects": projects, "requests": requests, "baselines": baselines,
        "verifiedFiles": len(files), "requestFloor": request_floor, "baselineFloor": baseline_floor,
    }


def import_sqlite(db, source, *, uploads=None, request_floor=1000, baseline_floor=0):
    """所有校验和写入共用一个目标事务，任一步失败均可完整回滚。"""
    source = Path(source)
    uploads = Path(uploads or source.parent / "uploads").resolve()
    with closing(_open_snapshot(source)) as src, db.transaction():
        if src.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise ValueError("源库未通过 SQLite 完整性检查")
        migrate(db)
        _require_empty(db)
        summary = _copy_people(src, db, read_admin_password())
        summary.update(_copy_records(src, db, uploads, request_floor, baseline_floor))
        # 会话、旧通知地址和外置存储开关均不沿用。避免在演练时意外通知业务群。
        db.execute("INSERT INTO settings (key, value) VALUES ('webhook_enabled', 'false')")
        db.execute(
            "INSERT INTO audit_log (actor, action, target) VALUES ('system', 'import_sqlite', 'workspace')"
        )
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="完整且已停写的 v3 SQLite 快照")
    parser.add_argument("--uploads", type=Path, help="同一时间点的上传目录，默认快照旁的 uploads")
    parser.add_argument("--request-floor", type=int, default=1000, help="历史最高已用需求数字编号")
    parser.add_argument("--baseline-floor", type=int, default=0, help="历史最高已用基线数字编号")
    args = parser.parse_args()
    try:
        with connect() as db:
            summary = import_sqlite(db, **vars(args))
    except psycopg.Error as exc:
        # 避免将数据库异常中的失败行、凭据和业务字段写入终端。
        parser.error(f"PostgreSQL 导入失败，事务未提交。错误码 {exc.sqlstate or type(exc).__name__}")
    except (KeyError, IndexError, TypeError, AttributeError):
        parser.error("源库数据结构不符合 v3 格式，请核对用户、单据和附件")
    except (sqlite3.Error, OSError, RuntimeError, ValueError) as exc:
        parser.error(str(exc))
    print("导入成功，管理员首次登录须改密。请重置并核对已停用的演示账号。")
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main()
