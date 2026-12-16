"""PostgreSQL 连接和事务内的增量建表，独立于演示数据和管理员开通。"""

import hashlib
import os
from pathlib import Path

import psycopg
from psycopg.rows import dict_row


MIGRATIONS = Path(__file__).with_name("migrations")


def connect():
    """调用方持有事务，使用 with connect() as db 提交或回滚。"""
    url = os.environ.get("DATABASE_URL")
    options = {"connect_timeout": 5, "row_factory": dict_row}
    if url:
        return psycopg.connect(url, **options)

    # libpq 读取 PGHOST、PGPORT、PGDATABASE 和 PGUSER，密码由 Compose 文件注入。
    if not all(os.environ.get(key) for key in ("PGHOST", "PGDATABASE", "PGUSER", "PGPASSWORD_FILE")):
        raise RuntimeError("请配置 DATABASE_URL 或 PGHOST、PGDATABASE、PGUSER、PGPASSWORD_FILE")
    password = Path(os.environ["PGPASSWORD_FILE"]).read_text(encoding="utf-8").rstrip("\r\n")
    if not password:
        raise RuntimeError("数据库密码文件为空")
    return psycopg.connect(password=password, **options)


def migrate(db):
    """串行执行同一数据库中的安装、升级和导入，不主动提交。"""
    if db.autocommit:
        raise ValueError("数据库迁移需要事务")
    db.execute("SELECT pg_advisory_xact_lock(hashtextextended('flowdesk:migrations', 0))")
    db.execute(
        """CREATE TABLE IF NOT EXISTS schema_migrations (
            version TEXT PRIMARY KEY,
            sha256 TEXT NOT NULL,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )"""
    )
    scripts = sorted(MIGRATIONS.glob("[0-9][0-9][0-9]_*.sql"))
    if not scripts:
        raise RuntimeError("未找到数据库迁移文件")
    installed = db.execute("SELECT version, sha256 FROM schema_migrations ORDER BY version").fetchall()
    if [row["version"] for row in installed] != [script.name for script in scripts[:len(installed)]]:
        raise RuntimeError("数据库迁移历史与当前应用版本不一致")
    for index, script in enumerate(scripts):
        sql = script.read_text(encoding="utf-8")
        digest = hashlib.sha256(sql.encode("utf-8")).hexdigest()
        if index < len(installed):
            if digest != installed[index]["sha256"]:
                raise RuntimeError(f"已执行的迁移文件内容有变更 {script.name}")
            continue
        db.execute(sql, prepare=False)
        db.execute(
            "INSERT INTO schema_migrations (version, sha256) VALUES (%s, %s)",
            (script.name, digest),
        )


if __name__ == "__main__":
    with connect() as connection:
        migrate(connection)
    print("PostgreSQL 表结构已就绪")
