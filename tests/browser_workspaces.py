"""可选浏览器验收。在独立临时数据库中运行，需本机安装 Playwright Chromium。"""
import sys
import tempfile
import threading
from contextlib import contextmanager
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flowdesk.demo import DEMO_ACCOUNTS
from flowdesk.legacy import Handler, initialize


class QuietHandler(Handler):
    def log_message(self, *args):
        pass


@contextmanager
def isolated_workspace():
    """只启动随机回环端口，业务数据全部写入独立临时目录。"""
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp) / "test.sqlite"
        initialize(path)
        with ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler) as server:
            server.db = path
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                yield "http://127.0.0.1:" + str(server.server_port)
            finally:
                server.shutdown()
                thread.join()


def verify(base, pictures):
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        context = browser.new_context(viewport={"width": 1390, "height": 920})
        biz, dev, lead = pages = [context.new_page() for i in range(3)]
        errors = []
        for p, actor, heading in zip(pages, ("su", "chen", "lin"), ("我的需求", "开发工作台", "项目工作台")):
            p.on("pageerror", lambda e: errors.append(str(e)))
            name, password = DEMO_ACCOUNTS[actor]
            p.goto(base + "/?account=" + name)
            expect(p.locator("[name=username]")).to_have_value(name)
            p.locator("[name=password]").fill(password)
            p.locator("#signin-form [type=submit]").click()
            expect(p.locator("h1")).to_have_text(heading)
            expect(p.locator(".metric-card")).to_have_count(4)
            p.screenshot(path=str(pictures / (name + ".png")))
            for width in (320, 390, 768, 1390):
                p.set_viewport_size({"width": width, "height": 920})
                assert p.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), (name, width)
                if width == 390:
                    p.screenshot(path=str(pictures / (name + "-mobile.png")))
            for card in p.locator(".metric-card").all():
                n = int(card.locator(".metric-num").inner_text())
                label = card.locator(".metric-label").inner_text()
                card.click()
                expect(p.locator(".list-heading h2")).to_have_text(label)
                expect(p.locator(".list-count")).to_have_text(str(n))
                expect(p.locator("tbody tr")).to_have_count(min(n, 8))
            p.locator('[data-act=board][data-val=all]').click()
            state = p.evaluate("""async ()=>(await fetch('/api/state',{headers:{Authorization:'Bearer '+sessionStorage.getItem('flowdesk.token')}})).json()""")
            expect(p.locator(".list-count")).to_have_text(str(len(state["requests"])))
            if actor=="su":
                assert all(r["author"]=="su" for r in state["requests"])
                assert sum(int(s) for s in p.locator(".metric-num").all_inner_texts())==len(state["requests"])
            p.locator("#list-query").fill("abc-no-match")
            expect(p.locator(".list-count")).to_have_text("0")
            p.locator("#list-query").fill("")

        def board(p, key):
            p.locator('[data-act=board][data-val="'+key+'"]').click()

        def home(p):
            p.goto(base + "/")
            expect(p.locator(".metric-card")).to_have_count(4)

        def in_row(p, rid):
            row=p.locator("tbody tr").filter(has=p.locator('[data-id="'+rid+'"]'))
            expect(row).to_have_count(1)
            return row

        def commit(p, values=None):
            f=p.locator("#edit-form")
            for key, value in (values or {}).items():
                field = f.locator('[name="'+key+'"]')
                if field.evaluate("e=>e.tagName")== "SELECT":
                    field.select_option(value)
                else:
                    field.fill(value)
            f.locator("[type=submit]").click()
            expect(f).to_have_count(0)

        def total(p,key):
            return int(p.locator('[data-act=board][data-val="'+key+'"] .metric-num').inner_text())

        board(biz,"attention")
        for sub in ("待补充","待验收"):
            biz.locator('[data-act=sub][data-val="'+sub+'"]').click()
            assert all(x==sub for x in biz.locator("tbody tr .badge").all_inner_texts())
        old_pick = total(dev,"pick")
        biz.locator('[data-act=new]').click()
        expect(biz.locator('[name=acceptance]')).to_be_hidden()
        commit(biz, {"title":"三角色协作验收", "project":"finance", "description":"按门店核对金额"})
        expect(biz.locator(".detail-head h2")).to_have_text("三角色协作验收")
        rid = biz.locator(".detail-head .code").inner_text()
        biz.locator("[data-act=close]").click()
        board(biz,"intake")
        expect(in_row(biz,rid)).to_contain_text("已提交")

        home(dev)
        assert total(dev,"pick")==old_pick+1
        board(dev,"pick")
        in_row(dev,rid).locator("[data-cmd=take]").click()
        expect(dev.locator(".command-background")).to_contain_text("按门店核对金额")
        commit(dev, {"acceptance":"导出金额与门店月结表一致"})
        expect(dev.locator(".dialog")).to_have_count(0)
        assert total(dev,"pick")==old_pick
        board(dev,"waiting")
        expect(in_row(dev,rid)).to_contain_text("评估中")

        home(lead)
        lead.locator("#project-filter").select_option("finance")
        board(lead,"decision")
        in_row(lead,rid).locator("[data-cmd=plan]").click()
        expect(lead.locator("[name=acceptance]")).to_have_value("导出金额与门店月结表一致")
        commit(lead, {"due":"2027-01-30"})
        board(lead,"active")
        expect(in_row(lead,rid)).to_contain_text("已排期")

        home(dev)
        board(dev,"working")
        in_row(dev,rid).locator("[data-cmd=start]").click()
        expect(in_row(dev,rid)).to_contain_text("开发中")
        in_row(dev,rid).locator("[data-cmd=deliver]").click()
        commit(dev, {"note":"导出后逐店核对，金额一致"})
        home(biz)
        board(biz,"attention")
        biz.locator('[data-act=sub][data-val="待验收"]').click()
        in_row(biz,rid).get_by_role("button",name="去验收").click()
        expect(biz.locator(".detail-content")).to_contain_text("导出后逐店核对")
        biz.get_by_role("dialog").get_by_role("button", name="验收通过").click()
        expect(biz.locator(".detail-head .badge")).to_have_text("已完成")
        biz.locator("[data-act=close]").click()
        board(biz,"closed")
        expect(in_row(biz,rid)).to_contain_text("已完成")

        home(lead)
        board(lead,"unassigned")
        row = lead.locator('tbody tr').first
        direct_id = row.locator("a").get_attribute("data-id")
        row.locator('[data-cmd=arrange]').click()
        commit(lead,{"owner":"chen","due":"2027-01-31","acceptance":"页面验收通过"})
        board(lead,"active")
        expect(in_row(lead,direct_id)).to_contain_text("陈思远")
        for key, heading in (("scope","项目范围"), ("baselines","范围基线"), ("changes","变更记录"), ("home","工作台概览")):
            lead.locator(".desk-tools summary").click()
            lead.locator('[data-act=nav][data-val="'+key+'"]').click()
            expect(lead.locator("main h1").first).to_have_text(heading)
            lead.locator(".back-desk").click()
        biz.goto(base+"/#baselines")
        expect(biz.locator("h1")).to_have_text("我的需求")
        biz.goto(base+"/#req/REQ-1047")
        expect(biz.locator(".dialog")).to_have_count(0)
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    pictures = Path(sys.argv[1]) if len(sys.argv)>1 else Path(tempfile.gettempdir())/"flowdesk-desk-review"
    pictures.mkdir(parents=True, exist_ok=True)
    with isolated_workspace() as base:
        verify(base, pictures)
        print("PASS: role dashboards, filters, handoffs, project tools, responsive widths.")

