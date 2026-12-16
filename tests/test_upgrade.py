"""验证含原有在途单据的 001 数据库升级，整项验证事务回滚。"""
import os
import secrets
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


@unittest.skipUnless(os.getenv("FLOWDESK_TEST_DSN"), "需要隔离 PostgreSQL")
class UpgradeTest(unittest.TestCase):
    def test_upgrade_populated_schema_and_rerun(self):
        import psycopg
        from psycopg import sql
        from psycopg.rows import dict_row
        from psycopg.types.json import Jsonb
        from flowdesk import database
        from flowdesk.directory import project_map
        from flowdesk.domain.records import basics, stamp

        name = sql.Identifier("upgrade_" + secrets.token_hex(10))
        with psycopg.connect(os.environ["FLOWDESK_TEST_DSN"], row_factory=dict_row) as db, \
                db.transaction(force_rollback=True), tempfile.TemporaryDirectory() as tmp:
            db.execute(sql.SQL("CREATE SCHEMA {}").format(name))
            db.execute(sql.SQL("SET LOCAL search_path TO {}").format(name))
            shutil.copy(next(database.MIGRATIONS.glob("001_*.sql")), tmp)
            with patch.object(database, "MIGRATIONS", Path(tmp)):
                database.migrate(db)
            for uid, role in [("biz", "业务提交人"), ("dev", "交付负责人"), ("lead", "项目负责人")]:
                db.execute("INSERT INTO users (id,name,role,team,color,created_at) "
                           "VALUES (%s,%s,%s,'研发','blue',%s)", (uid, uid, role, stamp()))
            db.execute("INSERT INTO projects (id,name,color,team,owner,manager,version) "
                       "VALUES ('existing','旧项目','blue','研发','dev','lead',8)")
            record = basics("REQ-1001", "在途", "existing", "biz", "说明", "条件", stamp())
            record.pop("rounds")
            record.update(owner="dev", status="待验收", note="旧交付说明", version=7)
            db.execute("INSERT INTO requests (id,body) VALUES (%s,%s)", (record["id"], Jsonb(record)))
            for _ in range(2):
                database.migrate(db)
                project = project_map(db)["existing"]
                self.assertEqual([project[k] for k in ("owner", "manager", "mode", "version")],
                                 ["dev", "lead", "legacy", 8])
                self.assertEqual(db.execute("SELECT body FROM requests").fetchone()["body"], record)
                self.assertEqual(db.execute("SELECT count(*) n FROM schema_migrations").fetchone()["n"], 2)
