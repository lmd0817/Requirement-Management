"""Offline acceptance for the directory, project roles, delivery filters and handoff."""
from pathlib import Path
from secrets import token_hex

from playwright.sync_api import expect, sync_playwright

INDEX = (Path(__file__).resolve().parents[1] / 'prototype' / 'index.html').as_uri()


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 815})
    # Stable simulated date for the dated prototype records, independent of the actual test day.
    page.add_init_script("""{
      const RealDate = Date;
      window.Date = class extends RealDate {
        constructor(...args) {
          if (!args.length) super(2026, 11, 15, 16, 0);
          else super(...args);
        }
      }
    }""")
    page.set_default_timeout(3000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("request", lambda r: errors.append(r.url) if r.url.startswith(("http:", "https:")) else None)
    page.goto(INDEX + "#users")
    find = page.locator
    modal = find("dialog")
    password = modal.locator('[name=password]')
    issued = modal.locator('#ud-issued-password')
    tickets = find("#bd-results .bd-ticket")

    def act(command):
        find(f'[data-do="{command}"]:visible').first.click()

    def board(command):
        find(f'[data-board="{command}"]:visible').first.click()

    def user(uid, command):
        find(f'[data-user-id="{uid}"] [data-user-action="{command}"]').click()

    def confirm():
        modal.locator('button[type=submit]').click()

    def finish_password(value):
        expect(issued).to_be_visible()
        assert issued.evaluate("el => el.readOnly && el.type === 'password'")
        assert issued.input_value() == value
        expect(modal.locator('[data-user-action=copy]')).to_be_visible()
        reveal = modal.locator('[data-user-action=reveal]')
        reveal.click()
        assert issued.get_attribute('type') == 'text' and issued.input_value() == value
        reveal.click()
        assert issued.get_attribute('type') == 'password'
        fits()
        modal.locator('[data-user-action=done]').click()
        expect(modal).not_to_be_visible()
        expect(issued).to_have_count(0)
        assert page.evaluate("""value => ![sessionStorage, localStorage].some(
            store => JSON.stringify(store).includes(value)
        ) && !document.body.textContent.includes(value)
          && !Array.from(document.querySelectorAll('input')).some(el => el.value === value)""", value)

    def fits():
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (width, page.url)

    def nav(target):
        if not find('aside').is_visible():
            act("menu")
        act("page:" + target)

    fits()
    find('[data-user-action="create"]').click()
    for key, val in {"name": "王小雨", "username": "wang.test", "team": "质检"}.items():
        modal.locator(f'[name="{key}"]').fill(val)
    modal.locator('[name=roles][value=dev]').check()
    expect(modal.locator('[name=mustChange]')).to_be_checked()
    assert password.evaluate("el => el.required && el.type === 'password' && !el.value")
    for invalid in ('', token_hex(5)[:9], ' ' * 10):
        password.fill(invalid)
        if modal.locator('button[type=submit]').is_enabled():
            confirm()
        expect(password).to_be_visible()
        expect(issued).to_have_count(0)
    initial = token_hex(5)
    password.fill(initial)
    modal.locator('[name=username]').fill("KUPASI")
    confirm()
    expect(modal).to_contain_text("登录账号已存在")
    modal.locator('[name=username]').fill("wang.test")
    password.fill(initial)
    confirm()
    finish_password(initial)
    find('[data-user-filter=query]').fill("wang.test")
    expect(find("tbody tr")).to_have_count(1)
    expect(find("tbody")).to_contain_text("业务提交人")
    expect(find("tbody")).to_contain_text("交付负责人")
    expect(find("tbody")).to_contain_text("待改密")
    find('tbody [data-user-action=detail]').click()
    assert initial not in modal.text_content()
    expect(issued).to_have_count(0)
    page.keyboard.press('Escape')
    find('[data-user-action=clear]').click()
    find('[data-user-action="create"]').click()
    for key, val in {"name": "顾言", "username": "team.admin", "team": "管理部"}.items():
        modal.locator(f'[name="{key}"]').fill(val)
    modal.locator('[name=roles][value=biz]').uncheck()
    modal.locator('[name=roles][value=admin]').check()
    assert not password.input_value()
    admin_initial = token_hex(64)
    password.fill(admin_initial)
    confirm()
    finish_password(admin_initial)
    act('roles')
    modal.locator('.choice').filter(has_text='顾言').click()
    mine = find('tr').filter(has_text='顾言')
    expect(mine.locator('.ud-self')).to_have_text('我')
    expect(mine.locator('[data-user-action=disable], [data-user-action=password]')).to_have_count(0)
    mine.locator('[data-user-action=edit]').click()
    modal.locator('[name=roles][value=dev]').check()
    modal.locator('[name=roles][value=admin]').uncheck()
    confirm()
    expect(modal).to_contain_text('不能停用本人')
    page.keyboard.press('Escape')
    page.reload()
    expect(mine.locator('.ud-self')).to_have_text('我')
    user('lead', 'disable')
    expect(modal).to_contain_text('更换负责人')
    page.keyboard.press('Escape')
    user('dev', 'password')
    assert password.evaluate("el => el.required && !el.value")
    modal.locator('[data-user-action=generate]').click()
    generated = password.input_value()
    assert 10 <= len(generated) <= 128 and generated.strip()
    confirm()
    finish_password(generated)
    expect(find('[data-user-id=dev]')).to_contain_text('待改密')
    user('dev', 'detail')
    assert generated not in modal.text_content()
    expect(issued).to_have_count(0)
    page.keyboard.press('Escape')
    user('yue', 'disable')
    expect(modal).to_contain_text('2 条')
    expect(modal.locator('option[value=yue], option[value=chen], option[value=biz]')).to_have_count(0)
    modal.locator('[name=target]').select_option('dev')
    page.keyboard.press('Escape')
    expect(find('[data-user-id=yue]')).to_contain_text('2 条')
    user('yue', 'disable')
    modal.locator('[name=target]').select_option('dev')
    confirm()
    expect(find('[data-user-id=yue]')).to_contain_text('已停用')
    user('yue', 'detail')
    expect(modal).to_contain_text('已转交 2 条需求给库帕思')
    page.keyboard.press('Escape')
    page.reload()
    act('roles')
    expect(modal).not_to_contain_text('程悦')
    act('role:dev')
    nav('board')
    fits()
    board('group:risk')
    expect(tickets).to_have_count(2)
    expect(find('#bd-results')).to_contain_text('逾期 2 天')
    expect(find('#bd-results')).to_contain_text('预计延期')
    board('layout:list')
    if not find('[data-pick=owner]').is_visible():
        board('more')
    find('[data-pick=owner]').select_option('dev')
    expect(tickets).to_have_count(1)
    expect(tickets).to_contain_text('库帕思')
    board('preview:1013')
    expect(modal).to_contain_text('程悦 → 库帕思')
    act('open:1013')
    act('tab:log')
    expect(find('.log article').filter(has_text='开始开发')).to_contain_text('程悦')
    expect(find('.log article').filter(has_text='工作交接')).to_contain_text('顾言')
    act('page:board')
    expect(tickets).to_have_count(1)
    expect(find('.bd-list')).to_be_visible()
    board('clear')
    find('#bd-search').fill('不存在的标题')
    expect(tickets).to_have_count(0)
    board('clear')
    board('preview:1013')
    board('do:deliver')
    modal.locator('textarea').fill('已支持扫码追溯，等待核验')
    modal.locator('button.primary').click()
    expect(page).to_have_url(INDEX + '#board')
    board('preview:1013')
    expect(modal).to_contain_text('业务验收')
    expect(modal).to_contain_text('库帕思')
    board('become:biz')
    board('do:accept')
    modal.locator('button.primary').click()
    expect(find('[data-board="preview:1013"]')).to_contain_text('验收通过')
    board('group:risk')
    expect(tickets).to_have_count(1)
    fits()
    assert not errors, errors
    print(f'PASS {width}px: directory, protected account, handoff history, risk, list and direct acceptance')
    page.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        chrome = pw.chromium.launch()
        try:
            for width in [1440, 1004, 390, 320]:
                check(chrome, width)
        finally:
            chrome.close()
