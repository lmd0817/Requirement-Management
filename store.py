"""SQLite 组织用户、项目与系统配置动态仓储, 支持多角色与老库零损迁移."""

import json
from demo import PROJECT, PROJECTS, USERS, stamp

_SEEDED_PROJECTS = {p["id"]: p.copy() for p in PROJECTS}

ADMIN_USER = dict(
    id="admin",
    name="系统管理员",
    role="系统管理员",
    roles=["系统管理员"],
    team="系统运维部",
    color="indigo",
)

DEFAULT_SETTINGS = {
    "webhook_enabled": "false",
    "webhook_url": "",
    "external_uploads": "false",
}


def _parse_roles(raw_roles, fallback_role):
    if raw_roles:
        try:
            parsed = json.loads(raw_roles)
            if isinstance(parsed, list) and parsed:
                return [str(x) for x in parsed]
        except ValueError:
            pass
    return [fallback_role] if fallback_role else []


def initialize_store(db):
    """创建与平滑升级 users / projects / settings 表."""
    db.execute(
        """CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            role TEXT NOT NULL,
            roles TEXT NOT NULL DEFAULT '[]',
            team TEXT NOT NULL,
            color TEXT NOT NULL,
            active INTEGER NOT NULL DEFAULT 1,
            must_change_password INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        )"""
    )
    cols = [c[1] for c in db.execute("PRAGMA table_info(users)").fetchall()]
    if "roles" not in cols:
        db.execute("ALTER TABLE users ADD COLUMN roles TEXT NOT NULL DEFAULT '[]'")
        for row in db.execute("SELECT id, role FROM users").fetchall():
            db.execute(
                "UPDATE users SET roles=? WHERE id=?",
                (json.dumps([row["role"]], ensure_ascii=False), row["id"]),
            )
    if "must_change_password" not in cols:
        db.execute(
            "ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0"
        )

    db.execute(
        """CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            color TEXT NOT NULL,
            team TEXT NOT NULL,
            owner TEXT NOT NULL,
            manager TEXT NOT NULL
        )"""
    )
    db.execute(
        """CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )"""
    )
    for k, v in DEFAULT_SETTINGS.items():
        db.execute("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)", (k, v))

    now = stamp()
    if not db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
        for u in USERS:
            roles_json = json.dumps([u["role"]], ensure_ascii=False)
            db.execute(
                "INSERT INTO users(id,name,role,roles,team,color,active,must_change_password,created_at) VALUES(?,?,?,?,?,?,1,0,?)",
                (u["id"], u["name"], u["role"], roles_json, u["team"], u["color"], now),
            )

    if not db.execute("SELECT 1 FROM users WHERE id='admin'").fetchone():
        db.execute(
            "INSERT INTO users(id,name,role,roles,team,color,active,must_change_password,created_at) VALUES(?,?,?,?,?,?,1,0,?)",
            (
                ADMIN_USER["id"],
                ADMIN_USER["name"],
                ADMIN_USER["role"],
                json.dumps(ADMIN_USER["roles"], ensure_ascii=False),
                ADMIN_USER["team"],
                ADMIN_USER["color"],
                now,
            ),
        )

    if not db.execute("SELECT 1 FROM projects LIMIT 1").fetchone():
        for p in PROJECTS:
            db.execute(
                "INSERT INTO projects(id,name,color,team,owner,manager) VALUES(?,?,?,?,?,?)",
                (p["id"], p["name"], p["color"], p["team"], p["owner"], p["manager"]),
            )


def list_users(db):
    rows = db.execute(
        "SELECT id,name,role,roles,team,color,active,must_change_password,created_at FROM users ORDER BY rowid ASC"
    ).fetchall()
    return [
        dict(
            id=r["id"],
            name=r["name"],
            role=r["role"],
            roles=_parse_roles(r["roles"], r["role"]),
            team=r["team"],
            color=r["color"],
            active=bool(r["active"]),
            mustChangePassword=bool(r["must_change_password"]),
            createdAt=r["created_at"],
        )
        for r in rows
    ]


def people_map(db):
    return {u["id"]: u for u in list_users(db)}


def list_projects(db):
    rows = db.execute(
        "SELECT id,name,color,team,owner,manager FROM projects ORDER BY rowid ASC"
    ).fetchall()
    return [
        dict(
            id=r["id"],
            name=r["name"],
            color=r["color"],
            team=r["team"],
            owner=r["owner"],
            manager=r["manager"],
        )
        for r in rows
    ]


def project_map(db):
    res = {p["id"]: p for p in list_projects(db)}
    for pid, seeded in _SEEDED_PROJECTS.items():
        live = PROJECT.get(pid)
        if live and live != seeded and pid in res:
            res[pid] = {**res[pid], **live}
    return res


def get_settings(db):
    data = dict(DEFAULT_SETTINGS)
    for row in db.execute("SELECT key,value FROM settings").fetchall():
        data[row["key"]] = row["value"]
    return {
        "webhookEnabled": data.get("webhook_enabled") == "true",
        "webhookUrl": data.get("webhook_url", ""),
        "externalUploads": data.get("external_uploads") == "true",
    }


def set_settings(db, updates):
    mapping = {
        "webhookEnabled": ("webhook_enabled", lambda v: "true" if v else "false"),
        "webhookUrl": ("webhook_url", lambda v: str(v or "").strip()),
        "externalUploads": ("external_uploads", lambda v: "true" if v else "false"),
    }
    for k, (db_key, fmt) in mapping.items():
        if k in updates:
            db.execute(
                "INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)",
                (db_key, fmt(updates[k])),
            )
