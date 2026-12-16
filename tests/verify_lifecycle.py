"""Cross-role acceptance of the self-contained prototype. No application or database server needed."""
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

START = (Path(__file__).resolve().parents[1] / 'prototype' / 'index.html').as_uri()


def exercise(browser, width):
    p = browser.new_page(viewport={'width': width, 'height': 850})
    p.set_default_timeout(3000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('request', lambda r: errors.append(r.url) if r.url.startswith(('http:', 'https:')) else None)
    p.goto(START + '#guide')
    find = p.locator
    modal = find('dialog')

    def click(action):
        find(f'[data-do="{action}"]:visible').first.click()

    def switch(uid):
        click('roles')
        modal.locator(f'[data-do="role:{uid}"]').click()

    def fits():
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"), (p.url, width)
        if modal.is_visible():
            assert modal.evaluate("el => el.scrollWidth<=el.clientWidth+1"), (p.url, width, modal.inner_text()[:60])

    def fill(**values):
        for name, value in values.items():
            el = modal.locator('[name=' + name + ']')
            if el.evaluate('el => el.tagName') == 'SELECT':
                el.select_option(value)
            else:
                el.fill(value)

    def attach(root, name, size=5):
        root.locator('[name=files]').set_input_files({
            'name': name, 'mimeType': 'text/plain', 'buffer': b'x' * size,
        })

    def submit(stay=False, **values):
        fill(**values)
        fits()
        modal.locator('form .actions button:last-child').click()
        if stay:
            expect(modal).to_be_visible()
        else:
            expect(modal).not_to_be_visible()
        fits()

    def act(action, **values):
        click(action)
        submit(**values)

    fits()
    click('try:new')
    attach(modal, 'data.txt')
    submit()
    expect(find('h1')).to_contain_text('异常记录')
    expect(find('.proofs')).to_contain_text('data.txt')
    click('role:dev')
    act('claim')
    act('ask', text='请补充异常分类')
    expect(find('.title .tag')).to_have_text('待补充')
    click('role:biz')
    click('supplement')
    attach(modal, 'categories.txt', 524289)
    submit(stay=True, text='补充计量偏差和重复检测')
    expect(modal.locator('.form-error')).to_contain_text('512 KB')
    attach(modal, 'categories.txt')
    submit()
    click('role:dev')
    expect(find('.terms')).to_contain_text('categories.txt')
    act('assess', note='已经明确分类')
    click('role:lead')
    act('defer', text='业务月底重新确认')
    expect(find('.title .tag')).to_have_text('暂缓')
    act('assign', owner='yue', text='程悦接手')
    click('plan')
    submit(stay=True, due='2020-01-01')
    expect(modal.locator('.date-warning')).to_contain_text('补录')
    submit(pastReason='补录往期需求')
    click('role:yue@dev')
    act('start', due='2027-04-09')
    act('progress', text='只记进展，不修改预计')
    expect(find('.facts')).to_contain_text('2027-04-09')
    click('tab:tasks')
    act('addTask', title='内部核对工作', owner='dev')
    expect(find('[data-do=deliver]')).to_have_count(0)
    switch('biz')
    expect(find('[data-do="tab:tasks"]')).to_have_count(0)
    click('tab:log')
    expect(find('.log')).not_to_contain_text('内部核对工作')
    expect(find('.log')).to_contain_text('补录往期需求')
    switch('dev')
    click('tab:tasks')
    act('task:1')
    act('task:1')
    expect(find('.task-item')).to_contain_text('待完成')
    act('task:1', text='本次已检查')
    click('role:yue@dev')
    click('deliver')
    attach(modal, 'first.txt')
    submit(text='请核对第一版')
    click('role:biz')
    expect(find('.hand')).to_contain_text('first.txt')
    act('return', text='缺少重复检测')
    click('role:yue@dev')
    click('deliver')
    attach(modal, 'second.txt')
    submit(text='已加入重复检测')
    click('role:biz')
    act('accept', text='本轮验收无误')
    p.reload()
    expect(find('.decision')).to_contain_text('本轮验收无误')
    expect(find('.hand')).to_contain_text('second.txt')
    expect(find('.hand')).not_to_contain_text('first.txt')
    click('round:0')
    expect(find('.decision')).to_contain_text('缺少重复检测')
    expect(find('.hand')).to_contain_text('first.txt')
    expect(find('.hand')).to_contain_text('程悦')
    click('tab:comments')
    attach(find('main'), 'comment.txt')
    find('main form button').click()
    expect(find('main .log')).to_contain_text('comment.txt')
    p.goto(START + '#guide')
    click('try:resume')
    expect(find('.title .tag')).to_contain_text('已完成')
    p.goto(START + '#guide')
    click('try:1002')
    act('reject', text='不属于本项目')
    expect(find('.stopped')).to_contain_text('不属于本项目')
    expect(find('.handoff')).to_have_count(0)
    p.goto(START + '#1006')
    switch('dev')
    click('progress')
    expect(modal.locator('[name=due]')).to_have_value('')
    submit(text='尚未有预计日期')
    expect(find('.facts')).to_contain_text('未填写')
    act('progress', due='2027-05-03', text='增加预测')
    act('progress', due='', text='清除预测')
    expect(find('.facts')).to_contain_text('已清除')
    p.goto(START + '#guide')
    click('try:1012')
    act('progress', text='按原有计划继续')
    expect(find('.facts')).to_contain_text('2026-12-20')
    assert not errors, errors
    p.close()
    print(f'PASS {width}px sample, supplement, defer, transfer, tasks, date handling, round evidence and rejection')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for width in [1360, 390, 320]:
            exercise(browser, width)
        browser.close()
