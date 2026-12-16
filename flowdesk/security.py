"""账号、限流和会话。凭据派生方式兼容旧账号，永不加载预设账号。"""

import hashlib
import hmac
import os
import secrets
import time
from pathlib import Path

from .domain.workflow import Problem

ROUNDS = 310000
LIFETIME = 8 * 60 * 60
MAX_LOGIN_FAILS = 5
LOCK_SECONDS = 60


def derive(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf8"), salt, ROUNDS)


def read_admin_password():
    path = os.environ.get("FLOWDESK_ADMIN_PASSWORD_FILE")
    if not path:
        raise RuntimeError("新工作区需要 FLOWDESK_ADMIN_PASSWORD_FILE")
    password = Path(path).read_text(encoding="utf-8").rstrip("\r\n")
    if not 12 <= len(password) <= 128 or not password.strip():
        raise RuntimeError("初始管理员密码应为 12 至 128 个字符")
    return password


def session_key(token):
    return hashlib.sha256(token.encode("utf8")).hexdigest()


def authenticate(db, payload):
    """由独立登录事务调用，失败计数也必须持久化。"""
    name, password = payload.get("username"), payload.get("password")
    if (not isinstance(name, str) or not 0 < len(name.strip()) <= 32
            or not isinstance(password, str) or not 0 < len(password) <= 256):
        raise Problem("账号或密码不正确", 401)
    uname = name.strip().lower()
    now = int(time.time())
    lock = "" if getattr(db, "demo", False) else " FOR UPDATE"
    row = db.execute(
        "SELECT a.actor,a.salt,a.verifier,u.active FROM accounts a "
        "JOIN users u ON u.id=a.actor WHERE a.username=%s" + lock,
        (uname,),
    ).fetchone()
    if not row:
        derive(password, bytes(16))
        raise Problem("账号或密码不正确", 401)
    throttle = db.execute(
        "SELECT fails,locked_until FROM login_failures WHERE username=%s", (uname,)
    ).fetchone()
    if throttle and throttle["locked_until"] > now:
        raise Problem("连续输错次数过多，请稍后再试", 429)
    if not hmac.compare_digest(derive(password, row["salt"]), row["verifier"]):
        fails = (throttle["fails"] if throttle else 0) + 1
        locked = fails >= MAX_LOGIN_FAILS
        db.execute(
            "INSERT INTO login_failures(username,fails,locked_until) VALUES (%s,%s,%s) "
            "ON CONFLICT(username) DO UPDATE SET fails=excluded.fails,locked_until=excluded.locked_until",
            (uname, 0 if locked else fails, now + LOCK_SECONDS if locked else 0),
        )
        if locked:
            raise Problem(f"账号已冷却 {LOCK_SECONDS} 秒", 429)
        raise Problem("账号或密码不正确", 401)
    if not row["active"]:
        raise Problem("该账号已停用，请联系管理员", 403)
    db.execute("DELETE FROM login_failures WHERE username=%s", (uname,))
    db.execute("DELETE FROM sessions WHERE expires_at<=%s", (now,))
    token = secrets.token_urlsafe(32)
    db.execute(
        "INSERT INTO sessions(token,actor,expires_at) VALUES(%s,%s,%s)",
        (session_key(token), row["actor"], now + LIFETIME),
    )
    return {"token": token}


def session_user(db, token, allow_pending=False):
    row = db.execute(
        "SELECT s.actor,u.must_change_password,a.username FROM sessions s "
        "JOIN users u ON s.actor=u.id JOIN accounts a ON a.actor=s.actor "
        "WHERE s.token=%s AND s.expires_at>%s AND u.active=1",
        (session_key(token), int(time.time())),
    ).fetchone()
    if not row:
        raise Problem("登录已失效，请重新登录", 401)
    if row["must_change_password"] and not allow_pending:
        raise Problem("请先修改初始密码", 403)
    return row


def validate_password_text(password, label="新密码"):
    if not isinstance(password, str) or not 10 <= len(password) <= 128 or not password.strip():
        raise Problem(f"{label}长度需在 10 到 128 个字符之间")


def change_password(db, actor, old_password, new_password, token):
    if not isinstance(old_password, str) or not 0 < len(old_password) <= 256:
        raise Problem("请填写原密码")
    validate_password_text(new_password)
    if new_password == old_password:
        raise Problem("新密码必须与原密码不同")
    row = db.execute("SELECT salt,verifier FROM accounts WHERE actor=%s", (actor,)).fetchone()
    if not row or not hmac.compare_digest(derive(old_password, row["salt"]), row["verifier"]):
        raise Problem("原密码不正确", 400)
    reset_password(db, actor, new_password, require_change=False, keep_token=token)


def create_account(db, username, actor, password):
    validate_password_text(password, "初始密码")
    salt = secrets.token_bytes(16)
    db.execute(
        "INSERT INTO accounts(username,actor,salt,verifier) VALUES(%s,%s,%s,%s)",
        (username, actor, salt, derive(password, salt)),
    )


def reset_password(db, actor, new_password, require_change=True, keep_token=None):
    validate_password_text(new_password, "重置密码")
    salt = secrets.token_bytes(16)
    cur = db.execute(
        "UPDATE accounts SET salt=%s, verifier=%s WHERE actor=%s",
        (salt, derive(new_password, salt), actor),
    )
    if cur.rowcount == 0:
        raise Problem("账号记录不存在", 404)
    db.execute(
        "UPDATE users SET must_change_password=%s,version=version+1 WHERE id=%s",
        (int(require_change), actor),
    )
    db.execute("DELETE FROM sessions WHERE actor=%s AND token<>%s",
               (actor, session_key(keep_token) if keep_token else ""))
    db.execute("DELETE FROM login_failures WHERE username IN "
               "(SELECT username FROM accounts WHERE actor=%s)", (actor,))
