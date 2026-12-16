"""由项目发布的三种协作模式。单据固化协作规则，成员与负责人的资格实时核对。"""

from datetime import datetime, timedelta

from . import access
from .records import Problem, conclude_round, event, field, last_round, snapshot, stamp, valid_date


MODES = ("direct", "pool", "managed")
COMMITTED = ("已排期", "开发中", "待验收")
CLOSED = ("未采纳", "已完成")
PENDING = ("待评估", "待业务确认", "待决策")
NORMAL, PAUSE, CANCEL = "调整交付约定", "暂停需求", "取消需求"


def business(r):
    return r.get("bizOwner") or r["author"]


def eligible(r, uid, people, project):
    return bool(uid and uid != business(r) and access.member(uid, project, people))


def candidates(r, people, project):
    return [uid for uid in project["members"] if eligible(r, uid, people, project)]


def bind(r, data, people, project):
    """只在创建时读取项目模板，不接受客户端指定的模式、任命或超时配置。"""
    mode = project.get("mode", "legacy")
    submitted = data.get("policyVersion")
    if mode not in MODES:
        if mode != "legacy":
            raise Problem("项目协作模式无效", 409)
        if submitted is None:
            return
    if type(submitted) is not int or submitted != project["version"]:
        raise Problem("项目规则已更新，请确认最新版本后再提交", 409)
    if mode == "legacy":
        return
    if mode == "managed":
        lead = access.effective_manager(project, people)
        if not lead:
            raise Problem("请先配置有效的项目负责人", 409)
        if business(r) in (project.get("manager"), lead):
            raise Problem("业务经办人不能同时担任本单项目负责人或代理")
    members = candidates(r, people, project)
    if not members:
        raise Problem("项目暂无可接单的开发人员")
    recipient = r["preferred"]
    if (mode == "direct" or recipient) and recipient not in members:
        raise Problem("请选择合格的项目开发人员，业务经办人不能接自己的需求")
    r.update(mode=mode, policyVersion=submitted, hours=project.get("hours", 24),
             transferHours=project.get("transferHours", 24))
    if mode == "direct":
        r.update(owner=recipient, preferred="")
        r["events"][0]["text"] += " · 指定 " + people[recipient]["name"] + " 接单"
    else:
        r["events"][0]["text"] += " · " + ("等待团队认领" if mode == "pool" else "等待负责人派单")


def pending(r):
    return next((c for c in r["changes"] if c["status"] in PENDING), None)


def expired_transfer(r):
    transfer = r.get("transfer")
    if not transfer:
        return False
    try:
        return datetime.fromisoformat(transfer["expires"]) <= datetime.fromisoformat(stamp())
    except (ValueError, TypeError, KeyError):
        return True


def active_transfer(r, people, project):
    t = r.get("transfer")
    if not t or expired_transfer(r) or r["status"] in CLOSED:
        return None
    if t["from"] != r["owner"] or not eligible(r, t["to"], people, project):
        return None
    if t.get("recovery"):
        return t if (r.get("recovery") or {}).get("from") == t["from"] else None
    return t if not r.get("recovery") and eligible(r, t["from"], people, project) else None


def reconcile(r, people, projects):
    if not r.get("transfer") or active_transfer(r, people, projects[r["project"]]):
        return False
    reason = "接手人未在期限内确认" if expired_transfer(r) else "人员或需求状态已改变"
    transfer = r.pop("transfer")
    r["events"].append(event(transfer["who"], "系统关闭交接 · " + reason))
    return True


def _resume_job(r):
    if r["pausedFrom"] not in COMMITTED:
        return "lead" if r["mode"] == "managed" else "biz"
    if not r.get("resumeDev"):
        return "dev"
    if not r.get("resumeBiz"):
        return "biz"
    return "lead"


