"""正式产物多账号联调。只使用显式测试库下的临时 schema 和本机随机端口。"""
import argparse
import os
import secrets
import socket
import sys
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path

import uvicorn
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from test_postgres import ProductionTest
from flowdesk.domain.access import BUSINESS, DELIVERY, MANAGER
from flowdesk.domain.records import ZONE


@contextmanager
def running_app():
    if not os.environ.get("FLOWDESK_TEST_DSN"):
        raise RuntimeError("请显式设置专用 FLOWDESK_TEST_DSN")
    team = ProductionTest()
    try:
        team.setUp()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
            server = uvicorn.Server(uvicorn.Config("flowdesk.api:app", log_level="error", access_log=False))
            thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
            thread.start()
            try:
                for _ in range(200):
                    if server.started:
                        break
                    if not thread.is_alive():
                        raise RuntimeError("临时服务启动失败")
                    time.sleep(0.05)
                assert server.started
                yield team, f"http://127.0.0.1:{port}"
            finally:
                server.should_exit = True
                thread.join(timeout=15)
                assert not thread.is_alive()
    finally:
        team.doCleanups()


def seed(team):
    names = {"biz": ("林晓", BUSINESS), "dev": ("陈明", DELIVERY),
             "other": ("周敏", DELIVERY), "lead": ("季文", MANAGER), "nextbiz": ("江琳", BUSINESS)}
    passwords = {"admin": team.new_password}
    for uid, (name, role) in names.items():
        passwords[uid] = secrets.token_urlsafe(18)
        team.api("admin/users", dict(username=uid, password=passwords[uid], name=name, team="产品研发",
                                     roles=[role], mustChangePassword=False))
    for mode, name in [("direct", "质检工具"), ("pool", "商户平台"), ("managed", "财务系统")]:
        team.api("admin/projects", dict(id=mode, mode=mode, name=name, team="产品研发",
                                        manager="lead" if mode == "managed" else "",
                                        owner="dev", members=["dev", "other"], hours=12, transferHours=8))
    return passwords


