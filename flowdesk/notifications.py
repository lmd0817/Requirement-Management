"""提交后尽力投递业务摘要。日志不包含 Webhook 密钥或业务正文。"""

import json
import logging
import threading
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from .domain.workflow import Problem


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
        # HTTP 接通不代表机器人接受。仅返回受控文案，避免回显群地址和正文。
        raw = resp.read(8193)
        try:
            receipt = json.loads(raw) if len(raw) <= 8192 else None
        except (ValueError, RecursionError):
            receipt = None
        codes = [receipt[k] for k in ("errcode", "code", "StatusCode")
                 if isinstance(receipt, dict) and k in receipt]
        if any(type(code) not in (int, str) or str(code) != "0" for code in codes):
            raise Problem("机器人拒绝了测试消息，请核对地址、关键词和机器人配置")
        return dict(ok=True, status=resp.status, acknowledged=bool(codes))


def send_webhook_async(settings, summary):
    """非阻塞后台线程推送关键协作摘要到企业群机器人."""
    if not settings.get("webhookEnabled") or not settings.get("webhookUrl"):
        return
    url = settings["webhookUrl"]

    def _run():
        try:
            _post_webhook(url, summary)
        except Exception:
            logging.warning('Webhook 投递失败')

    threading.Thread(target=_run, daemon=True).start()


def test_webhook_connection(url):
    clean = validate_webhook_url(url)
    if not clean:
        raise Problem("请先填写 Webhook 地址")
    try:
        return _post_webhook(clean, "[Flowdesk] 这是一条测试通知，请核对群内接收情况。")
    except Problem:
        raise
    except Exception:
        raise Problem("未取得有效响应，送达情况未知，请先核对群内消息和网络")
