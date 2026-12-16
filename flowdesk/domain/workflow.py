"""需求命令及角色规则. 所有入口复用相同的权限和状态判断."""

import secrets
from . import collaboration
from .collaboration import expired_transfer, next_step, reconcile
from .access import can_read, has_role, manages
from .records import (
    Problem, basics, conclude_round, event, field, last_round, snapshot, stamp, valid_date,
)


def worker(data, key="owner", required=True, people=None, business=""):
    ppl = people or {}
    val = field(data, key, "负责人", 32, required)
    if val and val == business:
        raise Problem("业务经办人不能同时承担本单开发工作")
    if val and (not has_role(ppl.get(val), "交付负责人") or not ppl[val].get("active")):
        raise Problem("请选择已启用的开发人员")
    return val


def new_record(data, rid, actor, people=None, projects=None):
    projs = projects or {}
    project = field(data, "project", "项目", 50)
    if project not in projs:
        raise Problem("项目不存在")
    r = basics(
        rid,
        field(data, "title", "需求标题", 100),
        project,
        actor,
        field(data, "description", "业务问题"),
        field(
            data,
            "originalExpectation" if "originalExpectation" in data else "acceptance",
            "期望结果",
            required=False,
        ),
        stamp(),
    )
    priority = data.get("priority", "普通")
    if priority not in ("高", "普通", "低"):
        raise Problem("优先级无效")
    r.update(
        priority=priority,
        wanted=valid_date(data, "wanted", "期望日期", False),
        preferred=worker(data, "preferred", False, people=people, business=actor),
        comments=[],
    )
    collaboration.bind(r, data, people or {}, projs[project])
    return r


ACTIVE = ("评估中", "已排期", "开发中", "待补充", "待验收", "暂缓")


def _role_commands(r, actor, people=None, projects=None):
    ppl = people or {}
    projs = projects or {}
    u = ppl.get(actor)
    if not u or not u.get("active", True) or not can_read(actor, r, ppl, projs):
        return []
    if r.get("mode") in collaboration.MODES:
        return collaboration.role_commands(r, actor, ppl, projs)
    lead = manages(actor, r["project"], ppl, projs)
    delivery = has_role(u, "交付负责人")
    business = actor == collaboration.business(r)
    own = actor == r["owner"] and not business
    state = r["status"]
    result = []
    if lead and state not in ("已完成", "未采纳"):
        result.append("assign")
    if state == "已提交" and delivery and not business and projs.get(r["project"], {}).get("team") == u["team"]:
        result.append("claim")
    if own and state == "评估中":
        result.extend(["assess", "ask"])
    if business and state == "待补充":
        result.append("supplement")
    if lead and state in ("评估中", "暂缓") and r["owner"] and r["owner"] != collaboration.business(r):
        result.extend(["plan", "reject"])
    if lead and state == "评估中" and r["owner"]:
        result.append("defer")
    if own and state == "已排期":
        result.append("start")
    if own and state == "开发中":
        result.extend(["progress", "deliver"])
    if business and state == "待验收" and last_round(r).get("who") != actor and r["owner"] != actor:
        result.extend(["accept", "return"])
    if (own or lead) and state in ("已排期", "开发中"):
        result.append("add_task")
    if state in ("已排期", "开发中") and (
        own or any(t["owner"] == actor for t in r["tasks"])
    ):
        result.append("task")
    if (own or business or lead) and state in ("已排期", "开发中", "待验收"):
        result.append("request_change")
    if own and any(c["status"] == "待评估" for c in r["changes"]):
        result.append("impact")
    if lead and any(c["status"] == "待决策" for c in r["changes"]):
        result.append("decide")
    if lead and state in ("已排期", "开发中", "待验收", "已完成"):
        result.append("scope")
    if (lead or own) and state in ACTIVE + ("已提交",):
        result.append("link")
    if "claim" in result:
        result.append("take")
    if state == "已提交" and "assign" in result:
        result.append("arrange")
    return result


def _blockers(r):
    blocked = {}
    if any(not t["done"] for t in r["tasks"]):
        blocked["deliver"] = "请先完成所有内部任务，再提交验收"
    if collaboration.pending(r):
        blocked.update(
            request_change="此单已有一项变更在处理中，请先处理该变更",
            deliver="请先处理待定变更，再提交验收",
            accept="请先处理待定变更，再验收通过",
        )
    return blocked