def next_step(r, people, projects):
    """待办和文案共用主路径，返回空 actor 表示共享队列、系统管理事项或已结束。"""
    def step(actor, command, label):
        return dict(actor=actor or "", action=command, label=label)

    state, mode = r["status"], r.get("mode", "legacy")
    owner, biz = r["owner"], business(r)
    project = projects[r["project"]]
    if state in CLOSED:
        label = state
        if r.get("cancelled"):
            label = "已取消" if r.get("stoppedFrom") in COMMITTED else "已撤销"
        return step("", "", label)
    transfer = active_transfer(r, people, project)
    if transfer:
        return step(transfer["to"], "receive", "确认接手")
    if r.get("recovery"):
        return step("", "", "等待管理员指定接手人")
    lead = access.effective_manager(project, people)
    steward = lead if mode in ("managed", "legacy") else biz
    if mode == "legacy" and state == "待验收" and last_round(r).get("who") == biz:
        return step("", "", "请管理员转交业务验收职责")
    if mode == "legacy" and owner == biz:
        return step(lead, "assign", "重新指定开发")
    change = pending(r)
    if change:
        return {
            "待评估": step(owner, "impact", "评估变更"),
            "待业务确认": step(biz, "consent", "确认变更"),
            "待决策": step(steward, "decide", "决定变更"),
        }[change["status"]]
    if state == "暂缓":
        if mode == "legacy":
            return step(lead, "plan", "恢复排期")
        actor = {"dev": owner, "biz": biz, "lead": lead}[_resume_job(r)]
        return step(actor, "resume", "确认恢复")
    if state == "待补充":
        return step(biz, "supplement", "补充资料")
    if state == "已提交":
        if mode in ("pool", "legacy"):
            return step("", "claim", "认领需求" if mode == "pool" else "接单评估")
        if owner:
            return step(owner, "claim", "接单评估")
        return step(steward, "assign", "指派开发" if mode == "managed" else "重新指定开发")
    if state == "评估中":
        if r.get("reviewed") and (r.get("proposal") or {}).get("confirmed") is False:
            return step(biz, "confirm_terms", "确认交付差异")
        if r.get("reviewed") and mode in ("managed", "legacy"):
            return step(lead, "plan", "确认排期")
        return step(owner, "assess", "评估并承诺" if mode in ("pool", "direct") else "提交评估")
    if state == "已排期":
        return step(owner, "start", "开始开发")
    if state == "开发中":
        if any(not t["done"] for t in r["tasks"]):
            return step(owner, "task", "跟进内部任务")
        return step(owner, "deliver", "重新交付" if last_round(r).get("result") else "提交验收")
    return step(biz, "accept", "业务验收")


def may_convert(r, actor, people, projects):
    if r.get("recovery") or active_transfer(r, people, projects[r["project"]]):
        return False
    if not any(c["status"] == "放到下期" and not c.get("nextId") for c in r["changes"]):
        return False
    if r.get("mode") in ("direct", "pool"):
        return business(r) == actor and access.has_role(people.get(actor), access.BUSINESS)
    return access.manages(actor, r["project"], people, projects)


def role_commands(r, actor, people, projects):
    """先判定本职动作，再由 workflow._blockers 统一裁剪未决变更和任务的阻塞。"""
    project = projects[r["project"]]
    state, mode = r["status"], r["mode"]
    lead = mode == "managed" and access.manages(actor, r["project"], people, projects)
    biz = actor == business(r) and access.has_role(people.get(actor), access.BUSINESS)
    steward = lead if mode == "managed" else biz
    developer = eligible(r, actor, people, project)
    own = developer and actor == r["owner"]
    pool = mode == "pool"
    result = []
    if state in CLOSED:
        return ["scope"] if lead and state == "已完成" else []

    transfer = active_transfer(r, people, project)
    if transfer:
        if actor == transfer["to"]:
            result.append("receive")
        if actor in (transfer["to"], transfer["who"]) or (lead and not r.get("recovery")):
            result.append("cancel_handover")
    if r.get("recovery"):
        return result
    if state == "暂缓":
        if next_step(r, people, projects)["actor"] == actor:
            result.append("resume")
        if steward and r["pausedFrom"] not in COMMITTED:
            result.append("reject")
        return result
    if state == "待补充":
        return ["supplement"] if biz else []

    if own and state == "开发中":
        result.append("progress")
    if state == "待验收" and biz and actor != last_round(r).get("who") and not last_round(r).get("result"):
        result.extend(["accept", "return"])
    if state in ("已排期", "开发中") and (own or (developer and any(t["owner"] == actor for t in r["tasks"]))):
        result.append("task")
    if transfer:
        return result

    change = pending(r)
    if state == "已提交":
        if not pool and steward and any(u != r["owner"] for u in candidates(r, people, project)):
            result.append("assign")
        if developer and (pool or own):
            result.append("claim")
            if mode != "managed":
                result.append("take")
            if not pool:
                result.append("decline")
    elif state == "评估中":
        if pool and own:
            result.append("release")
        if r.get("reviewed") and r.get("proposal"):
            item = next_step(r, people, projects)
            if item["actor"] == actor:
                result.extend([item["action"], "revise_terms"])
        elif own:
            result.extend(["assess", "ask"])
    if state in ("已提交", "评估中") and steward:
        result.extend(["defer", "reject"])
    may_handover = (own and state in COMMITTED) if pool else (steward and state != "已提交")
    if may_handover and not change:
        if any(u != r["owner"] for u in candidates(r, people, project)):
            result.append("handover")
    if own and state == "已排期":
        result.append("start")
    if own and state == "开发中":
        result.append("deliver")
    if (own or lead) and state in ("已排期", "开发中"):
        result.append("add_task")
    if (own or biz or lead) and state in COMMITTED:
        result.append("request_change")
    if change:
        item = next_step(r, people, projects)
        if item["actor"] == actor:
            result.append(item["action"])
        if change["author"] == actor and (own or biz or lead):
            result.append("withdraw")
    if lead and state in COMMITTED:
        result.append("scope")
    if own or lead:
        result.append("link")
    return result


