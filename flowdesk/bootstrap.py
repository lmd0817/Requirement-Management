"""首次生产部署只开通管理员，与显式导入共用迁移锁。"""

import json

from .database import connect, migrate
from .domain.access import ADMIN
from .domain.records import stamp
from .security import create_account, read_admin_password


def initialize():
    with connect() as db:
        migrate(db)
        if db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
            return
        password = read_admin_password()
        db.execute(
            "INSERT INTO users (id,name,role,roles,team,color,must_change_password,created_at) "
            "VALUES ('admin','系统管理员',%s,%s,'系统运维部','indigo',1,%s)",
            (ADMIN, json.dumps([ADMIN], ensure_ascii=False), stamp()),
        )
        create_account(db, "admin", "admin", password)
        db.execute("INSERT INTO audit_log(actor,action,target) VALUES ('system','bootstrap','admin')")
