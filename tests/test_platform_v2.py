"""V2.0 平台化核心单元测试: 管理员治理、职责分离、个人改密、多附件与自由评论区."""

import base64
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from flowdesk.demo import DEMO_ACCOUNTS
from flowdesk.legacy import Handler, initialize


class QuietHandler(Handler):
    def log_message(self, *args):
        pass


class PlatformV2Test(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        path = Path(self.tmp.name) / "v2_test.sqlite"
        initialize(path)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        self.server.db = path
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_port}/api/"

    def tearDown(self):
        self.server.shutdown()
        self.thread.join()
        self.server.server_close()
        self.tmp.cleanup()

    def call(self, path, body=None, token=""):
        req = Request(
            self.url + path,
            data=None if body is None else json.dumps(body).encode(),
            headers={
                "Content-Type": "application/json",
                "Authorization": "Bearer " + token,
            },
        )
        try:
            with urlopen(req, timeout=5) as resp:
                raw = resp.read()
                ctype = resp.headers.get("Content-Type", "")
                return resp.status, (json.loads(raw) if "json" in ctype else raw), resp.headers
        except HTTPError as exc:
            return exc.code, json.load(exc), exc.headers

    def login(self, username, password):
        code, body, _ = self.call("session", {"username": username, "password": password})
        return code, body

    def test_admin_governance_separation_and_lifecycle(self):
        # 1. 管理员登录与职责分离校验 (管理员不可读取业务需求单)
        code, admin_sess = self.login(*DEMO_ACCOUNTS["admin"])
        self.assertEqual(code, 200)
        admin_tok = admin_sess["token"]

        code, state, _ = self.call("state", token=admin_tok)
        self.assertEqual(code, 200)
        self.assertEqual(state["home"], "admin_users")
        self.assertEqual(state["requests"], [])

        # 非管理员禁止调用 /api/admin/*
        _, biz_sess = self.login(*DEMO_ACCOUNTS["su"])
        self.assertEqual(self.call("admin/overview", token=biz_sess["token"])[0], 403)

        # 2. 管理员开号 + 创建新项目
        code, created, _ = self.call(
            "admin/users",
            {
                "username": "wangwu",
                "name": "王五",
                "role": "业务提交人",
                "team": "市场部",
                "password": "InitUser-123",
            },
            token=admin_tok,
        )
        self.assertEqual(code, 200, created)

        code, proj_res, _ = self.call(
            "admin/projects",
            {
                "id": "mkt-hub",
                "name": "市场中台",
                "team": "数据产品组",
                "manager": "lin",
                "owner": "chen",
                "color": "teal",
            },
            token=admin_tok,
        )
        self.assertEqual(code, 200, proj_res)

        # 3. 新用户登录并修改自己的密码
        code, wang_sess = self.login("wangwu", "InitUser-123")
        self.assertEqual(code, 200)
        wang_tok = wang_sess["token"]

        self.assertEqual(
            self.call("password", {"oldPassword": "wrong", "newPassword": "NewPass-123"}, token=wang_tok)[0],
            400,
        )
        self.assertEqual(
            self.call("password", {"oldPassword": "InitUser-123", "newPassword": "NewPass-123"}, token=wang_tok)[0],
            200,
        )
        # 新密码可登录
        self.assertEqual(self.login("wangwu", "NewPass-123")[0], 200)

        # 4. 管理员停用用户 -> 在线会话立即失效且不能再登录
        self.assertEqual(
            self.call(
                "admin/users/update",
                {"id": created["id"], "name": "王五", "role": "业务提交人", "team": "市场部", "active": False},
                token=admin_tok,
            )[0],
            200,
        )
        self.assertEqual(self.call("state", token=wang_tok)[0], 401)
        self.assertEqual(self.login("wangwu", "NewPass-123")[0], 403)

    def test_multi_attachments_image_preview_and_comments(self):
        _, biz_sess = self.login(*DEMO_ACCOUNTS["su"])
        _, dev_sess = self.login(*DEMO_ACCOUNTS["chen"])
        biz_tok, dev_tok = biz_sess["token"], dev_sess["token"]

        png_b64 = base64.b64encode(b"\x89PNG\r\n\x1a\nfake").decode()
        txt_b64 = base64.b64encode(b"hello multi").decode()

        # 1. 创建需求时一次上传 2 个附件
        code, res, _ = self.call(
            "requests",
            {
                "title": "支持多附件与讨论",
                "project": "finance",
                "description": "验证多附件和评论区",
                "files": [
                    {"name": "原型图.png", "content": png_b64},
                    {"name": "字段说明.txt", "content": txt_b64},
                ],
            },
            token=biz_tok,
        )
        self.assertEqual(code, 200, res)
        rid = res["id"]

        _, st, _ = self.call("state", token=biz_tok)
        rec = next(r for r in st["requests"] if r["id"] == rid)
        self.assertEqual(len(rec["attachments"]), 2)

        # 2. 图片附件 inline=1 返回 image/png 与 inline 响应头
        img_id = rec["attachments"][0]["id"]
        code, img_raw, hdrs = self.call(f"files/{img_id}?inline=1", token=dev_tok)
        self.assertEqual(code, 200)
        self.assertIn("image/png", hdrs.get("Content-Type", ""))
        self.assertEqual(hdrs.get("Content-Disposition"), "inline")
        self.assertTrue(img_raw.startswith(b"\x89PNG"))

        # 3. 自由评论区发消息并附带文件, 不改变需求状态
        code, comment_res, _ = self.call(
            f"requests/{rid}/comments",
            {
                "text": "开发请问这里的门店编码需要带前缀吗?",
                "files": [{"name": "样例.png", "content": png_b64}],
            },
            token=biz_tok,
        )
        self.assertEqual(code, 200, comment_res)
        self.assertEqual(len(comment_res["files"]), 1)

        _, st2, _ = self.call("state", token=dev_tok)
        rec2 = next(r for r in st2["requests"] if r["id"] == rid)
        self.assertEqual(rec2["status"], "已提交")
        self.assertEqual(len(rec2["comments"]), 1)
        self.assertEqual(rec2["comments"][0]["author"], "su")

    def test_multi_roles_multi_user_and_project_deletion(self):
        _, admin_sess = self.login(*DEMO_ACCOUNTS["admin"])
        admin_tok = admin_sess["token"]

        # 1. 创建一人分担三职的全能账号 + 多用户同时在线
        code, multi, _ = self.call(
            "admin/users",
            {
                "username": "poly",
                "name": "全能张",
                "roles": ["业务提交人", "交付负责人", "项目负责人"],
                "team": "全栈组",
                "password": "PolyUser-123",
            },
            token=admin_tok,
        )
        self.assertEqual(code, 200, multi)
        poly_id = multi["id"]

        # 同时登录管理员和全能用户
        code, poly_sess = self.login("poly", "PolyUser-123")
        self.assertEqual(code, 200)
        poly_tok = poly_sess["token"]

        _, initial, _ = self.call("state", token=poly_tok)
        self.assertTrue(initial["mustChangePassword"])
        self.assertFalse(initial["canCreate"])
        self.assertEqual(initial["projects"], [])
        self.assertEqual(self.call("requests", {}, token=poly_tok)[0], 403)
        self.assertEqual(self.call(
            "password", {"oldPassword": "PolyUser-123", "newPassword": "New-Poly-123"}, token=poly_tok
        )[0], 200)
        _, poly_state, _ = self.call("state", token=poly_tok)
        self.assertEqual(
            poly_state["pages"],
            ["projects", "scope", "home", "team", "changes", "baselines", "requests"],
        )
        self.assertTrue(poly_state["canCreate"])

        # 2. 创建两个新项目: 空项目 empty-p 和含单据项目 work-p
        self.assertEqual(
            self.call(
                "admin/projects",
                {"id": "empty-p", "name": "空测试项目", "team": "全栈组", "manager": poly_id, "owner": poly_id},
                token=admin_tok,
            )[0],
            200,
        )
        self.assertEqual(
            self.call(
                "admin/projects",
                {"id": "work-p", "name": "全栈项目", "team": "全栈组", "manager": poly_id, "owner": poly_id},
                token=admin_tok,
            )[0],
            200,
        )

        # 兼任账号可以提交与统筹；同单的业务经办人不能同时负责开发。
        blob = {"name": "说明.txt", "content": base64.b64encode(b"only-work-p").decode()}
        code, req_res, _ = self.call(
            "requests",
            {"title": "多角色职责分离", "project": "work-p", "description": "验证多角色与项目级联删除", "file": blob},
            token=poly_tok,
        )
        self.assertEqual(code, 200, req_res)
        rid = req_res["id"]

        _, st_after, _ = self.call("state", token=poly_tok)
        rec = next(r for r in st_after["requests"] if r["id"] == rid)
        fid = rec["attachments"][0]["id"]
        self.assertIn("arrange", rec["actions"])
        self.assertNotIn("take", rec["actions"])
        self.assertNotIn("claim", rec["actions"])
        take = dict(cmd="take", acceptance="条件", version=rec["version"])
        self.assertEqual(self.call(f"requests/{rid}", take, token=poly_tok)[0], 403)
        # 同一人仍能接手其他业务人员提交的需求。
        _, su = self.login(*DEMO_ACCOUNTS["su"])
        code, other, _ = self.call(
            "requests", dict(title="跨人协作", project="work-p", description="由另一个账号验收"),
            token=su["token"],
        )
        self.assertEqual(code, 200, other)
        self.assertEqual(self.call("requests/" + other["id"], take, token=poly_tok)[0], 200)

        # 3. 删除空项目直接成功
        code, del_empty, _ = self.call("admin/projects/delete", {"id": "empty-p"}, token=admin_tok)
        self.assertEqual(code, 200, del_empty)

        # 4. 删除非空项目不传 force 被 409 安全拦截, 传 force=True 级联清理需求与孤立附件
        self.assertEqual(self.call("admin/projects/delete", {"id": "work-p"}, token=admin_tok)[0], 409)
        code, del_force, _ = self.call(
            "admin/projects/delete", {"id": "work-p", "force": True}, token=admin_tok
        )
        self.assertEqual(code, 200, del_force)
        self.assertEqual(del_force["deletedRequests"], 2)
        # 被清理的孤立附件已无法访问
        self.assertEqual(self.call(f"files/{fid}", token=poly_tok)[0], 404)


if __name__ == "__main__":
    unittest.main()