def require_recipient(r, data, people, project):
    uid = field(data, "owner", "开发人员", 32)
    if not eligible(r, uid, people, project):
        raise Problem("请选择合格的项目开发人员，业务经办人不能接自己的需求")
    return uid


def reset_assessment(r):
    r.pop("proposal", None)
    r.update(reviewed=False, acceptance=r.get("originalExpectation", ""))


def _assign(r, uid):
    r["owner"] = uid
    if r["status"] in ("已提交", "评估中", "待补充") or (
        r["status"] == "暂缓" and r["pausedFrom"] not in COMMITTED
    ):
        reset_assessment(r)


def _schedule(r):
    proposal = r["proposal"]
    r.update(status="开发中" if proposal["begin"] else "已排期", forecastDue="",
             acceptance=proposal["acceptance"], due=proposal["due"], scope=True)
    return "承诺 " + r["due"] + " 交付" + ("，同时开始开发" if proposal["begin"] else "")


def _proposal_date(data, label):
    due = valid_date(data, "due", label)
    reason = field(data, "pastReason", "历史日期补录原因") if due < stamp()[:10] else ""
    return due, reason


def _assessment(r, actor, cmd, data, people, project):
    if cmd in ("take", "assess"):
        acceptance = field(data, "acceptance", "验收条件")
        due, reason = _proposal_date(data, "承诺交付日")
        note = field(data, "note", "评估说明", required=False)
        differs = (r["wanted"] and due > r["wanted"]) or acceptance != r["originalExpectation"]
        prefix = "接单并评估" if cmd == "take" else "完成需求评估"
        proposal = dict(who=actor, at=stamp(), acceptance=acceptance, due=due, note=note, pastReason=reason,
                        confirmed=not differs, begin=r["mode"] != "managed" and data.get("begin") is True)
        r.update(owner=actor, status="评估中", reviewed=True, proposal=proposal, note=note)
        text = f"{prefix} · {due} · {acceptance}" + (" · " + note if note else "")
        if reason:
            text += " · 历史补录 · " + reason
        if differs:
            return text + " · 等待业务确认"
        return text + (" · 等待负责人排期" if r["mode"] == "managed" else " · " + _schedule(r))

    if cmd == "revise_terms":
        note = field(data, "note", "退回原因")
        reset_assessment(r)
        r["note"] = note
        return "退回复评 · " + note
    proposal = r["proposal"]
    if proposal["who"] != r["owner"] or not eligible(r, r["owner"], people, project):
        raise Problem("开发人员已变更，请先重新评估", 409)
    if any(data[k] != proposal[k] for k in ("due", "acceptance") if k in data):
        raise Problem("本次方案与开发评估不符，请退回复评")
    if cmd == "confirm_terms":
        note = field(data, "note", "确认说明", required=False)
        proposal.update(confirmed=True, confirmedBy=actor, confirmedAt=stamp())
        text = "业务确认交付差异" + (" · " + note if note else "")
        return text + (" · 等待负责人排期" if r["mode"] == "managed" else " · 开发原约定生效，" + _schedule(r))
    return "确认排期 · " + _schedule(r)


