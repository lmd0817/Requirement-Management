"""Run the standalone prototype in Chromium without a server or business data."""
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

START = (Path(__file__).resolve().parents[1] / "prototype" / "index.html").as_uri()


def verify(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 820})
    errors, remote = [], []
    page.set_default_timeout(3000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda r: remote.append(r.url) if r.url.startswith(("https:", "http:")) else None)
    page.goto(START)

    def click(action):
        page.locator(f'[data-do="{action}"]:visible').first.click()

    def nav(key):
        if not page.locator("aside").is_visible():
            click("menu")
        click("page:" + key)

    def submit(**values):
        for name, val in values.items():
            page.locator(f'dialog [name="{name}"]').fill(val)
        page.locator("dialog .actions button:last-child").click()
        expect(page.locator("dialog")).not_to_be_visible()

    def fits():
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (page.url, width)

    expect(page.locator(".hand")).to_contain_text("库帕思")
    expect(page.locator(".decision")).to_contain_text("张三")
    expect(page.locator(".verdict")).to_contain_text("验收通过")
    fits()
    click("round:0")
    expect(page.locator(".verdict")).to_contain_text("验收未通过")
    expect(page.locator(".verdict")).to_contain_text("筛选状态会丢失")
    click("round:1")
    click("file")
    expect(page.locator("dialog")).to_contain_text("重置")
    click("close")
    nav("todo")
    fits()
    click("open:1008")
    click("return")
    page.locator("dialog .actions button:last-child").click()
    expect(page.locator("dialog")).to_be_visible()
    submit(text="文件名未带批次号")
    click("role:dev")
    expect(page.locator(".handoff")).to_contain_text("文件名未带批次号")
    click("deliver")
    submit(text="已调整文件名")
    click("role:biz")
    click("accept")
    submit(text="已核对批次号")
    expect(page.locator(".hand")).to_contain_text("已调整文件名")
    expect(page.locator(".decision")).to_contain_text("已核对批次号")
    click("round:0")
    expect(page.locator(".decision")).to_contain_text("文件名未带批次号")
    fits()
    click("tab:comments")
    page.locator("main textarea").fill("<b>已确认</b>")
    page.locator("main form button").click()
    expect(page.locator(".log")).to_contain_text("<b>已确认</b>")
    click("tab:log")
    expect(page.locator(".log")).to_contain_text("已核对批次号")
    nav("mine")
    page.locator("#query").fill("1008")
    expect(page.locator(".item")).to_have_count(1)
    nav("board")
    fits()
    nav("mine")
    click("new")
    submit(title="扫码入库复核", desc="拦截重复扫码", goal="提示上次时间", wanted="2027-01-20")
    click("role:dev")
    click("claim")
    submit()
    click("assess")
    submit(note="预计 2 个工作日")
    click("role:lead")
    click("plan")
    submit()
    nav("base")
    click("baseline")
    submit(title="一月范围")
    click("snapshot:0")
    expect(page.locator("dialog")).to_contain_text("扫码入库复核")
    click("close")
    for key in ("scope", "trends", "changes"):
        nav(key)
        fits()
    click("open:1005")
    click("role:dev")
    click("impact")
    submit(text="新增半天")
    click("role:lead")
    click("decide")
    page.locator('dialog select[name="decision"]').select_option(label="本期增加")
    submit(text="可同步交付")
    expect(page.locator(".terms")).to_contain_text("简称模糊查询")
    click("roles")
    click("role:admin")
    page.locator('[data-user-action="create"]').click()
    modal = page.locator("dialog")
    for name, val in {"name": "体验成员", "username": "test_member", "team": "质检"}.items():
        modal.locator(f'[name="{name}"]').fill(val)
    modal.locator('[data-user-action=generate]').click()
    generated = modal.locator('[name=password]').input_value()
    assert 10 <= len(generated) <= 128 and generated.strip()
    modal.locator('button[type=submit]').click()
    assert modal.locator('#ud-issued-password').input_value() == generated
    page.keyboard.press("Escape")
    expect(modal).not_to_be_visible()
    expect(modal.locator('#ud-issued-password')).to_have_count(0)
    expect(page.locator("main")).to_contain_text("体验成员")
    for key in ("users", "projects", "settings"):
        nav(key)
        fits()
    click("notify")
    if not page.locator("aside").is_visible():
        click("menu")
    click("reset")
    submit()
    expect(page.locator("h1")).to_have_text("质检工具优化")
    assert not errors and not remote, (errors, remote)
    print(f"PASS {width}px: handoff, history, workflow, baseline, changes, admin, reset and offline isolation")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch()
        try:
            for size in (1360, 1004, 390, 320):
                verify(chromium, size)
        finally:
            chromium.close()
