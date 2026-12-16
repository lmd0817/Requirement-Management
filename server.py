"""Flowdesk 生产启动器。数据库仅通过 PostgreSQL 连接配置提供。"""

import argparse


def main():
    import uvicorn

    parser = argparse.ArgumentParser(description="启动 Flowdesk PostgreSQL 服务")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    uvicorn.run("flowdesk.api:app", host=args.host, port=args.port, server_header=False,
                limit_concurrency=80, timeout_keep_alive=5)


if __name__ == "__main__":
    main()
