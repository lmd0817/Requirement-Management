"""在专用测试库的未提交临时 schema 中验证导入。未指定测试 DSN 时不连接数据库。"""

import hashlib
import json
import os
import secrets
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from flowdesk.demo import DEMO_ACCOUNTS
from flowdesk.domain.records import basics, stamp
from flowdesk.security import authenticate, derive


def snapshot(root):
    source = root / "原库 #1.sqlite"
    external = root / "uploads"
    external.mkdir()
    (external / "disk").write_bytes(b"external data")
    request = basics("REQ-1049", "迁移", "work", "su", "对账", "金额一致", stamp())
    request["attachments"] = [{"id": "inline", "name": "附件.txt"}]
    request["comments"] = [{"text": "文件", "files": [{"id": "disk", "name": "外置.txt"}]}]
    baseline = {"id": "BL-005", "project": "work", "items": [{"id": "REQ-1053"}]}
    with closing(sqlite3.connect(source)) as db, db:
        db.executescript(
            """CREATE TABLE users (id, name, role, roles, team, color, active, must_change_password, created_at);
            CREATE TABLE accounts (username, actor, salt, verifier);
            CREATE TABLE projects (id, name, color, team, owner, manager);
            CREATE TABLE requests (id, body);
            CREATE TABLE baselines (id, body);
            CREATE TABLE files (id, name, data);
            CREATE TABLE settings (key, value);
            CREATE TABLE sessions (token, actor, expires_at);
            INSERT INTO sessions VALUES ('old', 'admin', 9999999999);
            INSERT INTO settings VALUES ('webhook_enabled', 'true'), ('external_uploads', 'true');
            INSERT INTO projects VALUES ('work', '项目', 'blue', '部门', 'alice', 'alice');"""
        )
        for actor, roles in (
            ("admin", ["系统管理员"]),
            ("su", ["业务提交人"]),
            ("alice", ["项目负责人", "交付负责人"]),
        ):
            username, password = DEMO_ACCOUNTS.get(actor, ("alice", "old-test-password"))
            db.execute(
                "INSERT INTO users VALUES (?, ?, ?, ?, '部门', 'blue', 1, 0, ?)",
                (actor, username, roles[0], json.dumps(roles), stamp()),
            )
            salt = secrets.token_bytes(16)
            db.execute(
                "INSERT INTO accounts VALUES (?, ?, ?, ?)",
                (username, actor, salt, derive(password, salt)),
            )
        db.execute("INSERT INTO requests VALUES ('REQ-1049', ?)", (json.dumps(request),))
        db.execute("INSERT INTO baselines VALUES ('BL-005', ?)", (json.dumps(baseline),))
        db.executemany(
            "INSERT INTO files VALUES (?, ?, ?)",
            [("inline", "附件.txt", b"inline data"), ("disk", "外置.txt", b"")],
        )
    return source


@unittest.skipUnless(os.getenv("FLOWDESK_IMPORT_TEST_DSN"), "仅在显式指定的临时 PostgreSQL 库中验证")
class ImportTest(unittest.TestCase):
    def setUp(self):
        from psycopg import sql
        from flowdesk.database import connect, migrate
        from flowdesk.import_sqlite import import_sqlite

        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.source = snapshot(self.root)
        self.password = secrets.token_urlsafe(20)
        password_file = self.root / "bootstrap"
        password_file.write_text(self.password + "\n", encoding="utf-8")
        config = patch.dict(os.environ, {
            "FLOWDESK_ADMIN_PASSWORD_FILE": str(password_file),
            "DATABASE_URL": os.environ["FLOWDESK_IMPORT_TEST_DSN"],
        })
        config.start()
        self.addCleanup(config.stop)
        self.db = connect()
        # close 回滚最外层事务，不触碰测试 schema 外的表，也不需要 DROP。
        self.addCleanup(self.db.close)
        schema = sql.Identifier("check_" + secrets.token_hex(12))
        self.db.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
        self.db.execute(sql.SQL("SET LOCAL search_path TO {}").format(schema))
        migrate(self.db)
        self.run_import = lambda **kwargs: import_sqlite(self.db, self.source, **kwargs)

    def test_import_credentials_files_history_and_no_replay(self):
        from flowdesk.database import migrate

        before = hashlib.sha256(self.source.read_bytes()).digest()
        result = self.run_import(baseline_floor=7)
        self.assertEqual(before, hashlib.sha256(self.source.read_bytes()).digest())
        self.assertEqual(result, {
            "users": 3, "disabledDemoAccounts": 1, "projects": 1, "requests": 1,
            "baselines": 1, "verifiedFiles": 2, "requestFloor": 1053, "baselineFloor": 7,
        })
        migrate(self.db)
        self.assertEqual(self.db.execute("SELECT count(*) AS n FROM schema_migrations").fetchone()["n"], 2)
        self.assertFalse(self.db.execute("SELECT * FROM sessions").fetchall())
        self.assertFalse(self.db.execute("SELECT * FROM settings WHERE value='true'").fetchall())
        self.assertEqual(self.db.execute("SELECT data FROM files WHERE id='disk'").fetchone()["data"], b"external data")
        self.assertEqual(self.db.execute("SELECT data FROM files WHERE id='inline'").fetchone()["data"], b"inline data")
        self.assertEqual(self.db.execute("SELECT project_id FROM requests").fetchone()["project_id"], "work")
        self.assertEqual(self.db.execute("SELECT active FROM users WHERE id='su'").fetchone()["active"], 0)
        self.assertEqual(self.db.execute(
            "SELECT must_change_password FROM users WHERE id='admin'"
        ).fetchone()["must_change_password"], 1)
        self.assertIn("token", authenticate(self.db, {"username": "admin", "password": self.password}))
        self.assertIn("token", authenticate(self.db, {"username": "alice", "password": "old-test-password"}))
        with self.assertRaisesRegex(ValueError, "已有数据"):
            self.run_import()
        self.assertEqual(self.db.execute(
            "UPDATE counters SET value=value+1 WHERE kind='request' RETURNING value"
        ).fetchone()["value"], 1054)

    def test_missing_external_file_rolls_back_and_can_retry(self):
        with self.assertRaisesRegex(ValueError, "附件内容为空"):
            self.run_import(uploads=self.root / "missing")
        empty = self.root / "empty"
        empty.mkdir()
        (empty / "disk").write_bytes(b"")
        with self.assertRaisesRegex(ValueError, "附件内容为空"):
            self.run_import(uploads=empty)
        self.assertFalse(self.db.execute("SELECT * FROM users").fetchall())
        self.assertFalse(self.db.execute("SELECT * FROM files").fetchall())
        self.assertEqual(self.run_import(request_floor=2026)["requestFloor"], 2026)

    def test_refuse_schema_mismatch(self):
        from flowdesk.database import migrate

        self.db.execute("UPDATE schema_migrations SET sha256='modified'")
        with self.assertRaisesRegex(RuntimeError, "有变更"):
            migrate(self.db)

    def test_dangling_file_reference_and_unmerged_journal(self):
        with closing(sqlite3.connect(self.source)) as db, db:
            db.execute("UPDATE files SET id='unrelated' WHERE id='inline'")
        with self.assertRaisesRegex(ValueError, "不存在的附件"):
            self.run_import()
        self.assertFalse(self.db.execute("SELECT * FROM projects").fetchall())
        Path(str(self.source) + "-wal").write_bytes(b"pending")
        with self.assertRaisesRegex(ValueError, "未合并"):
            self.run_import()


if __name__ == "__main__":
    unittest.main()
