"""仅供旧 SQLite 数据迁移前创建快照。PostgreSQL 请使用 deploy/backup.sh。"""

import argparse
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from flowdesk.legacy import create_sqlite_backup


def main():
    parser = argparse.ArgumentParser(description="Flowdesk SQLite 热备份工具")
    parser.add_argument("--db", type=Path, default=ROOT / "data" / "prototype.sqlite")
    parser.add_argument("--out", type=Path, default=ROOT / "data" / "backups")
    parser.add_argument("--keep", type=int, default=14, help="最多保留最近多少份备份")
    args = parser.parse_args()

    if not args.db.exists():
        print(f"数据库文件不存在: {args.db}", file=sys.stderr)
        sys.exit(1)

    name, dest = create_sqlite_backup(args.db, args.out)
    print(f"热备份完成: {dest} ({dest.stat().st_size} bytes)")

    backups = sorted(args.out.glob("flowdesk-backup-*.sqlite"), reverse=True)
    for obsolete in backups[args.keep:]:
        obsolete.unlink(missing_ok=True)
        print(f"已清理过期备份: {obsolete.name}")


if __name__ == "__main__":
    main()
