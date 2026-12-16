"""需求的稳定状态标识、阶段与风险。仅投影，不修改原单或授予权限。"""

import re
from datetime import date, datetime, timedelta

from .records import ZONE, Problem

PHASES = (
    ("待接收", "slate", "inbox"), ("需求评估", "blue", "doc"),
    ("待开发", "teal", "calendar"), ("开发中", "purple", "box"),
    ("业务验收", "orange", "hand"), ("已完成", "green", "done"),
)
PHASE_INDEX = {"已提交": 0, "评估中": 1, "待补充": 1, "暂缓": 1, "已排期": 2,
               "开发中": 3, "待验收": 4, "已完成": 5}
FIXED = ("已完成", "未采纳", "已撤销", "已取消")
STATES = ("待派单", "待认领", "待接单", "待重新指定", "评估中", "待业务确认", "待排期",
          "已排期", "开发中", "待验收", "已退回", "待补充", "暂缓", "待接手", "待恢复办理人") + FIXED
PENDING = ("待评估", "待业务确认", "待决策")
FIELDS = ("showProject", "showPriority", "showDates")
RESERVED = set(STATES) | {p[0] for p in PHASES} | {
    "全部状态", "全部阶段", "全部办理状态", "变更待评估", "变更待决策", "变更待业务确认",
    "办理人已停用", "交接中", "变更待确认", "已提交", "待决策", "待评估", "接收超时",
}
OUTCOME = re.compile(
    "通过|过审|批准|同意|驳回|拒绝|否决|审批结论|采纳|取消|撤销|完成|终止|结案|结束|关闭|作废|归档|"
    "验收合格|验收失败|验收成功|验收退回|已验收|变更重交|逾期|到期|延期|停用|无人办理"
)


def defaults():
    return dict(aliases={}, nearDays=0, **{key: True for key in FIELDS},
                phases=[dict(tone=tone, icon=icon) for _, tone, icon in PHASES])


def validate(config):
    result = defaults()
    if not isinstance(config, dict) or set(config) - set(result):
        raise Problem("状态显示设置格式不正确")
    result.update(config)
    if any(type(result[key]) is not bool for key in FIELDS):
        raise Problem("看板字段必须是开关")
    if type(result["nearDays"]) is not int or not 0 <= result["nearDays"] <= 30:
        raise Problem("提前提示天数应为 0 至 30 的整数")
    styles = result["phases"]
    if not isinstance(styles, list) or len(styles) != len(PHASES):
        raise Problem("必须保留六个流程阶段")
    for item in styles:
        if (not isinstance(item, dict) or set(item) != {"tone", "icon"}
                or item["tone"] not in [p[1] for p in PHASES]
                or item["icon"] not in [p[2] for p in PHASES]):
            raise Problem("请选择支持的颜色和图标")
    if not isinstance(result["aliases"], dict):
        raise Problem("状态别名格式错误")
    aliases = {}
    for key, text in result["aliases"].items():
        if key not in STATES or key in FIXED or not isinstance(text, str):
            raise Problem("不能修改固定结果或未知状态")
        text = text.strip()
        if not text or text == key:
            continue
        if not re.fullmatch(r"[\u3400-\u9fff]{1,6}", text):
            raise Problem(f"{key}的别名限 1 至 6 个汉字")
        if text in RESERVED or text in aliases.values() or OUTCOME.search(text):
            raise Problem(f"“{text}”与阶段、状态、风险或审批结论冲突")
        aliases[key] = text
    result["aliases"] = aliases
    return result


def _day(raw):
    try:
        return date.fromisoformat(raw) if raw else None
    except (TypeError, ValueError):
        return None


def _last_outcome(r):
    if r.get("rounds"):
        result = r["rounds"][-1].get("result") or {}
        if result.get("changed"):
            return "rework"
        return "returned" if result.get("pass") is False else ""
    # 存量单只采信明确的流转事件，不从通用备注推断验收结论。
    for entry in reversed(r.get("events", [])):
        text = entry["text"]
        if text.startswith("验收退回"):
            return "returned"
        if text.startswith(("提交业务验收", "开始开发", "验收通过")):
            break
    return ""


def _state(r, phase, outcome):
    status = r["status"]
    if r.get("cancelled") or status in ("已撤销", "已取消"):
        return status if status in ("已撤销", "已取消") else ("已取消" if phase >= 2 else "已撤销")
    if status in FIXED:
        return status
    if r.get("recovery") and not r.get("transfer"):
        return "待恢复办理人"
    if r.get("transfer"):
        return "待接手"
    if status == "已提交":
        if r.get("owner"):
            return "待接单"
        return {"managed": "待派单", "pool": "待认领", "direct": "待重新指定"}.get(r.get("mode"), "待接单")
    if status == "评估中" and r.get("reviewed"):
        return "待业务确认" if (r.get("proposal") or {}).get("confirmed") is False else "待排期"
    if outcome == "returned":
        return "已退回"
    return status


def describe(r, prefs, today=None, *, now=None):
    now = now or datetime.now(ZONE)
    today = today or now.date()
    status = r["status"]
    original = r.get("stoppedFrom") if status in FIXED[1:] else r.get("pausedFrom") if status == "暂缓" else status
    phase = PHASE_INDEX.get(original, 1)
    outcome = _last_outcome(r) if phase == 3 else ""
    state = _state(r, phase, outcome)
    ended = state in FIXED
    stopped = ended and state != "已完成"
    flags = []

    def mark(key, label, tone="red"):
        flags.append(dict(key=key, label=label, tone=tone))

    if not ended:
        due, forecast = _day(r.get("due")), _day(r.get("forecastDue"))
        if status == "已提交" and r.get("hours") and r.get("created"):
            deadline = datetime.fromisoformat(r.get("assignedAt") or r["created"]) + timedelta(hours=r["hours"])
            if now >= deadline:
                mark("lateIntake", "接收超时")
        if r.get("recovery") and not r.get("transfer"):
            mark("blocked", "办理人已停用")
        if due and today > due:
            mark("overdue", f"逾期 {(today - due).days} 天")
        elif due and forecast and forecast > due:
            mark("forecast", f"预计延期 {(forecast - due).days} 天")
        elif due and prefs["nearDays"] and (due - today).days <= prefs["nearDays"]:
            mark("near", "今天到期" if today == due else f"距到期 {(due - today).days} 天", "amber")
        if outcome == "returned":
            mark("returned", "验收退回")
        elif outcome == "rework":
            mark("rework", "变更重交", "amber")
        if r.get("transfer"):
            mark("transfer", "交接中", "blue")
        if status == "待补充":
            mark("ask", "待补充", "amber")
        if status == "暂缓":
            mark("defer", "暂缓", "grey")
        change = next((c for c in r.get("changes", []) if c["status"] in PENDING), None)
        if change:
            mark("change", "变更" + change["status"], "amber")

    style = {"tone": "slate", "icon": "doc"} if stopped else prefs["phases"][phase]
    return dict(phase=phase, title=state if stopped else PHASES[phase][0], state=state,
                label=prefs["aliases"].get(state, state), ended=ended, stopped=stopped, flags=flags, **style)
