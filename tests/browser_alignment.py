"""在独立数据库中，经真实页面验证三人对一张需求的共同约定与变更交接。"""

import itertools
import sys
import tempfile
from datetime import date, timedelta
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from browser_workspaces import DEMO_ACCOUNTS, isolated_workspace


TITLE = "财务核对同一张单的交付约定"
ORIGINAL = "月底按门店导出可核对的原始金额"
CRITERION = "门店金额之和等于月结总账"
REVISED = "门店和地区汇总都与月结总账一致"


def get_visible_command(dialog, name):
    selector = f'button[data-cmd="{name}"]'
    visible = dialog.locator(selector + ":visible")
    if visible.count():
        return visible.first
    # 低频操作藏在原单的“更多操作”中，按用户路径展开。
    group = dialog.locator("details:not([open])").filter(has=dialog.page.locator(selector))
    if group.count():
        group.first.locator("summary").click()
    expect(visible.first).to_be_visible()
    return visible.first


def fill_form(form, values):
    for key, val in values.items():
        el = form.locator(f'[name="{key}"]')
        expect(el).to_have_count(1)
        if not el.is_visible():
            el.locator("xpath=ancestor::details[1]/summary").click()
        if el.evaluate("field => field.tagName") == "SELECT":
            el.select_option(val)
        else:
            el.fill(val)


def submit(form, values=None):
    fill_form(form, values or {})
    form.locator("[type=submit]").click()
    expect(form).to_have_count(0)


def begin_command(page, cmd):
    get_visible_command(page.get_by_role("dialog"), cmd).click()
    form = page.locator("#edit-form")
    expect(form).to_be_visible()
    return form