def _handover(r, actor, cmd, data, people, project):
    if cmd in ("assign", "handover"):
        uid = require_recipient(r, data, people, project)
        if uid == r["owner"]:
            raise Problem("请选择其他项目开发人员")
        note = field(data, "note", "交接原因", required=cmd == "handover")
        if cmd == "assign":
            _assign(r, uid)
            r["assignedAt"] = stamp()
            return "指派 " + people[uid]["name"] + " 接单" + (" · " + note if note else "")
        task_ids = data.get("taskIds", [])
        if task_ids and actor == business(r):
            raise Problem("业务经办人不能安排内部任务交接", 403)
        allowed = {t["id"] for t in r["tasks"] if t["owner"] == r["owner"] and not t["done"]}
        if not isinstance(task_ids, list) or any(type(i) is not int or i not in allowed for i in task_ids):
            raise Problem("仅可移交原开发人员的未完成任务")
        at = stamp()
        expires = datetime.fromisoformat(at) + timedelta(hours=r["transferHours"])
        r["transfer"] = {"from": r["owner"], "to": uid, "who": actor, "at": at,
                         "reason": note, "taskIds": task_ids, "expires": expires.isoformat()}
        return f"发起开发交接 · {people[uid]['name']} · {note}"
    if cmd in ("decline", "release"):
        note = field(data, "note", "原因")
        _assign(r, "")
        r.update(status="已提交", note=note, assignedAt=stamp())
        return ("放回队列" if cmd == "release" else "无法承接") + " · " + note
    t = r["transfer"]
    if cmd == "cancel_handover":
        note = field(data, "note", "原因")
        r.pop("transfer")
        return ("拒绝接手" if actor == t["to"] else "撤销交接") + " · " + note
    for task in r["tasks"]:
        if task["owner"] == t["from"] and not task["done"] and task["id"] in t.get("taskIds", []):
            task["owner"] = actor
            r["events"].append(dict(event(actor, "移交内部任务 · " + task["title"]), internal=True))
    r.pop("transfer")
    _assign(r, actor)
    if t.get("recovery"):
        r.pop("recovery")
        r.pop("resumeDev", None)
        r.pop("resumeBiz", None)
        if r["status"] == "已提交":
            r["status"] = "评估中"
        change = pending(r)
        if change and change["status"] != "待评估":
            reassess(change, actor, "开发交接后重新评估")
    return "确认接手 · " + people[actor]["name"]


def _review_date(data):
    review = valid_date(data, "review", "复核日")
    if review < stamp()[:10]:
        raise Problem("复核日不能早于今天")
    return review


def _pause(r, note, review):
    r.update(pausedFrom=r["status"], status="暂缓", review=review, note=note)


def _stop(r, note, cancel):
    r.update(stoppedFrom=r.get("pausedFrom") or r["status"], status="未采纳",
             note=note, cancelled=cancel, scope=False)


def _exception(r, actor, cmd, data, people, project):
    note = field(data, "note", "说明", required=cmd != "resume")
    if cmd == "defer":
        _pause(r, note, _review_date(data))
        return f"暂缓安排 · {note} · {r['review']} 复核"
    if cmd == "reject":
        _stop(r, note, r["mode"] != "managed")
        return ("业务撤销" if r["cancelled"] else "决定不采纳") + " · " + note
    if r["owner"] and not eligible(r, r["owner"], people, project):
        raise Problem("原开发人员已失效，请先交接", 409)
    if not candidates(r, people, project):
        raise Problem("暂无合格开发人员，请先补齐成员", 409)
    if r["pausedFrom"] in COMMITTED:
        job = _resume_job(r)
        if job == "dev":
            r["resumeDev"] = actor
            return "开发同意恢复 · " + note
        if job == "biz" and r["mode"] == "managed":
            r["resumeBiz"] = actor
            return "业务同意恢复 · " + note
    for key in ("resumeDev", "resumeBiz", "review"):
        r.pop(key, None)
    r.update(status=r.pop("pausedFrom"), note=note)
    return "恢复办理 · " + r["status"] + (" · " + note if note else "")


def reassess(change, actor, note):
    keys = ("impact", "assessed", "assessor", "due", "pastReason", "consent")
    revision = {k: change.pop(k) for k in keys if k in change}
    revision.update(who=actor, note=note, at=stamp())
    change.setdefault("revisions", []).append(revision)
    change["status"] = "待评估"
    return "退回变更重评 · " + note


