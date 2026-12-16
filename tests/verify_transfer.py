"""Offline project routing, business handoff and task reassignment in the prototype."""
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

INDEX = (Path(__file__).resolve().parents[1] / "prototype" / "index.html").as_uri()


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 820})
    page.set_default_timeout(3000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("request", lambda r: errors.append(r.url) if r.url.startswith(("http:", "https:")) else None)
    page.goto(INDEX + "#users")
    modal = page.locator("dialog")
    submit = modal.locator('[type="submit"]')

    def act(cmd):
        page.locator(f'[data-do="{cmd}"]:visible').first.click()

    def field(name):
        return modal.locator(f'[name="{name}"]')

    def nav(target):
        if not page.locator("aside").is_visible():
            act("menu")
        act("page:" + target)

    def user(uid, cmd):
        page.locator(f'[data-user-id="{uid}"] [data-user-action="{cmd}"]').click()

    def fits():
        assert page.evaluate("""document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll('dialog[open], .ud-list, .pj-list')].every(
                el => el.scrollWidth <= el.clientWidth + 1
            )"""), (width, page.url)

    fits()
    user("dev", "edit")
    field("team").fill("供应链组")
    submit.click()
    expect(modal).to_contain_text("更换负责人")
    page.keyboard.press("Escape")
    user("dev", "disable")
    expect(modal).to_contain_text("质检工具")
    modal.locator('[data-user-action="projects"]').click()
    act("projectNew")
    field("name").fill(" 质检工具 ")
    expect(modal).to_contain_text("同名项目")
    expect(submit).to_be_disabled()
    field("name").fill("华南分仓")
    field("team").fill("未配置团队")
    expect(modal).to_contain_text("暂无可接单")
    expect(submit).to_be_disabled()
    fits()
    field("team").fill("供应链组")
    expect(modal).to_contain_text("1 人可接单")
    expect(field("owner").locator("option")).to_have_count(1)
    expect(field("owner")).to_have_value("yang")
    field("manager").select_option("lead")
    submit.click()
    project = page.locator('[data-project-id="3"]')
    expect(project).to_contain_text("P-004")
    expect(project).to_contain_text("杨帆")
    fits()
    act("rename:3")
    field("name").fill("订单中心")
    expect(submit).to_be_disabled()
    field("name").fill("华南分仓二期")
    submit.click()
    page.reload()
    expect(project).to_contain_text("华南分仓二期")
    expect(project).to_contain_text("P-004")
    act("roles")
    act("role:biz")
    nav("mine")
    act("new")
    field("project").select_option("3")
    expect(modal.locator("[data-receivers]")).to_contain_text("默认跟进 杨帆")
    field("title").fill("分仓编号")
    field("desc").fill("按华南分仓查找单据")
    modal.locator(".actions button:last-child").click()
    act("role:yang@dev")
    act("claim")
    modal.locator(".actions button:last-child").click()
    expect(modal).not_to_be_visible()
    assert page.evaluate("db.list.find(d => d.project === 3).owner === 'yang'")
    act("roles")
    act("role:admin")
    user("yang", "disable")
    expect(modal).to_contain_text("华南分仓二期")
    page.keyboard.press("Escape")

    # Let one person handle business and delivery so both targets must be verified together.
    user("yue", "edit")
    modal.locator('[name="roles"][value="biz"]').check()
    submit.click()
    user("biz", "handover")
    field("bizTarget").select_option("yue")
    submit.click()
    user("yue", "edit")
    modal.locator('[name="roles"][value="biz"]').uncheck()
    submit.click()
    expect(modal).to_contain_text("交接业务工作")
    page.keyboard.press("Escape")
    # Isolated task fixture. The main ticket is assigned to a different developer.
    page.evaluate("""() => {
      const d = db.list.find(item => item.id === 1012);
      d.tasks = [
        {id: 1, title: '待处理', owner: 'yue', done: false},
        {id: 2, title: '已处理', owner: 'yue', done: true}
      ];
      render();
    }""")
    user("yue", "disable")
    expect(modal).to_contain_text("1 项未完成任务")
    field("bizTarget").select_option("xu")
    submit.click()
    expect(modal).to_be_visible()
    assert page.evaluate("""db.accounts.yue.active &&
        db.list.find(d => d.id === 1008).bizOwner === 'yue'""")
    field("target").select_option("dev")
    fits()
    submit.click()
    expect(modal).not_to_be_visible()
    page.reload()
    assert page.evaluate("""() => {
      const ticket = id => db.list.find(d => d.id === id);
      const other = ticket(1012);
      return !db.accounts.yue.active && !db.accounts.yue.sessions &&
        ticket(1008).author === 'biz' && ticket(1008).bizOwner === 'xu' &&
        ticket(1004).rounds[1].result.who === 'biz' && !ticket(1004).bizOwner &&
        ticket(1013).owner === 'dev' && other.owner === 'yang' &&
        other.tasks[0].owner === 'dev' && other.tasks[1].owner === 'yue';
    }""")
    user("biz", "disable")
    submit.click()
    user("xu", "disable")
    expect(modal).to_contain_text("没有其他已启用的业务提交人")
    expect(submit).to_be_disabled()
    page.keyboard.press("Escape")
    act("roles")
    act("role:xu@biz")
    nav("todo")
    act("open:1008")
    act("accept")
    modal.locator('[name="text"]').fill("业务交接后核对通过")
    modal.locator(".actions button:last-child").click()
    expect(page.locator(".decision")).to_contain_text("徐可")
    assert page.evaluate("db.list.find(d => d.id === 1008).author === 'biz'")
    assert not errors, errors
    print(f"PASS {width}px: eligible team, unique project, transfer, role and task history, new approver")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        chrome = pw.chromium.launch()
        try:
            for viewport in [1360, 1004, 320]:
                check(chrome, viewport)
        finally:
            chrome.close()
