"""在业务事务内保存附件，读取时重新验证所属单据的权限。"""

import base64
import mimetypes
import secrets
from pathlib import Path
from urllib.parse import quote

from .directory import get_settings, people_map, project_map
from .domain.workflow import Problem, field
from .repository import is_demo, visible_requests

INLINE_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf"}
MAX_BODY = 18_000_000


def save_attachments(db, data):
    items = data.get("files", [])
    if not isinstance(items, list):
        raise Problem("附件格式不正确")
    if data.get("file"):
        items = [data["file"], *items]
    if len(items) > 8:
        raise Problem("单次最多上传 8 个附件")
    external = is_demo(db) and get_settings(db)["externalUploads"]
    saved, total = [], 0
    for item in items:
        if not isinstance(item, dict):
            raise Problem("附件格式不正确")
        name = field(item, "name", "附件名称", 200)
        blob = base64.b64decode(item["content"], validate=True)
        if not blob or len(blob) > 2 * 1024**2:
            raise Problem(f"附件「{name}」不能为空或超过 2 MiB")
        total += len(blob)
        if total > 12 * 1024**2:
            raise Problem("附件总量不能超过 12 MiB")
        fid = secrets.token_hex(12)
        if external:
            db.uploads.mkdir(parents=True, exist_ok=True)
            (db.uploads / fid).write_bytes(blob)
            blob = b""
        db.execute("INSERT INTO files(id,name,data) VALUES(%s,%s,%s)", (fid, name, blob))
        saved.append(dict(id=fid, name=name))
    return saved


def attachment(db, actor, fid, inline):
    records = visible_requests(db, actor, people_map(db), project_map(db), fid)
    for record in records:
        attachments = [*record.get("attachments", [])]
        for comment in record.get("comments", []):
            attachments.extend(comment.get("files", []))
        if any(a["id"] == fid for a in attachments):
            break
    else:
        raise Problem("未找到该附件", 404)
    row = db.execute("SELECT name,data FROM files WHERE id=%s", (fid,)).fetchone()
    if not row:
        raise Problem("未找到该附件", 404)
    name, blob = row["name"], row["data"]
    if is_demo(db) and not blob and (db.uploads / fid).is_file():
        blob = (db.uploads / fid).read_bytes()
    if not blob:
        raise Problem("附件内容缺失，请联系管理员检查备份", 503)
    preview = inline and Path(name).suffix.lower() in INLINE_EXTS
    mime = mimetypes.guess_type(name)[0] if preview else None
    disposition = "inline" if preview else f"attachment; filename*=UTF-8''{quote(name, safe='')}"
    return blob, mime or "application/octet-stream", {"Content-Disposition": disposition}
