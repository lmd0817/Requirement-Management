"""Offline checks for the three collaboration policies in the interactive prototype."""
from datetime import date, timedelta
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = (Path(__file__).resolve().parents[1] / "prototype/index.html").as_uri()
GUIDE = ROOT + "?modes=1#guide"


def exercise(browser, width):
    errors = []

    def workspace():
        p = browser.new_page(viewport={"width": width, "height": 820})
        p.set_default_timeout(4500)
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("request", lambda r: errors.append(r.url) if r.url.startswith(("http:", "https:")) else None)
        return p, p.locator, p.locator("dialog")

    page, find, modal = workspace()

    def button(key):
        return find(f'[data-do="{key}"]:visible').first

    def click(key):
        button(key).click()

    def fits():
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, page.url)
        if modal.is_visible():
            assert modal.evaluate("el=>el.scrollWidth<=el.clientWidth"), (width, modal.inner_text()[:50])

    def run(key, **values):
        click(key)
        expect(modal).to_be_visible()
        for name, value in values.items():
            item = modal.locator(f'[name="{name}"]')
            if item.evaluate("el => el.tagName") == "SELECT":
                item.select_option(value)
            else:
                item.fill(value)
        fits()
        modal.locator("form .actions button:not([data-do])").last.click()
        expect(modal).not_to_be_visible()
        fits()

    def switch(uid):
        click("roles")
        modal.locator(f'[data-do="role:{uid}"]').click()

    def check_roles():
        if width < 1021:
            click("menu")
        click("guide")
        expect(find(".md-project")).to_have_count(3)

    for i, mode in enumerate(["业务直派", "团队认领", "负责人统筹"]):
        page.goto(GUIDE)
        expect(find(".md-project")).to_have_count(3)
        fits()
        worker = "yang@dev" if i == 2 else "yue@dev"
        run("demoNew:" + str(i), recipient=["yue", "dev", "chen"][i])
        expect(find(".facts")).to_contain_text(mode)
        if i == 2:
            expect(button("claim")).to_have_count(0)
            click("role:lead")
            run("assign", owner="yang", text="安排杨帆开发")
        elif i == 0:
            # A different developer must not be able to claim a named assignment.
            switch("dev")
            expect(button("claim")).to_have_count(0)
            switch("biz")
        else:
            expect(find(".facts")).to_contain_text("待团队认领")
            expect(button("role:dev")).to_be_visible()
        click("role:" + worker)
        run("claim")
        if i == 1:
            switch("dev")
            expect(button("claim")).to_have_count(0)
            switch(worker)
        run("ask", text="请补充现场样本")
        click("role:biz")
        run("supplement", text="已补充样本")
        click("role:" + worker)
        run("assess")
        if i == 2:
            click("role:lead")
            run("plan")
            click("role:" + worker)
        run("start")
        run("change", text="增加审批记录查询", reason="需要追溯")
        expect(button("deliver")).to_have_count(0)
        run("impact", text="可以纳入本次交付")
        click("role:biz")
        if i == 2:
            expect(button("decide")).to_have_count(0)
            run("consent", text="业务确认范围")
            click("role:lead")
        run("decide", decision="本期增加", text="确认本期调整")
        click("role:" + worker)
        run("deliver", text="第一轮已交付")
        expect(button("accept")).to_have_count(0)
        click("role:biz")
        click("latest")
        expect(button("return")).to_be_in_viewport()
        run("return", text="遗漏一条记录")
        click("role:" + worker)
        run("deliver", text="第二轮已修复")
        click("role:biz")
        run("accept", text="符合验收条件")
        expect(find(".titlebar .tag").first).to_contain_text("已完成")
        page.reload()
        expect(find(".receipt")).to_contain_text("第二轮已修复")
        click("tab:log")
        expect(find(".log")).to_contain_text("遗漏一条记录")
        check_roles()
        assert not errors, errors

    # Reject, release or return a managed assignment. Check who can recover it.
    for rid, worker in [("2001", "yue@dev"), ("2004", "dev"), ("2007", "yang@dev")]:
        click("demoResume:" + rid)
        if rid == "2007":
            click("role:lead")
            run("assign", owner="yang")
        click("role:" + worker)
        if rid == "2004":
            run("claim")
            run("release", text="需要其他开发认领")
            expect(find(".facts")).to_contain_text("待团队认领")
            switch("yue@dev")
            run("claim")
        else:
            run("decline", text="排期冲突")
            click("role:lead" if rid == "2007" else "role:biz")
            run("assign", owner="chen" if rid == "2007" else "dev", text="另选开发")
        switch("biz")
        check_roles()
    click("page:board")
    expect(find(".bd-ticket")).to_have_count(12)
    fits()
    page.goto(ROOT + "#board")
    expect(find(".bd-ticket")).to_have_count(13)
    page.goto(GUIDE)
    expect(find(".md-row")).to_have_count(12)
    # A published change affects new requests only. Pending requests keep their policy version.
    find('main [data-do="page:projects"]').click()
    click("rename:0")
    modal.locator('[name="mode"]').select_option("pool")
    modal.get_by_text("预览并发布", exact=True).click()
    expect(modal).to_contain_text("保留原流程")
    fits()
    modal.get_by_text("确认发布", exact=True).click()
    check_roles()
    expect(find(".md-row")).to_have_count(0)
    expect(find('[data-do^="demoResume:"]')).to_have_count(0)
    run("demoNew:0")
    expect(find(".facts")).to_contain_text("团队认领 V2")
    check_roles()
    click("demoResume:2001")
    expect(find(".facts")).to_contain_text("业务直派 V1")
    expect(find(".facts")).to_contain_text("指定开发")

    def fresh():
        nonlocal page, modal, find
        page.close()
        page, find, modal = workspace()
        page.goto(GUIDE)

    def user_action(action):
        find(f'[data-user-uid=yue][data-user-action={action}]:visible').first.click()

    def confirm(label):
        fits()
        modal.get_by_text(label, exact=True).click()
        expect(modal).not_to_be_visible()

    # Freeze the work of a departing developer, recover one request, keep its siblings paused.
    fresh()
    switch("admin")
    user_action("suspend")
    modal.locator("[name=reason]").fill("管理员内部记录")
    modal.locator("[name=ack]").check()
    confirm("确认紧急停用")
    page.reload()
    user_action("recover")
    expect(modal.locator("[name=request] option")).to_have_count(3)
    modal.locator("[name=request]").select_option("2002")
    modal.locator("[name=target]").select_option("dev")
    confirm("发送接手邀请")
    switch("dev")
    click("open:2002")
    expect(button("deliver")).to_have_count(0)
    run("receive")
    expect(button("deliver")).to_be_visible()
    expect(find(".facts")).to_contain_text("业务直派 V1")
    switch("biz")
    page.goto(ROOT + "?modes=1#2003")
    expect(find(".receipt")).to_contain_text("暂停验收")
    expect(button("accept")).to_have_count(0)
    click("tab:log")
    expect(find(".log")).not_to_contain_text("管理员内部记录")
    switch("admin")
    user_action("recover")
    expect(modal.locator("[name=request] option")).to_have_count(2)

    if width == 1360:
        fresh()
        click("demoResume:2003")
        run("handover", owner="dev", text="转交后续工作")
        click("page:todo")
        expect(button("open:2003")).to_contain_text("业务验收")
        expect(button("open:2003")).not_to_contain_text("确认接手")

        # Restoration consent belongs to the human who granted it, not the job title.
        page.goto(ROOT + "?modes=1#2002")
        run("change", kind="暂停需求", review=(date.today() + timedelta(days=7)).isoformat(), reason="等待试点")
        click("role:yue@dev")
        run("impact", text="可以暂缓")
        click("role:biz")
        run("decide", decision="同意暂停需求", text="同意暂停")
        click("role:yue@dev")
        run("resume", text="程悦同意恢复")
        switch("admin")
        user_action("handover")
        modal.locator("[name=target]").select_option("dev")
        confirm("确认交接工作")
        switch("dev")
        click("open:2002")
        run("resume", text="接手人同意恢复")
        click("role:biz")
        run("resume", text="业务同意恢复")
        expect(button("role:dev")).to_be_visible()

        page.goto(ROOT + "?modes=1#2009")
        run("change", kind="取消需求", reason="无需继续")
        click("role:yang@dev")
        run("impact", text="没有其他影响")
        click("role:biz")
        run("consent", text="业务同意取消")
        click("role:lead")
        run("decide", decision="同意取消需求", text="确认取消")
        expect(find(".receipt")).to_contain_text("已取消，本轮未验收")
        expect(find(".receipt .decision")).to_contain_text("林知夏")
        expect(find(".receipt")).not_to_contain_text("等待验收")

        names = {"direct": "业务直派", "pool": "团队认领", "managed": "负责人统筹"}
        for index, original in enumerate(names):
            for target, title in names.items():
                if original == target:
                    continue
                fresh()
                find('main [data-do="page:projects"]').click()
                click(f"rename:{index}")
                modal.locator("[name=mode]").select_option(target)
                if target == "managed":
                    modal.locator("[name=manager]").select_option("lead")
                modal.get_by_text("预览并发布", exact=True).click()
                confirm("确认发布")
                check_roles()
                run(f"demoNew:{index}")
                expect(find(".facts")).to_contain_text(title + " V2")
                check_roles()
                click(f"demoResume:{2001 + index * 3}")
                expect(find(".facts")).to_contain_text(names[original] + " V1")
                if original == "managed":
                    click("role:lead")
                    expect(button("assign")).to_be_visible()
        print("PASS six policy migrations, consent invalidation and cancellation")
    assert not errors, errors
    page.close()
    print(f"PASS {width}px: three modes, change approval, resubmission, handover, emergency recovery and workspace isolation")


if __name__ == "__main__":
    with sync_playwright() as pw:
        chromium = pw.chromium.launch()
        try:
            for width in (1360, 375, 320):
                exercise(chromium, width)
        finally:
            chromium.close()
