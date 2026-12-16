"""Offline, browser-only acceptance of the scope, baseline and change workflows."""
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


INDEX = (Path(__file__).resolve().parents[1] / "prototype" / "index.html").as_uri()


def verify(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 825})
    errors = []
    page.set_default_timeout(3500)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("request", lambda req: errors.append(req.url) if req.url.startswith(("http:", "https:")) else None)
    page.goto(INDEX + "#base")
    find = page.locator
    modal = find("#dialog")

    def act(name):
        find(f'[data-do="{name}"]:visible').first.click()

    def nav(name):
        if not find("aside").is_visible():
            act("menu")
        act("page:" + name)

    def change_user(name):
        act("roles")
        modal.locator(f'[data-do="role:{name}"]').click()

    def fits():
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        if modal.is_visible():
            assert modal.evaluate("el => el.scrollWidth <= el.clientWidth + 1")

    def submit(**values):
        for name, text in values.items():
            modal.locator(f'[name="{name}"]').fill(text)
        fits()
        modal.locator(".actions .primary").click()
        expect(modal).not_to_be_visible()

    def capture():
        act("baseline")
        modal.locator("[name=project]").select_option("0")
        submit(title="本期交付")
        fits()

    # Two identically named snapshots, plus a scope adjustment that needs a reason.
    capture()
    nav("scope")
    find("[data-plan-filter=pid]").select_option("0")
    act("scope:1010")
    modal.locator(".actions .primary").click()
    expect(modal).to_be_visible()
    submit(reason="等业务提供新排班")
    expect(find("#pl-results")).to_contain_text("等业务提供新排班")
    find("[data-plan=bases]").click()
    capture()
    expect(find(".pl-version")).to_have_count(2)
    act("snapshot:1")
    modal.locator("[name=compare]").select_option("2")
    expect(modal.locator(".pl-overview")).to_contain_text("移出 1")
    expect(modal).to_contain_text("林知夏")
    fits()
    modal.locator('[data-do="open:1010"]').click()
    expect(find("h1")).to_contain_text("抽检计划")
    nav("scope")
    act("scope:1010")
    submit(reason="排班已确认")
    nav("base")
    act("snapshot:0")
    expect(modal.locator(".pl-overview")).to_contain_text("新增 1")
    act("close")

    # A project transfer changes access, not the saved signature.
    change_user("yang@lead")
    nav("base")
    expect(find("main")).to_contain_text("暂无负责项目")
    expect(find('[data-do="baseline"]')).to_have_count(0)
    expect(find(".pl-version")).to_have_count(0)
    change_user("admin")
    nav("projects")
    act("rename:0")
    modal.locator("[name=manager]").select_option("yang")
    submit()
    change_user("lead")
    nav("base")
    expect(find(".pl-version")).to_have_count(0)
    act("baseline")
    expect(modal.locator("[name=project] option[value='0']")).to_have_count(0)
    act("close")
    change_user("yang@lead")
    nav("base")
    expect(find(".pl-version")).to_have_count(2)
    expect(find(".pl-version").first).to_contain_text("林知夏")

    # Use one request for several successive decisions. The pending acceptance must
    # survive unchanged terms, date-only changes and next-period proposals.
    change_user("biz")
    nav("mine")
    act("open:1008")

    def propose(new_standard=None, due=None):
        if not find('[data-do="change"]:visible').count():
            act("tab:changes")
        act("change")
        if new_standard:
            modal.locator("[name=text]").fill(new_standard)
        submit(proposal="报表导出调整", reason="业务复核")
        act("role:dev")
        act("impact")
        if due:
            modal.locator("[name=due]").fill(due)
        submit(text="开发可兼容")
        act("role:yang@lead")
        act("decide")
        modal.locator("[name=decision]").select_option(label="本期增加")

    def still_waiting():
        act("role:biz")
        expect(find('[data-do="accept"]')).to_be_visible()

    propose()
    expect(modal.locator(".pl-impact")).to_contain_text("维持原约定")
    submit(text="无需重新开发")
    still_waiting()
    propose(due="2020-01-01")
    modal.locator("[name=text]").fill("补录交期调整")
    modal.locator(".actions .primary").click()
    expect(modal.locator(".date-warning")).to_be_visible()
    submit(pastReason="历史补录核验")
    still_waiting()
    propose(new_standard="下期增加导出列")
    modal.locator("[name=decision]").select_option(label="放到下期")
    submit(text="下期由项目负责人跟进")
    still_waiting()
    nav("changes")
    find("[data-plan-filter=q]").fill("1008")
    expect(find(".pl-change")).to_have_count(3)
    find("[data-plan=next]").click()
    expect(find(".pl-change")).to_have_count(1)
    expect(find('[data-plan^="convert:"]')).to_have_count(0)
    change_user("yang@lead")
    nav("changes")
    find("[data-plan=next]").click()
    find('[data-plan^="convert:"]').click()
    submit(title="下期导出字段")
    expect(find("h1")).to_contain_text("下期导出字段")
    expect(find(".facts .pair").filter(has_text="代建人")).to_contain_text("杨帆")
    expect(find(".facts .pair").filter(has_text="业务经办")).to_contain_text("张三")
    act("tab:log")
    expect(find(".log article")).to_have_count(1)
    for text in ("杨帆", "代建下期需求", "REQ-1008", "变更 3"):
        expect(find(".log article")).to_contain_text(text)
    nav("changes")
    find("[data-plan-filter=status]").select_option(label="下期已转单")
    expect(find('[data-plan^="request:"]')).to_have_count(1)
    expect(find('[data-plan^="convert:"]')).to_have_count(0)
    fits()
    act("open:1008")
    expect(find(".pl-history article")).to_have_count(3)
    expect(find(".pl-history")).to_contain_text("历史补录核验")
    act("role:biz")
    propose()
    modal.locator("[name=rework]").check()
    expect(modal.locator(".pl-impact")).to_contain_text("重新交付")
    submit(text="交付包需重做")
    act("role:dev")
    expect(find('[data-do="deliver"]')).to_be_visible()
    expect(find(".decision")).to_contain_text("交付包需重做")
    forecast = find(".facts .pair").filter(has_text="开发预计")
    expect(forecast).to_contain_text("未填写")
    act("progress")
    submit(text="本轮已完成重做", due="2032-03-22")
    expect(forecast).to_contain_text("2032-03-22")
    act("deliver")
    submit(text="重做了报表交付包")
    still_waiting()
    propose(new_standard="必须保留每个已选批次", due="2032-03-23")
    expect(modal.locator(".pl-impact")).to_contain_text("重新交付")
    expect(modal.locator("[name=rework]")).not_to_be_visible()
    submit(text="本期同步支持多批次")
    act("role:dev")
    expect(find(".terms")).to_contain_text("必须保留每个已选批次")
    expect(forecast).to_contain_text("已清除")
    act("deliver")
    submit(text="已按新条件交付")
    still_waiting()
    act("accept")
    submit(text="逐项通过")
    expect(find(".verdict")).to_contain_text("逐项通过")
    fits()
    assert not errors, errors
    page.close()
    print(f"PASS {width}px: project boundaries, baseline diffs, pending acceptance, dates and next-period tracking")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            for viewport in (1360, 320):
                verify(browser, viewport)
        finally:
            browser.close()
