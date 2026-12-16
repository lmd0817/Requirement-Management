"""有独立版本的组织级显示设置，复用管理事务、工作区修订和审计。"""

import json

from .domain.status import FIXED, PHASES, STATES, defaults, validate
from .domain.workflow import Problem


def read_display(db):
    row = db.execute("SELECT value FROM settings WHERE key='status_display'").fetchone()
    stored = json.loads(row["value"]) if row else {"version": 1, "prefs": defaults()}
    return dict(**stored, states=STATES, fixed=FIXED,
                titles=[p[0] for p in PHASES], defaults=defaults())


def save_display(db, data):
    current = read_display(db)
    if type(data.get("version")) is not int or data["version"] != current["version"]:
        raise Problem("显示设置已更新，请重新载入并核对后再保存", 409)
    prefs = validate(data.get("prefs"))
    body = json.dumps(dict(version=current["version"] + 1, prefs=prefs), ensure_ascii=False)
    db.execute("INSERT INTO settings(key,value) VALUES('status_display',%s) "
               "ON CONFLICT(key) DO UPDATE SET value=excluded.value", (body,))
    return dict(ok=True, display=read_display(db))
