"""组织目录与工作区配置。"""

import json

from .domain.access import effective_manager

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


def list_users(db):
    rows = db.execute(
        "SELECT id,name,role,roles,team,color,active,must_change_password,created_at,version FROM users ORDER BY created_at,id"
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
            version=r["version"],
        )
        for r in rows
    ]


def people_map(db):
    return {u["id"]: u for u in list_users(db)}


def list_projects(db, *, include_history=False):
    columns = ",history" if include_history else ""
    rows = db.execute(
        "SELECT id,name,color,team,owner,manager,version,scope_version,"
        "mode,members,proxy,proxy_until,hours,transfer_hours"
        + columns + " FROM projects ORDER BY id"
    ).fetchall()
    people = people_map(db) if any(r["proxy"] for r in rows) else {}
    projects = []
    for r in rows:
        project = dict(
            id=r["id"],
            name=r["name"],
            color=r["color"],
            team=r["team"],
            owner=r["owner"] or "",
            manager=r["manager"] or "",
            mode=r["mode"],
            members=json.loads(r["members"]) if isinstance(r["members"], str) else r["members"],
            proxy=r["proxy"] or "",
            proxyUntil=r["proxy_until"],
            hours=r["hours"],
            transferHours=r["transfer_hours"],
            version=r["version"],
            scopeVersion=r["scope_version"],
        )
        project["effectiveManager"] = effective_manager(project, people) if people else project["manager"]
        if include_history:
            project["history"] = json.loads(r["history"]) if isinstance(r["history"], str) else r["history"]
        projects.append(project)
    return projects


def project_map(db):
    return {p["id"]: p for p in list_projects(db)}


def get_settings(db):
    data = dict(DEFAULT_SETTINGS)
    for row in db.execute("SELECT key,value FROM settings").fetchall():
        data[row["key"]] = row["value"]
    return {
        "version": int(data.get("settings_version", "1")),
        "webhookEnabled": data.get("webhook_enabled") == "true",
        "webhookUrl": data.get("webhook_url", ""),
        "externalUploads": data.get("external_uploads") == "true",
    }


def set_settings(db, updates):
    db.execute(
        "INSERT INTO settings(key,value) VALUES('settings_version','2') "
        "ON CONFLICT(key) DO UPDATE SET value=CAST(CAST(settings.value AS INTEGER)+1 AS TEXT)"
    )
    mapping = {
        "webhookEnabled": ("webhook_enabled", lambda v: "true" if v else "false"),
        "webhookUrl": ("webhook_url", lambda v: str(v or "").strip()),
        "externalUploads": ("external_uploads", lambda v: "true" if v else "false"),
    }
    for k, (db_key, fmt) in mapping.items():
        if k in updates:
            db.execute(
                "INSERT INTO settings(key,value) VALUES(%s,%s) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (db_key, fmt(updates[k])),
            )
