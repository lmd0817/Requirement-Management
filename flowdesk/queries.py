"""工作区快照与版本轮询。先鉴权，再决定能否返回无变化响应。"""

from datetime import datetime

from .directory import people_map, project_map
from .display import read_display
from .domain.access import BUSINESS, has_role, manages, pages_for_user, present_request, project_catalog
from .domain.records import STATUS, ZONE
from .domain.status import describe
from .domain import workflow
from .repository import project_baselines, related_progress, revision, visible_requests


def workspace(db, session, since, clock=None):
    actor = session["actor"]
    current = revision(db)
    now = datetime.now(ZONE)
    day = now.date().isoformat()
    minute = now.isoformat(timespec="minutes")
    if (since == str(current) and not session["must_change_password"]
            and clock in (None, day, minute)):
        return dict(unchanged=True, me=actor, revision=current)
    people = people_map(db)
    user = people[actor]
    pages = pages_for_user(user)
    result = dict(
        workspaceVersion=3, platformVersion=4, me=actor, myUsername=session["username"],
        mustChangePassword=bool(session["must_change_password"]), revision=current,
        pages=pages, home=pages[0], canCreate=False, users=[user], projects=[],
        statuses=STATUS, requests=[], baselines=[],
    )
    if session["must_change_password"]:
        return result
    projects = project_map(db)
    visible = visible_requests(db, actor, people, projects)
    display = read_display(db)
    # 过期交接只在查询副本中失效。写入命令在行锁内重新校验。
    for record in visible:
        workflow.reconcile(record, people, projects)
    ids = {r["id"] for r in visible}
    missing = {r["related"] for r in visible if r["related"]} - ids
    progress = related_progress(db, missing)
    managed = {pid for pid in projects if manages(actor, pid, people, projects)}
    def present(record):
        row = present_request(actor, record, ids, progress, people, projects)
        if row.get("origin", {}).get("id") not in ids:
            row.pop("origin", None)
        row["changes"] = [
            {k: v for k, v in change.items() if k != "nextId" or v in ids}
            | ({"converted": True} if change.get("nextId") else {})
            for change in row["changes"]
        ]
        row.update(actions=workflow.actions(record, actor, people, projects),
                   nextStep=workflow.next_step(record, people, projects),
                   presentation=describe(record, display["prefs"], now=now))
        return row

    timed = any(r.get("transfer") or (r["status"] == "已提交" and r.get("hours")) for r in visible)
    result.update(
        display=display, clock=minute if timed else day,
        users=[{key: person[key] for key in ("id", "name", "role", "roles", "team", "color", "active")}
               for person in people.values()],
        projects=project_catalog(actor, visible, people, projects),
        canCreate=has_role(user, BUSINESS),
        requests=[present(r) for r in visible],
        baselines=project_baselines(db, managed),
    )
    return result
