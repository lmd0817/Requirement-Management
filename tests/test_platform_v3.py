"""V3.0 生产级加固测试: 防爆破冷却、首次强制改密、批量转交、外置附件与热备份."""

import base64
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from accounts import DEMO_ACCOUNTS, reset_login_throttle
from server import Handler, initialize


class QuietHandler(Handler):
    def log_message(self, *args):
        pass


class PlatformV3Test(unittest.TestCase):
    def setUp(self):
        reset_login_throttle()
        self.tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp.name) / "v3_test.sqlite"
        initialize(self.db_path)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        self.server.db = self.db_path
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_port}/api/"

    def tearDown(self):
        reset_login_throttle()
        self.server.shutdown()
        self.thread.join()
        self.server.server_close()
        self.tmp.cleanup()

    def call(self, path, body=None, token=""):
        req = Request(
            self.url + path,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Content-Type": "application/json", "Authorization": "Bearer " + token},
        )
        try:
            with urlopen(req, timeout=5) as resp:
                raw = resp.read()
                ctype = resp.headers.get("Content-Type", "")
                return resp.status, (json.loads(raw) if "json" in ctype else raw)
        except HTTPError as exc:
            return exc.code, json.load(exc)

    def login(self, username, password):
        return self.call("session", {"username": username, "password": password})

    def test_throttle_and_forced_password_change(self):
        # 1. 连续输错 5 次密码触发 429 冷却
        for _ in range(4):
            self.assertEqual(self.login("business", "wrong-pw")[0], 401)
        code, body = self.login("business", "wrong-pw")
        self.assertEqual(code, 429)
        self.assertIn("冷却", body["error"])
        # 即使立刻用正确密码也处于冷却期
        self.assertEqual(self.login(*DEMO_ACCOUNTS["su"])[0], 429)

        # 2. 管理员新开账号默认要求首次改密
        _, admin_sess = self.login(*DEMO_ACCOUNTS["admin"])
        admin_tok = admin_sess["token"]
        code, _ = self.call(
            "admin/users",
            {"username": "newdev", "name": "新开发", "roles": ["交付负责人"], "team": "数据产品组", "password": "TempPass-1"},
            token=admin_tok,
        )
        self.assertEqual(code, 200)
        _, dev_sess = self.login("newdev", "TempPass-1")
        dev_tok = dev_sess["token"]
        _, st = self.call("state", token=dev_tok)
        self.assertTrue(st["mustChangePassword"])

        # 修改密码后解除强制标识
        self.assertEqual(
            self.call("password", {"oldPassword": "TempPass-1", "newPassword": "RealPass-9"}, token=dev_tok)[0],
            200,
        )
        _, st2 = self.call("state", token=dev_tok)
        self.assertFalse(st2["mustChangePassword"])

    def test_handover_external_uploads_and_hot_backup(self):
        _, admin_sess = self.login(*DEMO_ACCOUNTS["admin"])
        admin_tok = admin_sess["token"]
        _, biz_sess = self.login(*DEMO_ACCOUNTS["su"])
        biz_tok = biz_sess["token"]

        # 1. 开启外置附件目录并测试上传读取
        self.assertEqual(
            self.call("admin/settings", {"externalUploads": True, "webhookEnabled": False}, token=admin_tok)[0],
            200,
        )
        png_b64 = base64.b64encode(b"external-disk-bytes").decode()
        code, req_res = self.call(
            "requests",
            {
                "title": "外置附件与转交测试",
                "project": "finance",
                "description": "测试盘存与转交",
                "files": [{"name": "外置.txt", "content": png_b64}],
            },
            token=biz_tok,
        )
        self.assertEqual(code, 200)
        rid = req_res["id"]

        _, st = self.call("state", token=biz_tok)
        fid = next(r for r in st["requests"] if r["id"] == rid)["attachments"][0]["id"]
        self.assertTrue((self.db_path.parent / "uploads" / fid).is_file())
        self.assertEqual(self.call(f"files/{fid}", token=biz_tok), (200, b"external-disk-bytes"))

        # 2. 陈思远接单并拆子任务给周予安/自己, 然后管理员将其工作批量转交给许清 (xu)
        _, chen_sess = self.login(*DEMO_ACCOUNTS["chen"])
        chen_tok = chen_sess["token"]
        _, st_chen = self.call("state", token=chen_tok)
        ver = next(r for r in st_chen["requests"] if r["id"] == rid)["version"]
        self.assertEqual(
            self.call(f"requests/{rid}", {"cmd": "take", "version": ver, "acceptance": "完成"}, token=chen_tok)[0],
            200,
        )

        # 统计陈思远待办数 > 0, 执行批量转交 chen -> xu
        _, ov = self.call("admin/overview", token=admin_tok)
        chen_row = next(u for u in ov["users"] if u["id"] == "chen")
        self.assertGreater(chen_row["pendingWorkCount"], 0)

        code, ho = self.call("admin/users/handover", {"fromUser": "chen", "toUser": "xu"}, token=admin_tok)
        self.assertEqual(code, 200, ho)
        self.assertGreater(ho["transferredRequests"], 0)

        # 3. 管理员执行在线热备份并下载
        code, bk = self.call("admin/backup", {}, token=admin_tok)
        self.assertEqual(code, 200, bk)
        bname = bk["name"]
        code, raw = self.call(f"admin/backup/{bname}", token=admin_tok)
        self.assertEqual(code, 200)
        self.assertTrue(raw.startswith(b"SQLite format 3\x00"))


if __name__ == "__main__":
    unittest.main()
