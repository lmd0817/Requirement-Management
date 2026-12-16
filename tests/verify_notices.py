"""Offline checks for board handoffs and simulated notification outcomes."""
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

INDEX = (Path(__file__).resolve().parents[1] / "prototype" / "index.html").as_uri()


def verify(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 830})
    page.set_default_timeout(3500)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("request", lambda req: errors.append(req.url) if req.url.startswith(("http:", "https:")) else None)
    page.add_init_script("""{
        const Clock = Date;
        window.Date = class extends Clock {
            constructor(...args) {
                if (!args.length) super(2026, 11, 15, 16, 0);
                else super(...args);
            }
        };
        // The prototype must never invoke the real browser notification API.
        window.Notification = class {
            constructor() { throw new Error('native notification'); }
            static requestPermission() { throw new Error('permission prompt'); }
        };
    }""")
    find = page.locator
    modal = find("dialog")
    cards = find("#bd-results .bd-ticket")

    def act(cmd):
        find(f'[data-do="{cmd}"]:visible').first.click()

    def board(cmd):
        find(f'[data-board="{cmd}"]:visible').first.click()

    def notice(cmd):
        find(f'[data-notice="{cmd}"]').click()

    def pick(key, value):
        find(f'[data-notice-pick="{key}"]').select_option(value)

    def switch(uid):
        act("roles")
        modal.locator(f'[data-do="role:{uid}"]').click()

    def nav(key):
        if not find("aside").is_visible():
            act("menu")
        act("page:" + key)

    def fits():
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), page.url
        if modal.is_visible():
            assert modal.evaluate("el => el.scrollWidth <= el.clientWidth"), page.url

    def submit(**values):
        for name, value in values.items():
            modal.locator(f'[name="{name}"]').fill(value)
        modal.locator("form .actions button:last-child").click()
        expect(modal).not_to_be_visible()

    page.goto(INDEX + "#settings")
    fits()
    for key, status in (("timeout", "连接超时"), ("denied", "群机器人拒收")):
        pick("scenario", key)
        notice("test")
        expect(find(".nt-result")).to_contain_text(status)
        expect(find(".nt-result")).to_contain_text("未送达")
    pick("scenario", "ok")
    notice("retry")
    expect(find(".nt-result")).to_contain_text("模拟已送达")
    act("notify")
    page.reload()
    expect(find('[data-do="notify"]')).to_have_text("关闭通知")
    fits()

    switch("biz")
    nav("board")
    expect(cards).to_have_count(13)
    find("#bd-search").fill("张三")
    expect(cards).to_have_count(13)
    expect(find('[data-board="group:all"] b')).to_have_text("13")
    find('[data-pick="stage"]').select_option(label="已完成")
    board("layout:list")
    expect(cards).to_have_count(2)
    board("preview:1004")
    expect(modal).to_contain_text("张三")
    fits()
    modal.get_by_title("下一条").click()
    expect(modal).to_contain_text("REQ-1009")
    act("close")
    board("clear")
    expect(find('[data-board="preview:1012"]')).to_contain_text("晚 3 天")

    notice("inbox")
    pick("permission", "denied")
    expect(modal).to_contain_text("权限已拒绝")
    expect(find('[data-notice="toggle"]')).to_be_disabled()
    pick("permission", "granted")
    notice("toggle")
    expect(find(".nt-preference")).to_contain_text("已开启")
    pick("permission", "unavailable")
    expect(find(".nt-preference")).to_contain_text("已关闭")
    expect(find('[data-notice="toggle"]')).to_be_disabled()
    pick("permission", "granted")
    notice("toggle")
    notice("read")
    expect(find(".nt-item")).to_have_count(2)
    fits()
    act("close")

    # One acceptance goes on hold for a change. A different one comes in while
    # viewing another role. The total stays at two, yet there is a new item.
    switch("dev")
    board("preview:1008")
    act("open:1008")
    act("tab:changes")
    act("change")
    submit(reason="补充试用要求")
    nav("board")
    board("preview:1008")
    expect(modal.locator(".bd-step").first).to_contain_text("张三")
    expect(modal.locator(".bd-step").last).to_contain_text("库帕思")
    expect(modal.locator('[data-board="do:impact"]')).to_be_visible()
    act("close")
    switch("yue@dev")
    board("preview:1013")
    board("do:deliver")
    submit(text="已完成扫码追溯")
    switch("biz")
    expect(find("#message")).to_contain_text("新增待办 REQ-1013")
    notice("inbox")
    expect(find(".nt-item")).to_have_count(2)
    expect(find(".nt-item .tag")).to_have_count(1)
    expect(find('[data-notice="open:1013"]')).to_contain_text("新增")
    act("close")
    board("preview:1008")
    expect(modal.locator('[data-board="do:return"]')).to_be_visible()
    expect(modal.locator('[data-board="do:accept"]')).to_have_count(0)
    board("do:return")
    submit(text="批次未按编号排序")
    board("preview:1008")
    board("become:dev")
    expect(modal.locator('[data-board="do:progress"]')).to_be_visible()
    expect(modal.locator('[data-board="do:deliver"]')).to_have_count(0)
    act("close")

    switch("lead")
    board("preview:1002")
    act("open:1002")
    act("reject")
    submit(text="同类功能已上线")
    nav("board")
    find('[data-pick="stage"]').select_option(label="未采纳")
    expect(cards).to_have_count(1)
    expect(cards).not_to_contain_text("已验收")
    board("preview:1002")
    expect(modal).to_contain_text("同类功能已上线")
    expect(modal).not_to_contain_text("业务验收通过")
    fits()
    act("close")
    switch("admin")
    nav("settings")
    expect(find(".nt-result")).to_contain_text("退回修改")
    expect(find(".nt-result")).to_contain_text("模拟已送达")
    expect(find(".nt-settings")).not_to_contain_text("已完成扫码追溯")
    fits()

    # A developer can have an internal task in parallel with someone else's change.
    switch("dev")
    nav("board")
    board("preview:1005")
    expect(modal.locator(".pair").filter(has_text="开发预计")).to_contain_text("未填写")
    act("open:1005")
    act("tab:tasks")
    for owner in ("yue", "lead", "dev"):
        act("addTask")
        modal.locator('[name="owner"]').select_option(owner)
        submit(title="检查明细 " + owner)
    nav("board")
    notice("inbox")
    expect(find('[data-notice="open:1005"]')).to_contain_text("我的内部任务 · 评估变更")
    act("close")
    for uid, label in (("yue@dev", "评估变更"), ("lead@dev", "决定变更")):
        switch(uid)
        board("group:todo")
        card = find('[data-board="preview:1005"]')
        expect(card).to_contain_text(label)
        expect(card.locator(".bd-mine")).to_have_text("我的内部任务")
        notice("inbox")
        item = find('[data-notice="open:1005"]')
        expect(item).to_contain_text("我的内部任务")
        expect(item).not_to_contain_text(label)
        notice("read")
        expect(item.locator(".tag")).to_have_count(0)
        act("close")
        board("preview:1005")
        expect(modal).to_contain_text("1 项待我处理")
        expect(modal.locator('[data-board="do:decide"]')).to_have_count(0)
        if uid == "lead@dev":
            expect(modal.locator('[data-board="become:lead"]')).to_contain_text("切换到项目负责人")
        fits()
        board("tasks")
        expect(page).to_have_url(INDEX + "#1005/tasks")
        expect(find(".task-list")).to_contain_text("检查明细")
        if uid == "yue@dev":
            act("task:1")
            submit()
            notice("inbox")
            expect(item).to_have_count(0)
            act("close")
            act("task:1")
            submit()
            notice("inbox")
            expect(item).to_contain_text("新增")
            act("close")
        nav("board")
        if uid == "yue@dev":
            switch("dev")
            board("preview:1005")
            board("do:impact")
            submit(text="预计再验一次")

    switch("yang@dev")
    board("preview:1012")
    board("do:progress")
    submit(text="暂时撤回预计日", due="")
    board("preview:1012")
    expect(modal.locator(".pair").filter(has_text="开发预计")).to_contain_text("已清除")
    act("close")

    # The project can request redelivery without changing the contract.
    switch("dev")
    board("preview:1007")
    act("open:1007")
    act("tab:changes")
    act("change")
    submit(reason="补交测试材料")
    nav("board")
    board("preview:1007")
    board("do:impact")
    submit(text="约定不变")
    board("preview:1007")
    board("become:lead")
    board("do:decide")
    modal.locator('[name="decision"]').select_option(label="本期增加")
    modal.locator('[name="rework"]').check()
    submit(text="按原标准重交，补齐材料")
    board("preview:1007")
    expect(modal).to_contain_text("项目决定 · 重新交付")
    expect(modal).not_to_contain_text("调整范围")
    act("open:1007")
    switch("dev")
    notice("inbox")
    notice("read")
    current = find('[data-notice="open:1007"]')
    expect(current.locator(".tag")).to_have_count(0)
    act("close")
    switch("lead")
    for uid in ("yue", "dev"):
        act("assign")
        modal.locator('[name="owner"]').select_option(uid)
        submit(text="重新安排跟进人")
    switch("dev")
    notice("inbox")
    expect(current).to_contain_text("新增")
    notice("read")
    act("close")
    switch("admin")
    for source, target in (("dev", "yue"), ("yue", "dev")):
        find(f'[data-user-id="{source}"] [data-user-action="handover"]').click()
        modal.locator('[name="target"]').select_option(target)
        modal.locator('button[type="submit"]').click()
        expect(modal).not_to_be_visible()
    switch("dev")
    notice("inbox")
    expect(current).to_contain_text("新增")
    assert not errors, errors
    page.close()
    print(f"PASS {width}px: people search, changes, rejection, personal and group notifications")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            for width in (1440, 1004, 390, 320):
                verify(browser, width)
        finally:
            browser.close()
