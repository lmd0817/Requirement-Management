"""单组织的多角色入口、项目管理关系与需求数据范围."""

from demo import PEOPLE, PROJECT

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


def manages(actor, project_id, people=None, projects=None):
    ppl = people or PEOPLE
    projs = projects or PROJECT
    return (
        has_role(ppl.get(actor), MANAGER)
        and projs.get(project_id, {}).get("manager") == actor
    )


def can_read(actor, r, people=None, projects=None):
    ppl = people or PEOPLE
    projs = projects or PROJECT
    person = ppl.get(actor)
    if not person:
        return False
    # 职责分离: 只有纯系统管理员无法查看需求单; 若同时兼任业务/开发/项目负责人, 则按对应角色放行.
    if has_role(person, MANAGER) and manages(actor, r["project"], ppl, projs):
        return True
    if has_role(person, DELIVERY) and (
        projs.get(r["project"], {}).get("team") == person["team"]
        or r["owner"] == actor
        or r["author"] == actor
        or any(task["owner"] == actor for task in r["tasks"])
    ):
        return True
    if has_role(person, BUSINESS) and r["author"] == actor:
        return True
    return False


def project_catalog(actor, visible, people=None, projects=None):
    ppl = people or PEOPLE
    projs = projects or PROJECT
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
            p["team"] == person["team"] or p["id"] in visible_ids
        ):
            result.append(p)
    return result


def present_request(actor, r, readable_ids, by_id, people=None, projects=None):
    ppl = people or PEOPLE
    projs = projects or PROJECT
    person = ppl.get(actor)
    result = r.copy()
    if "comments" not in result:
        result["comments"] = []

    # 仅当当前用户在此单不承担开发或项目管理职责时, 才对外隐藏内部子任务.
    is_internal = (
        has_role(person, DELIVERY)
        or manages(actor, r["project"], ppl, projs)
        or r["owner"] == actor
        or any(t["owner"] == actor for t in r.get("tasks", []))
    )
    if not is_internal:
        result["tasks"] = []
        result["events"] = [
            e
            for e in r["events"]
            if not e["text"].startswith(("拆分内部任务", "完成任务", "重新打开任务"))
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
