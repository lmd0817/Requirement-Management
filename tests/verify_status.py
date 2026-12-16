"""Offline delivery-board checks for lifecycle phases, action states and independent flags."""
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

INDEX = (Path(__file__).resolve().parents[1] / "prototype" / "index.html").as_uri()


def verify(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 820})
    page.set_default_timeout(4500)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))

    def deny_network(route):
        errors.append(route.request.url)
        route.abort()

    page.route(re.compile(r"^https?://"), deny_network)
    find = page.locator
    modal = find("dialog")
    rows = find("#bd-results .bd-ticket")
    count = find('[data-board="group:all"] b')
    stage = find('[data-pick="stage"]')
    detail = find('[data-pick="detail"]')

    def control(cmd):
        return find(f'[data-board="{cmd}"]:visible').first

    def row(rid):
        return find(f'#bd-results .bd-ticket[data-board="preview:{rid}"]')

    def fits():
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, page.url)
        if modal.is_visible():
            assert modal.evaluate("el => el.scrollWidth <= el.clientWidth"), (width, "preview")

    def state(rid, phase, action):
        cell = row(rid).locator(".bd-state")
        expect(cell.locator(".ws-phase")).to_contain_text(phase)
        expect(cell.locator(".ws-detail")).to_contain_text(action)
        expect(cell.locator(".ws-detail")).to_be_visible()
        assert cell.evaluate("el => el.scrollWidth <= el.clientWidth"), (width, rid)

    def choose(field, label):
        if not field.is_visible():
            control("more").click()
        expect(field).to_be_visible()
        field.select_option(label=label)
        fits()

    def switch(uid):
        find('[data-do="roles"]:visible').first.click()
        modal.locator(f'[data-do="role:{uid}"]').click()

    page.goto(INDEX + "?modes=1#board")
    expect(rows).to_have_count(9)
    expect(count).to_have_text("9")
    expect(find(".bd-progress")).to_have_count(0)
    pending = {2001: "待接单", 2004: "待认领", 2007: "待派单"}
    for rid, action in pending.items():
        state(rid, "待接收", action)
        row(rid).click()
        expect(modal.locator("[data-preview]")).to_have_attribute("data-preview", str(rid))
        expect(modal).to_contain_text(action)
        fits()
        page.keyboard.press("Escape")
        expect(modal).not_to_be_visible()
    state(2003, "业务验收", "待验收")
    expect(row(2002).locator(".ws-phase")).to_contain_text("开发中")

    # Filters must intersect and reset without leaking the previously selected row.
    choose(stage, "待接收")
    expect(stage).to_have_value("0")
    expect(rows).to_have_count(3)
    expect(count).to_have_text("3")
    for rid, action in pending.items():
        choose(detail, action)
        expect(rows).to_have_count(1)
        expect(count).to_have_text("1")
        state(rid, "待接收", action)
    control("clear").click()
    expect(stage).to_have_value("")
    expect(detail).to_have_value("")
    expect(rows).to_have_count(9)
    expect(count).to_have_text("9")

    # All three modes share one intake lane, with no extra lane per action or duplicate requests.
    control("layout:lanes").click()
    expect(find(".bd-lane")).to_have_count(3)
    for index, title in [(0, "待接收"), (3, "开发中"), (4, "业务验收")]:
        heading = control(f"focus:{index}")
        expect(heading).to_contain_text(title)
        expect(heading.locator("b")).to_have_text("3")
    if control("toggle:0").is_visible():
        control("toggle:0").click()
    for rid, action in pending.items():
        expect(row(rid).locator(".ws-detail")).to_be_visible()
        expect(row(rid).locator(".ws-detail")).to_contain_text(action)
    fits()
    control("focus:0").click()
    expect(stage).to_have_value("0")
    expect(rows).to_have_count(3)
    for rid, action in pending.items():
        state(rid, "待接收", action)
    control("backlanes").click()
    expect(count).to_have_text("9")
    control("layout:list").click()
    switch("yue@dev")
    expect(count).to_have_text("6")
    choose(stage, "待接收")
    expect(rows).to_have_count(2)
    expect(row(2007)).to_have_count(0)
    find("#bd-search").fill("REQ-2007")
    expect(rows).to_have_count(0)
    expect(count).to_have_text("0")
    fits()

    # Handing off a returned request takes precedence over the next development action.
    switch("biz")
    page.goto(INDEX + "?modes=1#2003")
    for cmd in ("return", "handover"):
        find(f'[data-do="{cmd}"]:visible').first.click()
        if cmd == "handover":
            modal.locator('[name="owner"]').select_option("dev")
        modal.locator('[name="text"]').fill("需要接手处理并修正")
        modal.locator("form .actions button:not([data-do])").last.click()
        expect(modal).not_to_be_visible()
    page.goto(INDEX + "?modes=1#board")
    control("clear").click()
    expect(row(2003).locator(".bd-flags")).to_contain_text("验收退回")
    expect(row(2003).locator(".bd-flags")).to_contain_text("交接中")
    row(2003).click()
    control("become:dev").click()
    expect(control("do:receive")).to_have_text("确认接手")
    control("do:receive").click()
    expect(modal).to_contain_text("确认接手")
    page.keyboard.press("Escape")

    # Unmodified volume fixtures include a late, returned request. Its stage remains development.
    page.goto(INDEX + "?volume=200#board")
    expect(count).to_have_text("200")
    choose(detail, "待补充")
    expect(rows.first).to_be_visible()
    for phase in rows.locator(".ws-phase").all():
        expect(phase).to_contain_text("需求评估")
    expect(rows.locator(".ws-phase")).to_have_count(rows.count())
    control("clear").click()
    choose(stage, "开发中")
    choose(detail, "已退回")
    find("#bd-search").fill("REQ-1113")
    expect(rows).to_have_count(1)
    expect(row(1113).locator(".ws-phase")).to_contain_text("开发中")
    flags = row(1113).locator(".bd-flags")
    expect(flags).to_contain_text("逾期")
    expect(flags).to_contain_text("验收退回")
    expect(find(".bd-progress")).to_have_count(0)
    fits()
    assert not errors, errors
    page.close()
    print(f"PASS {width}px: three intake actions, preview, filters, lane counts, roles and overlapping risks")


if __name__ == "__main__":
    with sync_playwright() as pw:
        chromium = pw.chromium.launch()
        try:
            for width in (1360, 375, 320):
                verify(chromium, width)
        finally:
            chromium.close()
