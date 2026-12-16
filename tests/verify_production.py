"""独立 Compose 验收。仅使用随机项目、临时密钥、回环端口和本次创建的卷。"""

import base64
import hashlib
import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
from http.client import HTTPConnection
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check_workspace(port, initial):
    base = f"http://127.0.0.1:{port}"

    def api(path, data=None, token="", expected=200):
        client = HTTPConnection("127.0.0.1", port, timeout=10)
        try:
            client.request("GET" if data is None else "POST", "/api/" + path,
                           None if data is None else json.dumps(data),
                           {"Content-Type": "application/json", "Authorization": "Bearer " + token})
            response = client.getresponse()
            raw = response.read()
            assert response.status == expected, (path, response.status)
            return json.loads(raw) if "json" in response.getheader("Content-Type", "") else raw
        finally:
            client.close()

    def login(username, password):
        return api("session", dict(username=username, password=password))["token"]

    def browser_login(browser, name, password):
        page = browser.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base + "/?account=business")
        expect(page.locator('[name="username"]')).to_have_value("")
        expect(page.get_by_text("快速体验账号")).to_have_count(0)
        page.locator('[name="username"]').fill(name)
        page.locator('[name="password"]').fill(password)
        page.locator("#signin-form [type=submit]").click()
        return page

    admin_pw, staff_pw = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
    errors = []
    assert api("config") == {"demo": False}
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser_login(browser, "admin", initial)
        page.locator('[name="oldPassword"]').fill(initial)
        page.locator('[name="newPassword"]').fill(admin_pw)
        page.locator('[name="confirmPassword"]').fill(admin_pw)
        page.get_by_role("button", name="确认修改").click()
        expect(page.locator("main h1")).to_have_text("用户与权限管理")
        page.locator('aside [data-val="admin_settings"]').click()
        expect(page.get_by_text("PostgreSQL 数据与备份")).to_be_visible()
        expect(page.get_by_role("button", name="立即热备份")).to_have_count(0)
        admin = login("admin", admin_pw)
        state = api("state", token=admin)
        assert len(state["users"]) == 1 and not state["projects"] and not state["requests"]
        for name, role in (("biz", "业务提交人"), ("dev", "交付负责人"), ("lead", "项目负责人")):
            api("admin/users", dict(username=name, password=staff_pw, name=name, team="财务",
                                    role=role, mustChangePassword=False), admin)
        api("admin/projects", dict(id="finance", name="财务", team="财务", owner="dev", manager="lead"), admin)
        page = browser_login(browser, "biz", staff_pw)
        expect(page.locator("main h1")).to_have_text("我的需求")
        page.locator('[data-act="new"]:visible').first.click()
        page.locator("#request-title").fill("验收测试")
        page.locator("#request-project").select_option("finance")
        page.locator("#request-description").fill("提交一张带有交付标准的需求")
        page.get_by_role("button", name="补充期望结果", exact=False).click()
        page.locator("#request-expectation").fill("核对金额")
        page.get_by_role("button", name="收起选填信息").click()
        with page.expect_response(lambda r: r.url == base + "/api/requests" and r.request.method == "POST") as saved:
            page.locator("#edit-form [type=submit]").click()
        assert saved.value.ok
        rid = saved.value.json()["id"]
        assert rid == "REQ-1001"
        expect(page.get_by_role("dialog").get_by_text("核对金额").first).to_be_visible()
        assert not errors, errors
        browser.close()

    biz, lead, dev = [login(name, staff_pw) for name in ("biz", "lead", "dev")]
    path = "requests/" + rid
    state = api("state", token=lead)
    assert state["requests"][0]["originalExpectation"] == "核对金额"
    assert api("state?since=" + str(state["revision"]), token=lead)["unchanged"]
    api(path, dict(cmd="arrange", owner="dev", version=1, due="2028-05-01", acceptance="确认金额"), lead)
    api(path, dict(cmd="claim", version=1), dev, expected=409)
    scope = api("state", token=lead)["projects"][0]["scopeVersion"]
    api("baselines", dict(name="验收基线", project="finance", scopeVersion=scope), lead)
    api(path, dict(cmd="start", version=2), dev)
    blob = secrets.token_bytes(512)
    attachment = dict(name="proof.bin", content=base64.b64encode(blob).decode())
    api(path, dict(cmd="deliver", version=3, note="交付", files=[attachment]), dev)
    api(path, dict(cmd="accept", version=4), biz)
    record = api("state", token=biz)["requests"][0]
    assert record["status"] == "已完成"
    file_path = "files/" + record["attachments"][0]["id"]
    assert api(file_path, token=biz) == blob
    api(file_path, token=admin, expected=404)
    print("PASS production login, initial password change, collapsed fields, workflow, baseline and file ACL")

    def verify_restored():
        api("state", token=biz, expected=401)
        fresh = login("lead", staff_pw)
        restored = api("state", token=fresh)
        assert restored["requests"][0]["status"] == "已完成"
        assert restored["baselines"][0]["items"][0]["id"] == rid
        assert hashlib.sha256(api(file_path, token=fresh)).digest() == hashlib.sha256(blob).digest()
        print("PASS isolated restore into a new database, previous sessions revoked, file SHA-256 verified")

    return verify_restored


def run():
    project = "fdverify" + secrets.token_hex(8)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    with tempfile.TemporaryDirectory() as temp:
        env = dict(os.environ, FLOWDESK_SECRETS_DIR=temp, FLOWDESK_PORT=str(port),
                   FLOWDESK_DB_NAME="flowdesk")
        subprocess.run([sys.executable, "scripts/init_secrets.py"], cwd=ROOT, env=env, check=True)

        def compose(*args, capture=False):
            return subprocess.run(
                ["docker", "compose", "-p", project, "-f", "compose.yaml", *args],
                cwd=ROOT, env=env, check=True, text=True, stdout=subprocess.PIPE if capture else None,
            ).stdout

        try:
            compose("up", "-d", "--build", "--wait", "--wait-timeout", "90")
            verify = check_workspace(port, (Path(temp) / "admin_password").read_text().strip())
            archive = compose("exec", "-T", "db", "sh", "/opt/flowdesk/backup.sh", capture=True).strip()
            restored = "flowdesk_restore_checks"
            compose("exec", "-T", "db", "sh", "/opt/flowdesk/restore.sh", archive, restored)
            env["FLOWDESK_DB_NAME"] = restored
            compose("up", "-d", "--wait", "--wait-timeout", "90")
            verify()
        finally:
            compose("down", "--volumes", "--rmi", "local")


if __name__ == "__main__":
    run()
