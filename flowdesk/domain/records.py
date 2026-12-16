"""业务时间、初始需求与基线快照。"""

from datetime import date, datetime, timedelta, timezone

ZONE = timezone(timedelta(hours=8))


class Problem(Exception):
    def __init__(self, message, status=400):
        self.status = status
        super().__init__(message)


def field(data, key, label, limit=1800, required=True):
    val = data.get(key, "")
    if not isinstance(val, str):
        raise Problem(f"{label}格式错误")
    val = val.strip()
    if required and not val:
        raise Problem(f"请填写{label}")
    if len(val) > limit:
        raise Problem(f"{label}最多 {limit} 字")
    return val


def valid_date(data, key, label, required=True):
    val = field(data, key, label, 10, required)
    if val:
        try:
            if date.fromisoformat(val).isoformat() != val:
                raise ValueError
        except ValueError:
            raise Problem(f"请填写有效的{label}")
    return val


def stamp():
    return datetime.now(ZONE).isoformat(timespec="microseconds")


STATUS = [
    "已提交",
    "评估中",
    "待补充",
    "已排期",
    "开发中",
    "待验收",
    "已完成",
    "暂缓",
    "未采纳",
]

def event(actor, text, when=None):
    return dict(actor=actor, text=text, at=when or stamp())


def last_round(r):
    return (r.get("rounds") or [{}])[-1]


def conclude_round(r, actor, note, **verdict):
    """未知的历史交付人、材料及时间不追溯推测。"""
    if not r.get("rounds"):
        r["rounds"] = [dict(who="", at="", text="", legacy=True)]
    item = last_round(r)
    if item.get("result"):
        raise Problem("本轮已有结论，请刷新查看", 409)
    item["result"] = dict(who=actor, at=stamp(), text=note, **verdict)


def snapshot(r):
    return {
        k: r[k] for k in ("id", "title", "acceptance", "due", "scope", "description")
    }


def basics(rid, title, project, author, description, acceptance, created):
    return dict(
        id=rid,
        title=title,
        project=project,
        author=author,
        description=description,
        acceptance=acceptance,
        originalExpectation=acceptance,
        created=created,
        updated=created,
        owner="",
        preferred="",
        priority="普通",
        status="已提交",
        due="",
        forecastDue="",
        wanted="",
        scope=False,
        version=1,
        tasks=[],
        changes=[],
        rounds=[],
        events=[event(author, "提交了需求", created)],
        attachments=[],
        related="",
        note="",
    )