def actions(r, actor, people=None, projects=None):
    blocked = _blockers(r)
    result = [cmd for cmd in _role_commands(r, actor, people, projects) if cmd not in blocked]
    # 转单需要在 commands 层原子分配新编号，并在原单登记来源。
    if (people and projects and people.get(actor, {}).get("active", True)
            and can_read(actor, r, people, projects)
            and collaboration.may_convert(r, actor, people, projects)):
        result.append("convert")
    return result


def add_comment(r, actor, text, uploaded_files=None, people=None, projects=None):
    """在需求单下追加自由讨论评论, 不改变状态机."""
    ppl = people or {}
    projs = projects or {}
    if not can_read(actor, r, ppl, projs):
        raise Problem("无权评论此需求", 403)
    cleaned = text.strip() if isinstance(text, str) else ""
    if not cleaned and not uploaded_files:
        raise Problem("请输入评论内容或添加附件")
    if len(cleaned) > 1800:
        raise Problem("评论内容最多 1800 字")
    now = stamp()
    comment = dict(
        id=secrets.token_hex(6),
        author=actor,
        text=cleaned,
        at=now,
        files=uploaded_files or [],
    )
    r.setdefault("comments", []).append(comment)
    r["updated"] = now
    return comment


def run_command(r, actor, cmd, data, people=None, projects=None):
    ppl = people or {}
    projs = projects or {}
    if cmd not in _role_commands(r, actor, ppl, projs):
        raise Problem("当前角色或需求状态无法执行此操作", 403)
    blocker = _blockers(r).get(cmd)
    if blocker:
        raise Problem(blocker)
    before = snapshot(r)
    modern = r.get("mode") in collaboration.MODES
    text = None
    if modern:
        reconcile(r, ppl, projs)
        text = collaboration.apply(r, actor, cmd, data, ppl, projs[r["project"]])
    if text is not None:
        pass
    elif cmd == "take":
        acceptance = field(data, "acceptance", "完成标准")
        r.update(owner=actor, status="评估中", reviewed=True, acceptance=acceptance)
        text = "接单并确认完成标准，等待项目负责人排期 · " + acceptance
    elif cmd == "claim":
        r.update(owner=actor, status="评估中")
        text = "接单并开始评估"
    elif cmd == "assign":
        r["owner"] = worker(data, people=ppl, business=collaboration.business(r))
        if r["status"] == "已提交":
            r["status"] = "评估中"
        text = "指派 " + ppl[r["owner"]]["name"] + " 统一跟进"
    elif cmd in ("ask", "supplement", "return", "defer", "reject"):
        status, verb = {
            "ask": ("待补充", "请求补充"),
            "supplement": ("评估中", "补充了资料"),
            "return": ("开发中", "验收退回"),
            "defer": ("暂缓", "暂缓安排"),
            "reject": ("未采纳", "决定不采纳"),
        }[cmd]
        note = field(data, "note", "说明")
        if cmd == "return":
            conclude_round(r, actor, note, **{"pass": False})
        r.update(status=status, note=note)
        if cmd in ("ask", "supplement"):
            r["reviewed"] = False
        text = verb + " · " + r["note"]
    elif cmd in ("plan", "arrange"):
        owner = worker(data if cmd == "arrange" else r, people=ppl, business=collaboration.business(r))
        r.update(
            owner=owner,
            due=valid_date(data, "due", "承诺交付日"),
            forecastDue="",
            acceptance=field(data, "acceptance", "验收条件"),
            status="已排期",
            scope=True,
        )
        text = f"安排{ppl[r['owner']]['name']}跟进，纳入本期范围，承诺 {r['due']} 交付。验收条件：{r['acceptance']}"
    elif cmd == "assess":
        r.update(
            reviewed=True,
            acceptance=field(data, "acceptance", "验收条件"),
            note=field(data, "note", "评估说明"),
        )
        text = "完成需求评估 · " + r["note"] + "。验收条件：" + r["acceptance"]
    elif cmd == "start":
        r["status"] = "开发中"
        text = "开始开发"
    elif cmd == "progress":
        note = field(data, "note", "进展说明")
        text = "更新进展 · " + note
        if "forecastDue" in data or "due" in data:
            key = "forecastDue" if "forecastDue" in data else "due"
            forecast = valid_date(data, key, "开发预计交付日", required=False)
            if forecast != r.get("forecastDue", ""):
                text += f"（开发预计 {forecast} 交付）" if forecast else "（已清除开发预计日期）"
            r["forecastDue"] = forecast
        r["note"] = note
    elif cmd == "deliver":
        r.update(status="待验收", note=field(data, "note", "交付说明"))
        r.setdefault("rounds", []).append(dict(
            who=actor, at=stamp(), text=r["note"], due=r["due"], acceptance=r["acceptance"],
        ))
        text = "提交业务验收 · " + r["note"]
    elif cmd == "accept":
        note = field(data, "note", "验收意见", required=False)
        conclude_round(r, actor, note, **{"pass": True})
        r.pop("transfer", None)
        r["status"] = "已完成"
        text = "验收通过" + (" · " + note if note else "")
    elif cmd == "add_task":
        t = dict(
            id=max([t["id"] for t in r["tasks"]] + [0]) + 1,
            title=field(data, "title", "任务名称", 100),
            owner=(collaboration.require_recipient(r, data, ppl, projs[r["project"]])
                   if modern else worker(data, people=ppl, business=collaboration.business(r))),
            done=False,
        )
        r["tasks"].append(t)
        text = "拆分内部任务 · " + t["title"] + "（" + ppl[t["owner"]]["name"] + "）"
    elif cmd == "task":
        t = next((t for t in r["tasks"] if str(t["id"]) == str(data.get("item"))), None)
        if not t or actor not in (r["owner"], t["owner"]):
            raise Problem("此任务由其他成员负责", 403)
        t["done"] = not t["done"]
        text = ("完成任务 · " if t["done"] else "重新打开任务 · ") + t["title"]
    elif cmd == "request_change":
        c = dict(
            id=len(r["changes"]) + 1,
            author=actor,
            proposal=field(data, "proposal", "变更内容"),
            reason=field(data, "reason", "申请原因"),
            acceptance=field(data, "acceptance", "拟定验收条件"),
            status="待评估",
            at=stamp(),
            before=snapshot(r),
        )
        r["changes"].append(c)
        text = "申请范围变更 · " + c["proposal"]
    elif cmd in ("impact", "decide"):
        needed = "待评估" if cmd == "impact" else "待决策"
        c = next(
            (
                c
                for c in r["changes"]
                if str(c["id"]) == str(data.get("item")) and c["status"] == needed
            ),
            None,
        )
        if not c:
            raise Problem("变更状态已更新，请刷新", 409)
        if cmd == "impact":
            c.update(
                impact=field(data, "impact", "影响说明"),
                due=valid_date(data, "due", "调整后日期"),
                status="待决策",
                assessor=actor,
                assessed=stamp(),
            )
            text = "评估变更影响 · " + c["impact"]
        else:
            decision = field(data, "decision", "决策", 10)
            if decision not in ("本期增加", "放到下期", "维持原约定"):
                raise Problem("无效决策")
            note = field(data, "note", "决策理由")
            before_change = snapshot(r)
            if decision == "本期增加":
                decision = collaboration.adopt_adjustment(r, c, actor, note, data)
            c.update(
                status=decision,
                decider=actor,
                decided=stamp(),
                decisionNote=note,
                decisionBefore=before_change,
            )
            c["after"] = snapshot(r)
            text = "决定" + decision + " · " + c["decisionNote"]
    elif cmd == "scope":
        r["scope"] = not r["scope"]
        text = (
            ("纳入本期范围" if r["scope"] else "移出本期范围")
            + " · "
            + field(data, "note", "范围调整原因")
        )
    elif cmd == "link":
        r["related"] = field(data, "related", "原单号", 32)
        text = "关联相同诉求 · " + r["related"]
    r["version"] += 1
    r["updated"] = stamp()
    entry = event(actor, text, r["updated"])
    entry["scopeChanged"] = bool(
        (before["scope"] or r["scope"]) and before != snapshot(r)
    )
    r["events"].append(entry)