def run(pictures):
    with isolated_workspace() as base, sync_playwright() as pw:
        browser = pw.chromium.launch()
        seq = itertools.count()
        pages = {}
        errors = []
        for actor in ("su", "chen", "lin"):
            p = browser.new_page(viewport={"width": 1280, "height": 880})
            pages[actor] = p
            p.on("pageerror", lambda e: errors.append(str(e)))
            account, pwrd = DEMO_ACCOUNTS[actor]
            p.goto(base + "/?account=" + account)
            expect(p.locator("[name=username]")).to_have_value(account)
            p.locator("[name=password]").fill(pwrd)
            p.locator("#signin-form [type=submit]").click()
            expect(p.locator("#signin-form")).to_have_count(0)
        biz, dev, lead = (pages[k] for k in ("su", "chen", "lin"))
        wanted, due, estimate, new_due = [
            (date.today() + timedelta(days=k)).isoformat() for k in (7, 10, 12, 14)
        ]
        biz.locator("[data-act=new]").click()
        submit(biz.locator("#edit-form"), {
            "title": TITLE, "description": "需要核对门店月结报表", "project": "finance",
            "acceptance": ORIGINAL, "wanted": wanted,
        })
        dialog = biz.get_by_role("dialog")
        expect(dialog.locator(".detail-head h2")).to_have_text(TITLE)
        rid = dialog.locator(".detail-head .code").inner_text().strip()

        # 分享地址始终指向原单，不携带账号类型和登录凭据。
        biz.context.grant_permissions(["clipboard-read", "clipboard-write"], origin=base)
        dialog.get_by_role("button", name="复制单据链接").click()
        expect(biz.locator("#toast")).to_contain_text("已复制")
        assert biz.evaluate("navigator.clipboard.readText()") == base+"/#req/"+rid

        def fresh(p, dest="detail"):
            """每次读完整服务端快照。写入只能从真实表单和按钮触发。"""
            url = base + "/?check=" + str(next(seq))
            if dest == "detail":
                url += "#req/" + rid
            with p.expect_response(lambda resp: resp.url.endswith("/api/state")) as result:
                p.goto(url)
            response = result.value
            assert response.ok, (response.status, response.url)
            rec = next(r for r in response.json()["requests"] if r["id"] == rid)
            if dest == "detail":
                expect(p.locator(".detail-head h2")).to_have_text(TITLE)
            else:
                expect(p.locator(".board-cards")).to_be_visible()
            return rec

        def row(p):
            all_records = p.locator('[data-act=board][data-val=all]')
            if all_records.count():
                all_records.first.click()
            p.locator("#list-query").fill(rid)
            rr = p.locator("tbody tr").filter(has=p.locator('[data-id="' + rid + '"]'))
            expect(rr).to_have_count(1)
            return rr

        def same_handoff(actor, status, committed_due, standard, forecast=None):
            instructions = set()
            for p in pages.values():
                rec = fresh(p, "home")
                rr = row(p)
                expect(rr.locator("[data-handoff-actor]")).to_contain_text(actor)
                instructions.add(rr.locator("[data-handoff-instruction]").inner_text().strip())
                rec = fresh(p)
                d = p.get_by_role("dialog")
                expect(d.locator("[data-handoff-actor]")).to_contain_text(actor)
                instructions.add(d.locator("[data-handoff-instruction]").inner_text().strip())
                expect(d.locator(".detail-head .badge").first).to_have_text(status)
                assert rec["originalExpectation"] == ORIGINAL, rec
                assert (rec["due"], rec["acceptance"], rec["wanted"]) == (committed_due, standard, wanted)
                if committed_due:
                    expect(d).to_contain_text(committed_due)
                    expect(d).to_contain_text(standard)
                if forecast is not None:
                    assert rec.get("forecastDue") == forecast
                    expect(d).to_contain_text(forecast)
            assert len(instructions) == 1 and all(instructions), (status, actor, instructions)

        # 确认业务原始期望、开发完成标准、项目排期能同时保留。
        fresh(dev)
        submit(begin_command(dev, "take"), {"acceptance": CRITERION})
        same_handoff("林知远", "评估中", "", CRITERION)
        submit(begin_command(lead, "plan"), {"due": due})
        fresh(dev)
        get_visible_command(dev.get_by_role("dialog"), "start").click()
        expect(dev.locator(".detail-head .badge").first).to_have_text("开发中")
        submit(begin_command(dev, "progress"), {"forecastDue": estimate, "note": "等待门店收盘数据，预计晚两天"})
        same_handoff("陈思远", "开发中", due, CRITERION, estimate)
        # 承诺和原始期望在三方界面可核对，原始期望不会被开发评估覆盖。
        for p in pages.values():
            d = p.get_by_role("dialog")
            disclosure = d.locator("details").filter(has_text=ORIGINAL)
            expect(disclosure).to_have_count(1)
            if disclosure.get_attribute("open") is None:
                disclosure.locator("summary").click()
            expect(disclosure.get_by_text(ORIGINAL, exact=True)).to_be_visible()
            expect(disclosure.get_by_text(wanted, exact=True)).to_be_visible()
        fresh(lead, "home")
        lead.locator('[data-act=board][data-val=late]').click()
        lead.locator("#list-query").fill(rid)
        risk = lead.locator("tbody tr").filter(has=lead.locator('[data-id="' + rid + '"]'))
        expect(risk).to_have_count(1)
        expect(risk).to_contain_text(due)
        expect(risk).to_contain_text(estimate)
        submit(begin_command(dev, "deliver"), {"note": "已交付门店核对表，请财务验收"})
        same_handoff("苏晴", "待验收", due, CRITERION)

        def in_biz_inbox(expected):
            fresh(biz, "home")
            biz.locator('[data-act=board][data-val=attention]').click()
            biz.locator("#list-query").fill(rid)
            expect(biz.locator("tbody tr").filter(has=biz.locator('[data-id="' + rid + '"]'))).to_have_count(int(expected))
            fresh(biz)

        for i, decision in enumerate(("放到下期", "本期增加"), 1):
            in_biz_inbox(True)
            proposal = ("补充区域汇总视图", "本次交付增加按地区汇总")[i-1]
            submit(begin_command(biz, "request_change"), {
                "proposal": proposal, "reason": "区域会计需要核对地区金额", "acceptance": REVISED,
            })
            same_handoff("陈思远", "待验收", due, CRITERION)
            expect(biz.get_by_role("dialog").locator('[data-cmd=accept]:visible:enabled')).to_have_count(0)
            expect(lead.get_by_role("dialog").locator('[data-cmd=decide]:visible:enabled')).to_have_count(0)
            in_biz_inbox(False)
            # 开发先看懂原约定与申请内容，再说明工期影响。
            form = begin_command(dev, "impact")
            expect(dev.get_by_role("dialog")).to_contain_text(proposal)
            submit(form, {"impact": "增加两天地区汇总测试", "due": new_due})
            same_handoff("林知远", "待验收", due, CRITERION)
            in_biz_inbox(False)
            form = begin_command(lead, "decide")
            for evidence in (proposal, CRITERION, REVISED, new_due, "增加两天地区汇总测试"):
                expect(lead.get_by_role("dialog")).to_contain_text(evidence)
            if i == 1:
                lead.screenshot(path=str(pictures/"project-change-decision.png"), animations="disabled")
            submit(form, {"decision": decision, "note": "与财务及对应开发核对后确认"})
            rec = fresh(lead)
            change = rec["changes"][-1]
            assert (change["status"], change["assessor"], change["decider"]) == (decision, "chen", "lin")
            assert change["before"]["due"] == due
            if i == 1:
                same_handoff("苏晴", "待验收", due, CRITERION)
            else:
                same_handoff("陈思远", "开发中", new_due, REVISED)
                in_biz_inbox(False)
                biz.locator('.detail-tabs [data-val=changes]').click()
                for visible_result in ("本期增加", "放到下期", "陈思远", "林知远", new_due):
                    expect(biz.locator(".detail-content")).to_contain_text(visible_result)
                biz.screenshot(path=str(pictures/"business-change-history.png"), animations="disabled")

        # 新约定的交付物不符合条件可退回，修正后仍使用同一单号结束。
        fresh(dev)
        submit(begin_command(dev, "deliver"), {"note": "地区汇总初版已交付"})
        fresh(biz)
        submit(begin_command(biz, "return"), {"note": "西区合计缺少一家门店"})
        same_handoff("陈思远", "开发中", new_due, REVISED)
        expect(dev.get_by_role("dialog")).to_contain_text("西区合计缺少一家门店")
        submit(begin_command(dev, "deliver"), {"note": "西区已补齐，导出金额已核平"})
        fresh(biz)
        expect(biz.get_by_role("dialog")).to_contain_text("西区已补齐，导出金额已核平")
        get_visible_command(biz.get_by_role("dialog"), "accept").click()
        expect(biz.locator(".detail-head .badge").first).to_have_text("已完成")
        result = fresh(biz)
        assert result["status"] == "已完成" and len(result["changes"]) == 2
        for width in (320, 390):
            biz.set_viewport_size({"width": width, "height": 740})
            assert biz.evaluate("document.documentElement.scrollWidth <= innerWidth")
            d = biz.get_by_role("dialog")
            box = d.bounding_box()
            assert box and box["x"] >= 0 and box["x"] + box["width"] <= width + 1, (width, box)
        biz.screenshot(path=str(pictures/"business-accepted-mobile.png"), animations="disabled")
        fresh(biz, "home")
        biz.locator('[data-act=board][data-val=intake]').click()
        biz.locator("#list-query").fill(rid)
        expect(biz.locator("tbody tr")).to_have_count(0)
        biz.locator("[data-act=widen-search]").click()
        expect(biz.locator("#list-query")).to_have_value(rid)
        expect(biz.locator("tbody tr")).to_have_count(1)
        expect(biz.locator("tbody tr")).to_contain_text(TITLE)
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.gettempdir())/"flowdesk-alignment-review"
    out.mkdir(parents=True, exist_ok=True)
    run(out)
    print("PASS: same request, handoffs, original vs commitment vs forecast, deferred/approved changes, return and acceptance.")
