"""Offline browser checks for display preferences and consistent labels across the prototype."""
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = (Path(__file__).resolve().parents[1] / "prototype" / "index.html").as_uri() + "?modes=1"
ALIAS = "待确认接单"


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
    alias = find('[data-pref-alias="待接单"]')
    tone = find('[data-pref-tone="0"]')
    glyph = find('[data-pref-icon="0"]')
    days = find('[name="nearDays"]')
    fields = [find(f'[name="{key}"]') for key in ("showDates", "showPriority", "showProject")]
    preview = find("[data-pref-preview]")
    error = find("[data-pref-error]")
    modal = find("dialog")
    intake = find('[data-board="preview:2001"]')
    developing = find('[data-board="preview:2002"]')

    def click(action):
        find(f'[data-pref="{action}"]').click()

    def fits():
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, page.url)
        if modal.is_visible():
            assert modal.evaluate("el => el.scrollWidth <= el.clientWidth"), (width, "dialog")

    def check_settings(custom):
        expect(alias).to_have_value(ALIAS if custom else "")
        expect(tone).to_have_value("blue" if custom else "slate")
        expect(glyph).to_have_value("doc" if custom else "inbox")
        expect(days).to_have_value("7" if custom else "0")
        for field in fields:
            expect(field).to_be_checked(checked=not custom)
        fits()

    def invalid(field, value):
        field.fill(value)
        click("save")
        expect(error).to_have_text(re.compile(r"\S"))
        expect(field).to_have_attribute("aria-invalid", "true")
        expect(field).to_be_focused()
        fits()

    page.goto(ROOT + "#display")
    check_settings(False)
    expect(find("[data-pref-tone]")).to_have_count(6)
    for fixed in ("已完成", "未采纳", "已撤销", "已取消"):
        expect(find(f'[data-pref-alias="{fixed}"]')).to_have_count(0)
    default_path = preview.locator(".ws-phase svg path").get_attribute("d")
    for value in ("待派单", "需求评估", "验收通过", "ABC", "超过六个字符限制",
                  "验收退回", "变更重交", "办理人已停用", "交接中", "已逾期", "今天到期", "已归档", "已过审"):
        invalid(alias, value)
    alias.fill(ALIAS)
    for value in ("-1", "31", "1.5"):
        invalid(days, value)
    # A failed save must not persist a valid field alongside the rejected one.
    page.reload()
    check_settings(False)

    tone.select_option("blue")
    glyph.select_option("doc")
    days.fill("7")
    for field in fields:
        field.uncheck()
    alias.fill(ALIAS)
    expect(error).to_be_empty()
    expect(preview).to_contain_text(ALIAS)
    expect(preview).to_contain_text("距到期")
    expect(preview).not_to_contain_text("质检工具")
    expect(preview.locator(".ws-phase.ws-blue")).to_be_visible()
    custom_path = preview.locator(".ws-phase svg path").get_attribute("d")
    assert custom_path and custom_path != default_path
    fits()
    click("save")
    expect(find("[data-pref-note]")).to_contain_text("已保存")
    page.reload()
    check_settings(True)

    # Use the same tab. The display page assumes admin, the board returns to business.
    page.goto(ROOT + "#board")
    expect(find(".bd-ticket")).to_have_count(9)
    expect(intake.locator(".bd-state.ws-blue")).to_contain_text(ALIAS)
    expect(intake.locator(".ws-phase svg path")).to_have_attribute("d", custom_path)
    expect(intake.locator(".bd-meta")).not_to_contain_text("质检工具")
    expect(find(".bd-ticket .bd-date")).to_have_count(0)
    expect(find(".bd-ticket .bd-prio")).to_have_count(0)
    expect(developing.locator(".bd-flags")).to_contain_text("距到期")
    fits()
    page.goto(ROOT + "#2001")
    expect(find(".titlebar .title")).to_contain_text(ALIAS)
    fits()
    page.goto(ROOT + "#mine")
    expect(find('main [data-do="open:2001"]')).to_contain_text(ALIAS)
    fits()

    page.goto(ROOT + "#display")
    click("reset")
    expect(modal).to_be_visible()
    fits()
    click("cancel")
    expect(modal).not_to_be_visible()
    page.reload()
    check_settings(True)
    click("reset")
    click("confirm")
    expect(modal).not_to_be_visible()
    page.reload()
    check_settings(False)
    page.goto(ROOT + "#board")
    expect(find(".bd-ticket")).to_have_count(9)
    expect(intake.locator(".bd-state.ws-slate")).to_contain_text("待接单")
    expect(intake.locator(".ws-phase svg path")).to_have_attribute("d", default_path)
    expect(intake.locator(".bd-meta")).to_contain_text("质检工具")
    expect(developing.locator(".bd-date")).to_be_visible()
    expect(developing.locator(".bd-prio")).to_be_visible()
    expect(developing.locator(".bd-flags")).not_to_contain_text("距到期")
    fits()
    # When phase and state coincide, keep the selected icon and colour on the single label.
    original = ROOT.split("?")[0]
    page.goto(original + "#display")
    for index in (3, 5):
        find(f'[data-pref-tone="{index}"]').select_option("blue")
        find(f'[data-pref-icon="{index}"]').select_option("calendar")
    click("save")
    expect(find("[data-pref-note]")).to_contain_text("已保存")
    for rid, name in [(1004, "已完成"), (1012, "开发中")]:
        page.goto(original + "#board")
        cell = find(f'[data-board="preview:{rid}"] .bd-state.ws-blue')
        expect(cell).to_contain_text(name)
        shape = cell.locator(".ws-phase svg path").get_attribute("d")
        page.goto(original + f"#{rid}")
        badge = find(".titlebar .title .ws-tag.ws-blue")
        expect(badge).to_have_text(name)
        expect(badge.locator("svg path")).to_have_attribute("d", shape)
        fits()
    assert not errors, errors
    page.close()
    print(f"PASS {width}px: validation, preview, persistence, board, details, list and confirmed reset")


if __name__ == "__main__":
    with sync_playwright() as pw:
        chromium = pw.chromium.launch()
        try:
            for width in (1360, 320):
                verify(chromium, width)
        finally:
            chromium.close()
