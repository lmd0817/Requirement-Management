"""所有通知响应均在进程内模拟，不向外部发送。"""
import unittest
from unittest.mock import patch

from flowdesk import notifications
from flowdesk.domain.records import Problem


class ReceiptTest(unittest.TestCase):
    @patch("flowdesk.notifications.urlopen")
    def test_acknowledgement_is_separate_from_http_success(self, post):
        url = "https://example.invalid/token"
        response = post.return_value.__enter__.return_value
        response.status = 200
        for body, accepted in [(b'{"errcode":0}', True), (b'{"code":"0"}', True),
                               (b'{"StatusCode":0}', True), (b'{}', False), (b'ok', False)]:
            response.read.return_value = body
            self.assertEqual(notifications.test_webhook_connection(url)["acknowledged"], accepted)
        response.read.return_value = b'{"code":0,"errcode":12,"msg":"secret"}'
        with self.assertRaisesRegex(Problem, "拒绝") as failed:
            notifications.test_webhook_connection(url)
        self.assertNotIn("secret", str(failed.exception))
        post.side_effect = TimeoutError
        with self.assertRaisesRegex(Problem, "未知"):
            notifications.test_webhook_connection(url)
