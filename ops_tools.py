"""生产运维工具: Webhook 异步通知、SQLite 在线热备份与外置附件读写兼容."""

import json
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from workflow import Problem

ZONE = timezone(timedelta(hours=8))


def validate_webhook_url(url):
    if not url:
        return ""
    parsed = urlsplit(url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise Problem("Webhook 地址必须为有效的 http/https URL")
    return url.strip()


def _post_webhook(url, summary):
    payload = {
        "msg_type": "text",
        "content": {"text": summary},
        "msgtype": "text",
        "text": {"content": summary},
    }
    req = Request(
        url,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json; charset=utf-8"},
        method="POST",
    )
    with urlopen(req, timeout=5) as resp:
        return resp.status


def send_webhook_async(settings, summary):
    """非阻塞后台线程推送关键协作摘要到企业群机器人."""
    if not settings.get("webhookEnabled") or not settings.get("webhookUrl"):
        return
    url = settings["webhookUrl"]

    def _run():
        try:
            _post_webhook(url, summary)
        except Exception:
            pass

    threading.Thread(target=_run, daemon=True).start()


def test_webhook_connection(url):
    clean = validate_webhook_url(url)
    if not clean:
        raise Problem("请先填写 Webhook 地址")
    try:
        status = _post_webhook(clean, "[Flowdesk] 这是一条测试通知: 需求管理平台 Webhook 已连通。")
        return {"ok": True, "status": status}
    except Exception as exc:
        raise Problem(f"Webhook 发送失败: {exc}")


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


def save_file_blob(db, fid, name, blob, uploads_dir, external=False):
    if external:
        uploads_dir.mkdir(parents=True, exist_ok=True)
        (uploads_dir / fid).write_bytes(blob)
        db.execute("INSERT INTO files VALUES(?,?,?)", (fid, name, b""))
    else:
        db.execute("INSERT INTO files VALUES(?,?,?)", (fid, name, blob))


def read_file_blob(db, fid, uploads_dir):
    f = db.execute("SELECT name, data FROM files WHERE id=?", (fid,)).fetchone()
    if not f:
        return None
    disk_file = uploads_dir / fid
    if disk_file.is_file():
        return f["name"], disk_file.read_bytes()
    return f["name"], f["data"]
