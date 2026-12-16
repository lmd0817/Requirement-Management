"""生成当前工作区专用的随机秘密文件，重复执行不改动已有内容。"""

import os
import secrets
from pathlib import Path


def main():
    root = Path(os.environ.get("FLOWDESK_SECRETS_DIR", "secrets"))
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    if root.is_symlink() or not root.is_dir():
        raise SystemExit("请使用独立的普通秘密目录")
    if os.name == "posix":
        if root.stat().st_uid != os.getuid() or root.stat().st_mode & 0o077:
            raise SystemExit("秘密目录只能由当前用户访问，请核对所有者与 0700 权限")
    for name in ("postgres_password", "db_password", "admin_password"):
        path = root / name
        if path.is_symlink():
            raise SystemExit(f"无法使用符号链接 {name}")
        try:
            with path.open("x", encoding="utf-8", newline="\n") as stream:
                stream.write(secrets.token_urlsafe(32) + "\n")
        except FileExistsError:
            if not path.is_file() or not path.stat().st_size:
                raise SystemExit(f"请检查已存在的秘密文件 {name}")
            continue
        # 文件单独只读挂载给不同 UID 的服务，宿主机依赖上层私有目录保护。
        if os.name == "posix":
            path.chmod(0o444)
        print(f"已生成 {path}")


if __name__ == "__main__":
    main()