def check(out=None):
    with running_app() as (team, base), sync_playwright() as pw:
        passwords = seed(team)
        browser = pw.chromium.launch()
        errors = []
        pages = {}
        today = datetime.now(ZONE).date()
        due = (today + timedelta(days=4)).isoformat()
        later = (today + timedelta(days=7)).isoformat()

        def capture(page, label):
            if out:
                out.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(out / ("formal-" + label + ".png")), animations="disabled")

        def login(uid):
            p = browser.new_page(viewport=dict(width=1440, height=940))
            p.set_default_timeout(5500)
            p.on("pageerror", lambda e: errors.append((uid, str(e))))
            p.goto(base)
            p.locator('[name="username"]').fill(uid)
            p.locator('[name="password"]').fill(passwords[uid])
            p.locator("#signin-form [type=submit]").click()
            expect(p.locator("main h1")).to_be_visible()
            pages[uid] = p
            return p

        def visit(uid, location):
            p = pages[uid]
            p.goto(f"{base}/?check={time.monotonic_ns()}#{location}")
            expect(p.locator("main h1")).to_be_visible()
            if location.startswith("req/"):
                expect(p.locator('[aria-label="需求详情"]')).to_be_visible()
            return p

        def submit(p, path, click):
            with p.expect_response(lambda resp: resp.url == base + "/api/" + path
                                   and resp.request.method == "POST") as saved:
                click()
            assert saved.value.ok, (path, saved.value.status, saved.value.json().get("error"))
            return saved.value.json()

        def fill(p, **fields):
            for name, value in fields.items():
                field = p.locator("#edit-form [name=" + name + "]")
                if field.evaluate("el => el.tagName") == "SELECT":
                    field.select_option(value)
                elif isinstance(value, bool):
                    field.set_checked(value)
                else:
                    field.fill(value)

        def create(pid, title):
            p = visit("biz", "requests")
            p.locator('[data-act="new"]:visible').first.click()
            p.locator("#request-project").select_option(pid)
            p.locator("#request-title").fill(title)
            p.locator("#request-description").fill("复核记录中没有显示实际操作人")
            p.locator("#request-expectation").fill("显示复核人")
            p.locator("#request-wanted").fill(due)
            if pid == "direct":
                p.locator("#request-preferred").select_option("dev")
            rid = submit(p, "requests", p.locator("#edit-form [type=submit]").click)["id"]
            expect(p.locator('[aria-label="需求详情"]')).to_be_visible()
            return rid

        def act(uid, rid, cmd, **fields):
            print(uid, rid, cmd, flush=True)
            p = visit(uid, "req/" + rid)
            drawer = p.locator('[aria-label="需求详情"]')
            button = drawer.locator('[data-cmd="' + cmd + '"]:visible').first
            if not button.count():
                drawer.get_by_role("button", name="更多操作").click()
            if cmd == "start":
                submit(p, "requests/" + rid, button.click)
                return p
            button.click()
            expect(p.locator("#edit-form")).to_be_visible()
            attachment = fields.pop("attachment", None)
            fill(p, **fields)
            if attachment:
                p.locator("#edit-form input[type=file]").set_input_files(
                    dict(name=attachment, mimeType="text/plain", buffer=b"delivered"))
                expect(p.locator("#edit-form").get_by_text(attachment).first).to_be_visible()
            submit(p, "requests/" + rid, p.locator("#edit-form [type=submit]").click)
            expect(p.locator("#edit-form")).to_have_count(0)
            return p

        admin, biz, dev, other, _ = [login(uid) for uid in ("admin", "biz", "dev", "other", "lead")]
        direct = create("direct", "质检工具优化")
        pool = create("pool", "商户复核记录")
        managed = create("managed", "对账单明细")
        visit("biz", "requests")
        biz.get_by_label("按阶段筛选").select_option("待接收")
        expect(biz.locator("tbody [data-row]")).to_have_count(3)
        for key in ("待接单", "待认领", "待派单"):
            expect(biz.locator("tbody [data-state=" + key + "]")).to_have_count(1)
        capture(biz, "intake")
        admin.locator('aside [data-val=admin_display]').click()
        admin.locator('[name="alias-待接单"]').fill("待开发接收")
        admin.locator('[name="nearDays"]').fill("5")
        submit(admin, "admin/display", admin.get_by_role("button", name="保存设置").click)
        expect(biz.locator("tbody").get_by_text("待开发接收")).to_be_visible(timeout=12000)
        biz.get_by_label("按办理状态筛选").select_option("待接单")
        expect(biz.locator("tbody [data-row]")).to_have_count(1)
        admin.get_by_role("button", name="恢复默认").click()
        submit(admin, "admin/display", admin.get_by_role("button", name="确认恢复").click)
        expect(biz.locator("tbody").get_by_text("待接单", exact=True)).to_be_visible(timeout=12000)
        print("PASS intake and live aliases", flush=True)
        act("dev", direct, "decline", note="由周敏协助")
        act("biz", direct, "assign", owner="other")
        act("other", direct, "take", acceptance="显示复核人及其部门", due=later)
        act("biz", direct, "confirm_terms", note="确认按新时间验收")
        act("other", direct, "start")
        act("other", direct, "deliver", note="已展示复核人", attachment="round1.txt")
        act("biz", direct, "return", note="还缺部门字段")
        act("other", direct, "deliver", note="已增加部门字段", attachment="round2.txt")
        act("biz", direct, "accept", note="姓名和部门均已核对")
        visit("biz", "req/" + direct)
        rounds = biz.locator("[data-round]")
        expect(rounds).to_have_count(2)
        for i, note in enumerate(("还缺部门字段", "姓名和部门均已核对"), 1):
            item = biz.locator(f"[data-round='{i}']")
            for part in (note, "周敏", "林晓", f"round{i}.txt", "验收退回" if i == 1 else "验收通过"):
                expect(item).to_contain_text(part)
        capture(biz, "rounds")
        print("PASS direct, reassignment, terms and two signed rounds", flush=True)
        act("dev", pool, "claim")
        act("dev", pool, "ask", note="请补充报表口径")
        act("biz", pool, "supplement", note="以门店提交记录为准")
        act("dev", pool, "assess", acceptance="显示复核人", due=due)
        act("dev", pool, "handover", owner="other", note="由周敏继续开发")
        act("other", pool, "receive")
        act("other", pool, "start")
        act("other", pool, "deliver", note="报表已更新")
        act("biz", pool, "accept", note="报表核对正确")
        print("PASS pool, supplement, handover and closure", flush=True)
        act("lead", managed, "assign", owner="dev")
        act("dev", managed, "claim")
        act("dev", managed, "assess", acceptance="显示复核人", due=due)
        act("lead", managed, "plan")
        act("dev", managed, "start")
        act("biz", managed, "request_change", proposal="加入工号", acceptance="显示复核人与工号", reason="避免同名")
        act("dev", managed, "impact", impact="增加一列", due=later)
        act("biz", managed, "consent", choice="同意调整", note="可调整交付日")
        act("lead", managed, "decide", decision="本期增加", note="按调整后的计划执行")
        act("dev", managed, "deliver", note="已增加工号字段")
        act("biz", managed, "accept", note="工号审核无误")
        token = team.login("biz", passwords["biz"])
        rows = team.api("state", token=token)["requests"]
        assert len(rows) == 3 and all(r["status"] == "已完成" for r in rows)
        assert next(r for r in rows if r["id"] == managed)["due"] == later
        print("PASS managed assignment, change consent and approval", flush=True)
        for i in range(197):
            mode = ("pool", "direct", "managed")[i % 3]
            team.api("requests", dict(title=f"门店对账核对 {i+1:03d}", description="核对各门店交付数据",
                                      project=mode, preferred="dev" if mode == "direct" else "",
                                      policyVersion=1, acceptance="金额无误", wanted=due), token)
        for width in (1440, 1024, 390, 320):
            biz.set_viewport_size(dict(width=width, height=860))
            visit("biz", "requests")
            expect(biz.locator("tbody [data-row]")).to_have_count(15)
            pager = biz.get_by_label("每页条数")
            pager.select_option("50")
            expect(biz.locator("tbody [data-row]")).to_have_count(50)
            biz.get_by_label("跳到指定页").select_option("4")
            expect(biz.locator("tbody [data-row]")).to_have_count(50)
            assert biz.evaluate("document.documentElement.scrollWidth <= innerWidth")
            biz.locator("tbody [data-preview-id]:visible").first.click()
            preview = biz.get_by_role("dialog", name="需求预览")
            expect(preview).to_be_visible()
            preview.get_by_role("button", name="下一条").click()
            biz.keyboard.press("Escape")
            expect(preview).to_be_hidden()
            biz.get_by_role("button", name="看板", exact=True).click()
            lanes = biz.locator("[data-lane]")
            expect(lanes).to_have_count(2)
            assert all(lane.locator("[data-preview-id]").count() <= 3 for lane in lanes.all())
            assert biz.evaluate("document.documentElement.scrollWidth <= innerWidth")
            if width == 1440:
                capture(biz, "volume")
            biz.get_by_role("button", name="查看待接收全部").first.click()
            expect(biz.get_by_text("返回分栏", exact=True)).to_be_visible()
            biz.get_by_text("返回分栏", exact=True).click()
            expect(lanes).to_have_count(2)
        print("PASS 200 records, 4 widths, pagination, preview and drilldown", flush=True)
        # 保留两人的旧表单，让数据库竞争与浏览器 409 提示分别受到验证。
        login("nextbiz")
        extra = team.api("requests", dict(project="pool", policyVersion=1, title="临时协作",
                                         description="核对接手", acceptance="移交清晰", wanted=due),
                         team.login("nextbiz", passwords["nextbiz"]))["id"]
        for uid in ("dev", "other"):
            visit(uid, "req/" + extra)
            pages[uid].locator('[aria-label="需求详情"] [data-cmd="claim"]').click()
            expect(pages[uid].locator("#edit-form")).to_be_visible()
        submit(other, "requests/" + extra, other.locator("#edit-form [type=submit]").click)
        with dev.expect_response(lambda r: r.request.method == "POST" and r.url.endswith(extra)) as stale:
            dev.locator("#edit-form [type=submit]").click()
        assert stale.value.status == 409
        dev.get_by_text("查看最新原单", exact=True).click()
        expect(dev.locator("#edit-form")).to_contain_text("周敏")
        expect(dev.locator("#edit-form [type=submit]")).to_be_disabled()
        act("other", extra, "assess", due=due, acceptance="移交清晰", begin=True)

        def manage(name, button, path, target=""):
            visit("admin", "admin_users")
            row = admin.locator("tbody tr").filter(has_text=name)
            row.get_by_role("button", name=button, exact=True).click()
            dialog = admin.get_by_role("dialog")
            if target:
                dialog.locator('[name=toUser]').select_option(target)
            else:
                dialog.locator('[name=reason]').fill("隔离账号停用演练")
            submit(admin, "admin/users/" + path, dialog.locator("[type=submit]").click)
            expect(dialog).to_have_count(0)

        manage("江琳", "工作交接", "handover", "biz")
        manage("周敏", "紧急停用", "suspend")
        visit("biz", "req/" + extra)
        detail = biz.locator('[aria-label="需求详情"]')
        expect(detail).to_contain_text("待恢复办理人")
        expect(detail).not_to_contain_text("隔离账号停用演练")
        manage("周敏", "恢复办理", "recover", "dev")
        act("dev", extra, "receive")
        act("dev", extra, "deliver", note="请新业务经办人确认")
        act("biz", extra, "accept", note="新经办人确认验收")
        record = next(r for r in team.api("state", token=token)["requests"] if r["id"] == extra)
        assert record["author"] == "nextbiz" and record["bizOwner"] == "biz"
        assert record["rounds"][0]["result"]["who"] == "biz"
        print("PASS stale form, business handover, suspension, recovery and closure", flush=True)
        assert not errors, errors
        browser.close()


