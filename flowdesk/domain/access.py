"""单组织的多角色入口、项目管理关系与需求数据范围."""

from .records import stamp

BUSINESS = "业务提交人"
DELIVERY = "交付负责人"
MANAGER = "项目负责人"
ADMIN = "系统管理员"

PAGES_BY_ROLE = {
    BUSINESS: ("requests",),
    DELIVERY: ("team", "changes"),
    MANAGER: ("projects", "scope", "home", "team", "changes", "baselines"),
    ADMIN: ("admin_users", "admin_projects", "admin_settings"),
}


def user_roles(person):
    """返回人员拥有的全部角色列表, 兼容单角色历史数据结构."""
    if not person:
        return []
    roles = person.get("roles")
    if isinstance(roles, (list, tuple)) and roles:
        return list(roles)
    role = person.get("role")
    return [role] if role else []


def has_role(person, target_role):
    return target_role in user_roles(person)


def pages_for_user(person):
    """按用户所承担全部角色合并可用页面并保留合理入口顺序."""
    roles = user_roles(person)
    order = (MANAGER, DELIVERY, BUSINESS, ADMIN)
    result = []
    for role in order:
        if role in roles:
            for p in PAGES_BY_ROLE[role]:
                if p not in result:
                    result.append(p)
    return tuple(result)


def enabled(person, role):
    return bool(person and person.get("active", True) and has_role(person, role))


def effective_manager(project, people):
    """代理有效至北京时间截止日结束。代理失效后恢复原任负责人。"""
    proxy = project.get("proxy")
    if (proxy and (project.get("proxyUntil") or "") >= stamp()[:10]
            and enabled(people.get(proxy), MANAGER)):
        return proxy
    uid = project.get("manager")
    return uid if uid and enabled(people.get(uid), MANAGER) else ""


def manages(actor, project_id, people=None, projects=None):
    return bool(actor) and effective_manager((projects or {}).get(project_id, {}), people or {}) == actor


def member(uid, project, people):
    return uid in project.get("members", []) and enabled(people.get(uid), DELIVERY)


def _internal(actor, r, ppl, projs):
    """以实际单据职责判断，不能仅凭账号兼任开发而读取内部信息。"""
    project = projs.get(r["project"], {})
    legacy = r.get("mode", "legacy") == "legacy"
    if (legacy or r["mode"] == "managed") and manages(actor, r["project"], ppl, projs):
        return True
    person = ppl.get(actor)
    if not enabled(person, DELIVERY):
        return False
    if legacy:
        return (project.get("team") == person["team"] or r["owner"] == actor
                or any(t["owner"] == actor for t in r.get("tasks", [])))
    return (member(actor, project, ppl)
            and actor != (r.get("bizOwner") or r["author"]))


def can_read(actor, r, people=None, projects=None):
    ppl = people or {}
    projs = projects or {}
    person = ppl.get(actor)
    if not person or not person.get("active", True):
        return False
    if _internal(actor, r, ppl, projs):
        return True
    if has_role(person, BUSINESS) and actor in (r["author"], r.get("bizOwner")):
        return True
    return (r.get("mode", "legacy") == "legacy" and has_role(person, DELIVERY)
            and r["author"] == actor)


def project_catalog(actor, visible, people=None, projects=None):
    ppl = people or {}
    projs = projects or {}
    person = ppl.get(actor)
    if not person:
        return []
    if has_role(person, BUSINESS) or has_role(person, ADMIN):
        return list(projs.values())
    visible_ids = {r["project"] for r in visible}
    result = []
    for p in projs.values():
        if manages(actor, p["id"], ppl, projs):
            result.append(p)
        elif has_role(person, DELIVERY) and (
            (p.get("mode", "legacy") == "legacy" and p["team"] == person["team"])
            or member(actor, p, ppl) or p["id"] in visible_ids
        ):
            result.append(p)
    return result


def present_request(actor, r, readable_ids, by_id, people=None, projects=None):
    ppl = people or {}
    projs = projects or {}
    result = r.copy()
    if "comments" not in result:
        result["comments"] = []
    if r.get("recovery"):
        # 停用原因属于账号管理记录，仅通过管理员目录提供。
        result["recovery"] = {k: v for k, v in r["recovery"].items() if k != "reason"}

    # 仅当当前用户在此单不承担开发或项目管理职责时, 才对外隐藏内部子任务.
    if not _internal(actor, r, ppl, projs):
        result["tasks"] = []
        if r.get("transfer"):
            result["transfer"] = {k: v for k, v in r["transfer"].items() if k != "taskIds"}
        result["events"] = [
            e
            for e in r["events"]
            if not e.get("internal") and not e["text"].startswith(("拆分内部任务", "完成任务", "重新打开任务"))
        ]

    if r["related"] and r["related"] not in readable_ids:
        result["related"] = ""
        source = by_id.get(r["related"])
        if source:
            result["relatedProgress"] = {
                "status": source["status"],
                "due": source["due"],
            }
    result["events"] = [
        (
            {**e, "text": "关联了同类需求"}
            if e["text"].startswith("关联相同诉求 · ")
            and e["text"].partition(" · ")[2] not in readable_ids
            else e
        )
        for e in result["events"]
    ]
    return result
