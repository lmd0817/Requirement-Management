"""账号凭据管理, 登录防爆破限流与强制改密逻辑."""

import hashlib
import hmac
import secrets
import threading
import time

from workflow import Problem

DEMO_ACCOUNTS = {
    "su": ("business", "BizDemo-2026"),
    "chen": ("delivery", "DevDemo-2026"),
    "lin": ("project", "LeadDemo-2026"),
    "lu": ("operations", "OpsDemo-2026"),
    "zhou": ("retail", "RetailDemo-2026"),
    "xu": ("platform", "PlatformDemo-2026"),
    "admin": ("admin", "AdminDemo-2026"),
}
ROUNDS = 310000
LIFETIME = 8 * 60 * 60
MAX_LOGIN_FAILS = 5
LOCK_SECONDS = 60

_FAIL_LOCK = threading.Lock()
_FAIL_TRACKER = {}


def reset_login_throttle():
    with _FAIL_LOCK:
        _FAIL_TRACKER.clear()


def derive(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf8"), salt, ROUNDS)


def initialize_accounts(db):
    db.execute(
        """CREATE TABLE IF NOT EXISTS accounts (
        username TEXT PRIMARY KEY, actor TEXT UNIQUE NOT NULL, salt BLOB NOT NULL, verifier BLOB NOT NULL)"""
    )
    if "expires_at" not in [c[1] for c in db.execute("PRAGMA table_info(sessions)")]:
        db.execute(
            "ALTER TABLE sessions ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0"
        )
    for actor, (name, password) in DEMO_ACCOUNTS.items():
        if not db.execute("SELECT 1 FROM accounts WHERE actor=?", (actor,)).fetchone():
            salt = secrets.token_bytes(16)
            db.execute(
                "INSERT INTO accounts VALUES (?,?,?,?)",
                (name, actor, salt, derive(password, salt)),
            )


def session_key(token):
    return hashlib.sha256(token.encode("utf8")).hexdigest()


def _is_active(db, actor):
    row = db.execute("SELECT active FROM users WHERE id=?", (actor,)).fetchone()
    return row is None or bool(row["active"])


def authenticate(db, payload):
    name, password = payload.get("username"), payload.get("password")
    if (
        not isinstance(name, str)
        or not isinstance(password, str)
        or not 0 < len(password) <= 256
    ):
        raise Problem("账号或密码不正确", 401)

    uname = name.strip().lower()
    now = int(time.time())
    with _FAIL_LOCK:
        fails, locked_until = _FAIL_TRACKER.get(uname, (0, 0))
        if locked_until > now:
            remain = locked_until - now
            raise Problem(f"连续输错次数过多, 请 {remain} 秒后再试", 429)

    row = db.execute(
        "SELECT actor,salt,verifier FROM accounts WHERE username=?",
        (uname,),
    ).fetchone()
    candidate = derive(password, row["salt"] if row else bytes(16))
    if not row or not hmac.compare_digest(candidate, row["verifier"]):
        with _FAIL_LOCK:
            fails, _ = _FAIL_TRACKER.get(uname, (0, 0))
            fails += 1
            if fails >= MAX_LOGIN_FAILS:
                _FAIL_TRACKER[uname] = (0, now + LOCK_SECONDS)
                raise Problem(f"连续输错 {MAX_LOGIN_FAILS} 次, 账号已冷却 {LOCK_SECONDS} 秒", 429)
            _FAIL_TRACKER[uname] = (fails, 0)
        raise Problem("账号或密码不正确", 401)

    with _FAIL_LOCK:
        _FAIL_TRACKER.pop(uname, None)

    if not _is_active(db, row["actor"]):
        raise Problem("该账号已被管理员停用, 请联系管理员", 403)
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE expires_at<=?", (now,))
    db.execute(
        "INSERT INTO sessions(token,actor,expires_at) VALUES(?,?,?)",
        (session_key(token), row["actor"], now + LIFETIME),
    )
    return {"token": token}


def session_actor(db, token):
    row = db.execute(
        "SELECT actor FROM sessions WHERE token=? AND expires_at>?",
        (session_key(token), int(time.time())),
    ).fetchone()
    if not row:
        raise Problem("登录已失效，请重新登录", 401)
    if not _is_active(db, row["actor"]):
        raise Problem("该账号已被停用，请重新登录", 401)
    return row[0]


def validate_password_text(password, label="新密码"):
    if not isinstance(password, str) or len(password) < 6 or len(password) > 128:
        raise Problem(f"{label}长度需在 6 到 128 个字符之间")
    return password


def change_password(db, actor, old_password, new_password):
    if not isinstance(old_password, str) or not old_password:
        raise Problem("请填写原密码")
    validate_password_text(new_password, "新密码")
    row = db.execute(
        "SELECT salt,verifier FROM accounts WHERE actor=?", (actor,)
    ).fetchone()
    if not row:
        raise Problem("账号不存在", 404)
    if not hmac.compare_digest(derive(old_password, row["salt"]), row["verifier"]):
        raise Problem("原密码不正确", 400)
    salt = secrets.token_bytes(16)
    db.execute(
        "UPDATE accounts SET salt=?, verifier=? WHERE actor=?",
        (salt, derive(new_password, salt), actor),
    )
    db.execute("UPDATE users SET must_change_password=0 WHERE id=?", (actor,))


def create_account(db, username, actor, password):
    validate_password_text(password, "初始密码")
    salt = secrets.token_bytes(16)
    db.execute(
        "INSERT INTO accounts(username,actor,salt,verifier) VALUES(?,?,?,?)",
        (username, actor, salt, derive(password, salt)),
    )


def reset_password(db, actor, new_password, revoke=True, require_change=True):
    validate_password_text(new_password, "重置密码")
    salt = secrets.token_bytes(16)
    cur = db.execute(
        "UPDATE accounts SET salt=?, verifier=? WHERE actor=?",
        (salt, derive(new_password, salt), actor),
    )
    if cur.rowcount == 0:
        raise Problem("账号记录不存在", 404)
    db.execute(
        "UPDATE users SET must_change_password=? WHERE id=?",
        (1 if require_change else 0, actor),
    )
    if revoke:
        db.execute("DELETE FROM sessions WHERE actor=?", (actor,))
