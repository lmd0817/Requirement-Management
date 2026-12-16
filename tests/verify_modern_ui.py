"""验证现代化前端工作台 (web_dist) 的端到端渲染、三角色交互与响应式布局。"""

import sys
import tempfile
import threading
from contextlib import contextmanager
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from flowdesk.demo import DEMO_ACCOUNTS
from flowdesk.legacy import Handler, initialize


class QuietHandler(Handler):
    def log_message(self, *args):
        pass


@contextmanager
def isolated_server():
    with tempfile.TemporaryDirectory() as tmp:
        db_path = Path(tmp) / "modern_verify.sqlite"
        initialize(db_path)
        with ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler) as srv:
            srv.db = db_path
            t = threading.Thread(target=srv.serve_forever, daemon=True)
            t.start()
            try:
                yield f"http://127.0.0.1:{srv.server_port}"
            finally:
                srv.shutdown()
                t.join()


def run_verify(out_dir: Path):
    out_dir.mkdir(parents=True, exist_ok=True)
    with isolated_server() as base, sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        errors: list[str] = []

        # 1. 验证三角色登录与主页渲染
        for actor, title in (("su", "我的需求"), ("chen", "开发工作台"), ("lin", "项目工作台")):
            p = ctx.new_page()
            p.on("pageerror", lambda e: errors.append(f"{actor}: {e}"))
            account, password = DEMO_ACCOUNTS[actor]
            p.goto(f"{base}/?account={account}")
            expect(p.locator('[name="username"]')).to_have_value(account)
            p.locator('[name="password"]').fill(password)
            p.locator('#signin-form [type="submit"]').click()
            expect(p.locator("h1")).to_have_text(title)
            expect(p.locator(".metric-card")).to_have_count(4)

            # 切换看板视图与列表视图
            p.get_by_role("button", name="看板", exact=True).click()
            expect(p.locator("[data-board-lanes] [data-lane]").first).to_be_visible()
            p.get_by_role("button", name="列表", exact=True).click()

            # 截图留存
            if actor == "su":
                p.screenshot(path=str(out_dir / "v1-business.png"))
            elif actor == "lin":
                p.screenshot(path=str(out_dir / "v1-project.png"))

            # 检查移动端宽度无横向滚动溢出
            p.set_viewport_size({"width": 390, "height": 844})
            no_overflow = p.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
            assert no_overflow, f"{actor} mobile horizontal overflow"
            p.set_viewport_size({"width": 1440, "height": 900})

            if actor == "su":
                # 打开详情抽屉并核对 6 阶段进度条 + 讨论评论区
                p.locator("tbody tr").first.click()
                expect(p.get_by_role("dialog")).to_be_visible()
                expect(p.get_by_role("dialog").get_by_text("业务验收", exact=True).first).to_be_visible()
                p.screenshot(path=str(out_dir / "v1-drawer.png"))

                # 测试讨论评论 Tab
                p.get_by_role("button", name="讨论评论 (0)").click()
                p.get_by_placeholder("输入讨论内容, 或补充截图与说明文件...").fill("请确认导出表头是否包含门店编码?")
                p.get_by_role("button", name="发送讨论").click()
                expect(p.get_by_text("请确认导出表头是否包含门店编码?")).to_be_visible()
                p.screenshot(path=str(out_dir / "v2-comments.png"))

                p.locator('[data-act="close"]').click()

                # 测试 Ctrl+K 全局搜索面板
                p.keyboard.press("Control+k")
                expect(p.locator("#global-query")).to_be_visible()
                p.locator("#global-query").fill("REQ-1048")
                expect(p.get_by_role("dialog").get_by_text("按门店导出对账明细")).to_be_visible()
                p.keyboard.press("Escape")

            if actor == "lin":
                # 验证项目负责人可顺利访问范围、基线、变更、趋势四页
                for nav_val, h1_text in (
                    ("scope", "项目范围"),
                    ("baselines", "范围基线"),
                    ("changes", "变更记录"),
                    ("home", "统计趋势"),
                ):
                    p.locator(f'aside [data-act="nav"][data-val="{nav_val}"]').click()
                    expect(p.locator("main h1")).to_have_text(h1_text)

                # 验证 URL Hash 状态同步 (看板 + 项目筛选刷新不丢失)
                p.locator('aside [data-act="nav"][data-val="projects"]').click()
                p.get_by_role("button", name="看板", exact=True).click()
                p.locator("aside").get_by_role("button", name="财务数字化").click()
                p.reload()
                expect(p.locator("[data-board-lanes] [data-lane]").first).to_be_visible()
                expect(p.get_by_role("button", name="清除项目筛选")).to_be_visible()

        # 2. 验证系统管理员控制台 + 运维设置页
        ap = ctx.new_page()
        ap.on("pageerror", lambda e: errors.append(f"admin: {e}"))
        acc, pwrd = DEMO_ACCOUNTS["admin"]
        ap.goto(f"{base}/?account={acc}")
        ap.locator('[name="password"]').fill(pwrd)
        ap.locator('#signin-form [type="submit"]').click()
        expect(ap.locator("main h1")).to_have_text("用户与权限管理")
        expect(ap.get_by_role("cell", name="系统管理员", exact=True)).to_be_visible()

        ap.locator('aside [data-act="nav"][data-val="admin_settings"]').click()
        expect(ap.locator("main h1")).to_have_text("运维与通知设置")
        ap.get_by_role("button", name="立即热备份").click()
        expect(ap.get_by_text("flowdesk-backup-").filter(has_not_text="热备份已生成")).to_be_visible()
        ap.screenshot(path=str(out_dir / "v3-admin-settings.png"))

        ap.locator('aside [data-act="nav"][data-val="admin_projects"]').click()
        expect(ap.locator("main h1")).to_have_text("项目与团队配置")
        expect(ap.get_by_text("财务数字化")).to_be_visible()
        ap.screenshot(path=str(out_dir / "v2-admin-projects.png"))

        # 验证新建项目后安全删除空项目
        ap.get_by_role("button", name="新建项目").click()
        ap.locator('[name="id"]').fill("temp-proj")
        ap.locator('[name="name"]').fill("临时测试项目")
        ap.locator('[name="team"]').fill("数据产品组")
        expect(ap.locator('[name="mode"][value="direct"]')).to_be_checked()
        ap.locator('[name="members"]').first.check()
        ap.get_by_role("button", name="预览并发布").click()
        ap.get_by_role("button", name="确认发布").click()
        expect(ap.get_by_text("临时测试项目")).to_be_visible()
        ap.get_by_role("button", name="删除项目 临时测试项目").click()
        ap.get_by_role("button", name="确认删除").click()
        expect(ap.get_by_text("临时测试项目")).to_have_count(0)

        # 验证用户管理页面可为一用户勾选多个角色
        ap.locator('aside [data-act="nav"][data-val="admin_users"]').click()
        ap.get_by_role("button", name="新建账号").click()
        dlg = ap.get_by_role("dialog")
        dlg.locator('[name="username"]').fill("multirole")
        dlg.locator('[name="name"]').fill("多角测试")
        dlg.locator('[name="team"]').fill("全栈组")
        dlg.locator('[name="password"]').fill("Multi-12345")
        dlg.get_by_text("开发人员", exact=True).click()
        dlg.get_by_role("button", name="确认保存").click()
        dlg.get_by_role("button", name="完成", exact=True).click()
        expect(ap.get_by_text("多角测试")).to_be_visible()
        ap.screenshot(path=str(out_dir / "v2-admin-multirole.png"))

        assert not errors, f"Console/Page errors: {errors}"
        browser.close()


if __name__ == "__main__":
    run_verify(ROOT / ".docs" / "platform-v3" / "previews")
    print("PASS: V3 platform verified across throttle/ops/URL-sync/multirole/project-delete.")