def check_boundaries():
    """复核时发现的两处跨版本边界，使用并发账号和独立页面读取结果。"""
    with running_app() as (team, base), sync_playwright() as pw:
        passwords = seed(team)
        password = secrets.token_urlsafe(18)
        team.api("admin/users", dict(username="mix", name="李乔", roles=[MANAGER, DELIVERY],
                                     password=password, team="产品研发", mustChangePassword=False))
        user = team.login("mix", password)
        dev = team.login("dev", passwords["dev"])
        biz = team.login("biz", passwords["biz"])
        project = dict(id="mixed", name="产品中心", manager="mix", owner="dev", team="产品研发")
        team.api("admin/projects", project)
        payload = dict(project="mixed", title="旧单纳入基线", description="使用原流程")
        one = team.api("requests", payload, biz)["id"]
        team.api("requests/" + one, dict(cmd="arrange", version=1, owner="dev",
                                          acceptance="签字", due="2099-01-01"), user)
        team.api("admin/projects", dict(project, version=1, mode="direct", members=["dev", "mix"]))
        two = team.api("requests", dict(payload, title="直派单不入基线", preferred="dev",
                                        policyVersion=2, acceptance="签字"), biz)["id"]
        team.api("requests/" + two, dict(cmd="take", version=1, acceptance="签字", due="2099-01-01"), dev)
        assert {r["id"] for r in team.api("state", token=user)["requests"] if r["scope"]} == {one, two}
        browser = pw.chromium.launch()
        errors = []

        def admin_or_lead(uid, pwd, tab):
            page = browser.new_page(viewport=dict(width=1280, height=920))
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.set_default_timeout(6000)
            page.goto(base)
            page.locator('[name="username"]').fill(uid)
            page.locator('[name="password"]').fill(pwd)
            page.locator('#signin-form [type=submit]').click()
            page.locator('aside [data-val=' + tab + ']').click()
            return page

        lead = admin_or_lead("mix", password, "baselines")
        lead.get_by_role("button", name="确认本期范围").click()
        form = lead.locator("#edit-form")
        expect(form).to_contain_text("将固化以下 1 条")
        expect(form).to_contain_text(one)
        expect(form).not_to_contain_text(two)
        form.locator('[type=submit]').click()
        expect(lead.get_by_text("当前范围与基线完全一致")).to_be_visible()
        saved = team.api("state", token=user)["baselines"][0]["items"]
        assert [r["id"] for r in saved] == [one]
        admin = admin_or_lead("admin", passwords["admin"], "admin_display")
        admin.get_by_role("button", name="恢复默认").click()
        confirm = admin.get_by_role("button", name="确认恢复")
        expect(confirm).to_be_enabled()
        current = team.api("state")["display"]
        current["prefs"]["nearDays"] = 8
        team.api("admin/display", dict(version=current["version"], prefs=current["prefs"]))
        expect(confirm).to_be_disabled(timeout=12000)
        assert team.api("state")["display"]["prefs"]["nearDays"] == 8
        assert not errors, errors
        browser.close()
        print("PASS mixed-mode snapshot parity and stale reset protection")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screens", type=Path)
    check(parser.parse_args().screens)
    check_boundaries()