def adopt_adjustment(r, change, actor, note, data):
    """新旧单共用验收保护。仅调整日期保留本轮，其他实质调整可明确要求重交。"""
    if any(k in data and data[k] != change[k] for k in ("due", "acceptance")):
        raise Problem("调整内容与评估方案不符，请退回复评")
    changed = change["acceptance"] != r["acceptance"]
    rework = r["status"] == "待验收" and (changed or data.get("rework") is True)
    if rework:
        conclude_round(r, actor, note, changed=True)
        r["status"] = "开发中"
    if rework or changed or change["due"] != r["due"]:
        r.update(acceptance=change["acceptance"], due=change["due"], forecastDue="")
        return "本期增加"
    return "维持原约定"


def _change(r, actor, cmd, data):
    if cmd == "request_change":
        kind = data.get("kind", NORMAL)
        if kind not in (NORMAL, PAUSE, CANCEL):
            raise Problem("请选择有效的变更类型")
        proposal = field(data, "proposal", "变更内容") if kind == NORMAL else kind
        change = dict(
            id=len(r["changes"]) + 1, author=actor, at=stamp(), before=snapshot(r),
            kind=kind, proposal=proposal, reason=field(data, "reason", "申请原因"),
            acceptance=field(data, "acceptance", "拟定验收条件") if kind == NORMAL else r["acceptance"],
            status="待评估", review=_review_date(data) if kind == PAUSE else "",
        )
        r["changes"].append(change)
        return "申请变更 · " + proposal
    change = pending(r)
    if not change or str(change["id"]) != str(data.get("item")):
        raise Problem("变更已更新，请刷新", 409)
    kind = change.get("kind", NORMAL)
    if cmd == "impact":
        due, reason = _proposal_date(data, "建议交付日") if kind == NORMAL else (r["due"], "")
        change.update(assessor=actor, assessed=stamp(), impact=field(data, "impact", "影响说明"),
                      due=due, pastReason=reason, status="待业务确认" if r["mode"] == "managed" else "待决策")
        return "评估变更影响 · " + change["impact"] + (" · 历史补录 · " + reason if reason else "")
    note = field(data, "note", "说明")
    if cmd == "withdraw":
        change.update(status="已撤回", withdrawn=stamp(), withdrawalNote=note)
        return "撤回变更 · " + note
    if cmd == "consent":
        choice = data.get("choice")
        if choice == "退回重评":
            return reassess(change, actor, note)
        if choice not in ("同意调整", "不同意调整"):
            raise Problem("请选择业务意见")
        change.update(status="待决策", consent=dict(who=actor, at=stamp(), choice=choice, note=note))
        return f"业务意见 · {choice} · {note}"

    decision = field(data, "decision", "决策", 10)
    if decision == "退回重评":
        return reassess(change, actor, note)
    allowed = ("本期增加", "放到下期") if kind == NORMAL else ("同意" + kind,)
    if decision not in (*allowed, "维持原约定"):
        raise Problem("所选决定不适用于此变更")
    before = snapshot(r)
    if decision in ("本期增加", "同意" + PAUSE, "同意" + CANCEL):
        consent = change.get("consent") or {}
        if r["mode"] == "managed" and (
            consent.get("choice") != "同意调整" or consent.get("who") != business(r)
        ):
            raise Problem("业务经办人尚未同意本次调整")
        if change["assessor"] != r["owner"]:
            raise Problem("开发人员已变更，请退回复评", 409)
        if kind == CANCEL:
            _stop(r, note, True)
            decision = "已取消"
        elif kind == PAUSE:
            _pause(r, note, _review_date(change))
            decision = "已暂缓"
        else:
            decision = adopt_adjustment(r, change, actor, note, data)
    change.update(status=decision, decider=actor, decided=stamp(), decisionNote=note,
                  decisionBefore=before, after=snapshot(r))
    return f"变更决定 · {decision} · {note}"


def apply(r, actor, cmd, data, people, project):
    if cmd in ("take", "assess", "confirm_terms", "revise_terms", "plan"):
        return _assessment(r, actor, cmd, data, people, project)
    if cmd in ("assign", "decline", "release", "handover", "receive", "cancel_handover"):
        return _handover(r, actor, cmd, data, people, project)
    if cmd in ("defer", "reject", "resume"):
        return _exception(r, actor, cmd, data, people, project)
    if cmd in ("request_change", "impact", "consent", "decide", "withdraw"):
        return _change(r, actor, cmd, data)
    # 通用动作沿用历史实现。
    return None
