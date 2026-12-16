"""Offline Playwright regression for the delivery board with 200 demo requests."""
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

INDEX = (Path(__file__).resolve().parents[1] / "prototype" / "index.html").as_uri()
VOLUME = INDEX + "?volume=200#board"
NORMAL = INDEX + "?review=5#board"


def verify(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 830})
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))

    def block_network(route):
        errors.append("unexpected external request")
        route.abort()

    page.route(re.compile(r"^https?://"), block_network)
    find = page.locator
    modal = find("dialog")
    tickets = find("#bd-results .bd-ticket")
    search = find("#bd-search")
    all_count = find('[data-board="group:all"] b')

    def control(cmd):
        return find(f'[data-board="{cmd}"]:visible').first

    def act(cmd):
        find(f'[data-do="{cmd}"]:visible').first.click()

    def switch(uid):
        act("roles")
        modal.locator(f'[data-do="role:{uid}"]').click()

    def fits():
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, page.url)
        if modal.is_visible():
            assert modal.evaluate("el => el.scrollWidth <= el.clientWidth"), (width, page.url)

    def ids(count):
        expect(tickets).to_have_count(count)
        fits()
        return tickets.evaluate_all("rows => rows.map(row => row.dataset.board.split(':')[1])")

    def page_range(first, last):
        expect(find(".bd-pager [aria-live]")).to_have_text(f"{first}–{last} / 200 条")

    def check_position():
        assert ids(15) == ordered[15:30]
        page_range(16, 30)
        selected = find("#bd-results .bd-selected")
        expect(selected).to_have_attribute("data-board", "preview:" + ordered[15])
        expect(selected).to_be_in_viewport()

    page.goto(VOLUME)
    expect(find('[data-do="roles"]')).to_contain_text("张三")
    expect(all_count).to_have_text("200")
    expect(find(".bd-list")).to_be_visible()
    expect(control("page:prev")).to_be_disabled()
    page_range(1, 15)
    ordered = ids(15)
    for offset in range(15, 200, 15):
        control("page:next").click()
        page_range(offset + 1, min(offset + 15, 200))
        ordered.extend(ids(min(15, 200 - offset)))
    assert len(set(ordered)) == 200, "missing or duplicate requests across pages"
    expect(control("page:next")).to_be_disabled()
    jump = find('[data-pick="page"]')
    jump.select_option("3")
    assert ids(15) == ordered[30:45]
    jump.select_option("14")
    assert ids(5) == ordered[195:]
    assert find(".bd-pager").evaluate("el => el.scrollWidth <= el.clientWidth")
    control("page:prev").click()
    assert ids(15) == ordered[180:195]

    # Search must cover the full result set, even when starting on page 13.
    search.fill("REQ-" + ordered[-1])
    assert ids(1) == ordered[-1:]
    search.fill("不存在的需求编号")
    expect(tickets).to_have_count(0)
    expect(all_count).to_have_text("0")
    expect(find("#bd-results")).to_contain_text("没有符合条件的需求")
    expect(find(".bd-pager")).to_have_count(0)
    fits()
    control("clear").click()
    expect(search).to_have_value("")
    assert ids(15) == ordered[:15]

    # Preview navigation crosses a page boundary and updates the return position.
    tickets.last.click()
    expect(modal.locator("[data-preview]")).to_have_attribute("data-preview", ordered[14])
    modal.get_by_title("下一条").click()
    expect(modal.locator("[data-preview]")).to_have_attribute("data-preview", ordered[15])
    fits()
    act("close")
    check_position()
    expect(tickets.first).to_be_focused()
    page.keyboard.press("Enter")
    expect(modal).to_be_visible()
    page.keyboard.press("Escape")
    expect(tickets.first).to_be_focused()
    page.keyboard.press("Enter")
    act("open:" + ordered[15])
    expect(page).to_have_url(VOLUME.replace("#board", "#" + ordered[15]))
    act("page:board")
    check_position()

    control("page:prev").click()
    size = find('[data-pick="size"]')
    for limit in (30, 50, 15):
        size.select_option(str(limit))
        assert ids(limit) == ordered[:limit]
    if width >= 1000:
        control("page:2").click()
        assert ids(15) == ordered[15:30]
        control("page:1").click()

    # Each lane is a capped preview. Its full list must still paginate.
    control("clear").click()  # Reset the expanded lane remembered from the last preview.
    control("layout:lanes").click()
    lanes = find("#bd-results .bd-lane")
    counts = lanes.evaluate_all("ls => ls.map(l => l.querySelectorAll('.bd-ticket').length)")
    assert counts and max(counts) == 3, counts
    development = find(".bd-lane.lane-3")
    expect(development.locator(".bd-heading")).to_contain_text("开发中")
    if width == 320:
        expect(development.locator(".bd-toggle")).to_have_attribute("aria-expanded", "false")
        expect(development.locator(".bd-stack")).not_to_be_visible()
        control("toggle:3").click()
        expect(development.locator(".bd-toggle")).to_have_attribute("aria-expanded", "true")
        expect(find(".bd-stack:visible")).to_have_count(1)
    expect(development.locator(".bd-stack")).to_be_visible()
    stage_count = int(control("focus:3").locator("b").inner_text())
    sample = development.locator(".bd-ticket").evaluate_all(
        "rows => rows.map(row => row.dataset.board.split(':')[1])"
    )
    fits()
    control("focus:3").click()
    expect(find(".bd-list")).to_be_visible()
    expect(find('[data-pick="stage"]')).to_have_value("3")
    total = int(all_count.inner_text())
    assert 15 < total == stage_count < 200, total
    stage_ids = ids(15)
    assert sample == stage_ids[:3]
    for offset in range(15, total, 15):
        control("page:next").click()
        stage_ids.extend(ids(min(15, total - offset)))
    assert len(set(stage_ids)) == total and set(stage_ids) <= set(ordered)
    control("backlanes").click()
    expect(lanes).to_have_count(len(counts))
    expect(development.locator(".bd-stack")).to_be_visible()
    expect(all_count).to_have_text("200")
    fits()

    # Same tab, different demo stores. The project lead without projects sees no requests.
    switch("yang@lead")
    expect(tickets).to_have_count(0)
    expect(all_count).to_have_text("0")
    page.goto(NORMAL)
    expect(find('[data-do="roles"]')).to_contain_text("张三")
    expect(all_count).to_have_text("13")
    assert set(ids(13)) == {str(i) for i in range(1001, 1014)}
    page.goto(VOLUME)
    expect(find('[data-do="roles"]')).to_contain_text("杨帆")
    expect(tickets).to_have_count(0)
    switch("biz")
    expect(all_count).to_have_text("200")
    assert ids(15) == ordered[:15]
    assert not errors, errors
    page.close()
    print(f"PASS {width}px: 200 requests, pagination, preview, search, lanes, roles and demo isolation")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            for width in (1440, 320):
                verify(browser, width)
        finally:
            browser.close()
