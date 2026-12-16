# Flowdesk 需求管理平台

面向单个组织的业务提交、开发交付与项目管理工作区。系统管理员负责账号、项目与运维设置。业务流程见[三角色流程与交付约定](docs/三角色流程与交付约定.md)。

主部署方式为 **Kubernetes + PostgreSQL 16**。React、TypeScript 和 Vite 构建前端，FastAPI、Uvicorn 和 psycopg 提供应用服务。所有业务数据、会话和附件存入 PostgreSQL。应用默认运行两个副本，优先接入现有受管数据库。Compose 保留给本地开发、回归及旧环境迁移。

## Kubernetes 上线

先阅读 [Kubernetes 部署、迁移与恢复手册](docs/Kubernetes部署.md)。使用 kubectl 自带的 Kustomize。清单不包含真实口令、镜像仓库地址和域名。下列命令仅本地预览。

```sh
kubectl kustomize deploy/k8s/external  # 接入已有 PostgreSQL，含 CA 校验
kubectl kustomize deploy              # 可选的集群内单实例数据库及备份脚本
kubectl kustomize deploy/k8s/app      # 连接上述集群内数据库的应用
```

先准备镜像、命名空间、Secret 和数据库，完成历史数据迁移后再启动应用。两条应用路径选其一。默认仅 ClusterIP，按集群入口配置内网 TLS。验收时先验证登录、跨副本协同、附件和新库恢复。

- [第一阶段产品化改造计划与验收目标](docs/产品化改造计划.md)
- [本地 Compose 运维及旧环境恢复](docs/部署与恢复.md)

## 本地 Compose 快速启动

需要 Docker Engine、支持 `--wait` 的 Docker Compose 和 Python 3。建议使用干净的部署目录。仓库包含已构建的 `web_dist/`。修改前端源码后，请使用 Node.js 22 或 24 及 pnpm 10 重新构建。

在项目根目录运行。下面这组命令仅适用于**全新工作区**。有旧库时先看下一节，应用首次启动会创建管理员，此后导入工具将拒绝覆盖。

```sh
python scripts/init_secrets.py
docker compose config --quiet
docker compose up -d --build --wait
docker compose ps
```

打开 [本机工作台](http://127.0.0.1:8765/)。初始账号为 `admin`，通过受控方式从默认的 `secrets/admin_password` 文件取得随机初始密码。首次登录必须改密。数据库容器不发布宿主机端口。不要公开此目录，勿将密码写入仓库或聊天。

1. 由管理员创建业务提交人、交付负责人和项目负责人。可按实际分工兼任。先确定接收团队名称，并保持人员与项目设置一致。
2. 新建项目，选择已启用的项目负责人和默认开发负责人。让各账号分别登录，在同一张单上完成提交、指派排期、开发、交付和验收。
3. 供多人使用前，在宿主机配置 [Nginx HTTPS](deploy/nginx.conf.example)、内网域名、访问限制、备份调度与监控。按[部署手册](docs/部署与恢复.md)演练恢复。仅启动容器时，端口仍限本机。
4. 日常停止使用 `docker compose stop`，继续使用 `docker compose start`。更新前先备份，再执行 `docker compose up -d --build --wait`。保持项目名、秘密目录和持久卷一致。不要删除数据卷。

## 从旧 SQLite 工作区迁移

以下命令用于 Compose 演练。目标为 Kubernetes 时按[集群迁移流程](docs/Kubernetes部署.md)操作。

目标是独立的**空 PostgreSQL 库**。导入工具只读旧版 v3 快照，保留历史编号、角色、项目、单据、基线、变更、讨论和附件，不自动读取仓库的 `data/`。测试时使用脱敏副本。先演练并核对数据量，再安排正式停写窗口。

1. 停止旧版所有写入和预览服务，使用完整 SQLite 备份及同一时点的 `uploads/` 目录。不要从运行中的 WAL 数据库单拷主文件。可用旧版热备份或迁移辅助命令 `python scripts/backup.py --db /path/to/prototype.sqlite --out /new/empty/backup-dir` 取得快照。该命令只适用于旧库，默认会清理输出目录中超过 14 份的同名模式旧备份，应使用新的空目录。
2. 单独准备只读源目录，例如 `/srv/flowdesk-import`，内含已完成的快照 `prototype.sqlite` 和对应的 `uploads/`。即使后来关闭外置附件，历史文件仍可能在目录内。仅授予执行导入的容器用户 UID 10001 所需的读取和目录遍历权限。旧库缺文件、含零字节附件、引用断裂或快照旁有未合并日志时会拒绝导入，需先核对源数据。
3. 按下面的 Linux 示例执行。此时只启动数据库，不启动应用。若已有 PostgreSQL 工作区，请使用独立的新环境，保留原有库和卷。

```sh
python3 scripts/init_secrets.py
docker compose build app
docker compose up -d --wait db
docker compose run --rm --no-deps -v /srv/flowdesk-import:/legacy:ro app \
  python -m flowdesk.import_sqlite /legacy/prototype.sqlite --uploads /legacy/uploads
```

4. 导入会从现存单据、关联记录与基线推算编号。若过去删除过较大的编号，在导入命令末尾追加 `--request-floor N --baseline-floor M`，分别填历史最高已用数字部分。核对工具输出的用户、停用账号、项目、需求、基线、附件和编号上限。任一步失败时目标事务回滚。导入成功后执行 `docker compose up -d --wait app`。
5. 管理员使用新秘密文件中的初始密码登录并改密。原会话、原 Webhook 地址和外置上传开关不会迁入。沿用公开演示口令的其他预设账号会被停用，原校验值失效。逐人核实身份后重新设置初始密码、启用并交接未完成任务。检查项目负责人、成员可见范围和历史附件摘要，验证备份后才开放入口。
6. 切换前保留旧应用和只读快照。若新环境尚未接受写入，可停止新服务并恢复原入口。新环境已有写入时先停写、备份和核对差异，避免直接切回旧快照造成数据损失。

## 代码结构与关键约定

| 路径 | 职责 |
| --- | --- |
| `server.py`、`flowdesk/api.py` | 生产启动、HTTP、静态文件、健康检查与统一错误处理 |
| `flowdesk/service.py`、`queries.py`、`commands.py` | 请求事务、工作区快照、提交、变更、基线与交付 |
| `flowdesk/domain/` | 状态机、动作权限、数据可见范围、单据与快照，不引用演示目录 |
| `flowdesk/security.py`、`admin.py`、`directory.py` | 登录与会话、管理员操作、目录和设置 |
| `flowdesk/database.py`、`migrations/`、`repository.py` | PostgreSQL 连接、迁移校验、查询与并发控制。已应用的 SQL 迁移不可改写，升级时新增顺序编号的脚本 |
| `flowdesk/files.py`、`notifications.py` | 附件事务与授权、提交后通知。通知为尽力投递，不保证送达 |
| `flowdesk/import_sqlite.py`、`demo.py`、`legacy.py` | 只读导入、旧账号核对、演示数据和隔离测试夹具。生产镜像不包含 SQLite 测试服务器 |
| `frontend/src/`、`web_dist/` | React 源码与生产构建产物。旧 `web/` 仅作历史参考，不再作为生产回退 |
| `deploy/k8s/`、`deploy/kustomization.yaml` | Kubernetes 应用、数据库、可选入口与外部数据库配置 |
| `compose.yaml`、`deploy/*.sh`、`scripts/` | 本地开发、数据库初始化、归档与恢复、初始秘密生成 |

- `GET /api/state?since=N` 先验证会话，版本未变化时仅返回版本与标识。变化时按记录权限刷新。当前仍按工作区返回全部可见记录，分页主要在前端完成。大规模使用前需以目标数据量复测。
- 新建需求可传 `clientRequestId`。同一用户对相同请求重试复用单号，键相同但内容不同会返回 409。修改需求使用 `version`，范围基线使用 `scopeVersion`。用户与项目编辑、停用、重置密码、删除及运维配置保存需使用最新版本。转交并停用使用单次事务。
- 生产禁止级联删除非空项目。管理员不因管理员身份自动获得单据阅读权限。业务账号可见提交所需的项目与人员目录，交付角色按团队和参与关系授权。若有跨组织隔离或严格按项目成员授权要求，需先补齐相关策略。
- 附件单个最多 2 MiB，每次最多 8 个、总量最多 12 MiB。备份和恢复使用 PostgreSQL 运维工具，应用不提供整库下载。请按[运维手册](docs/部署与恢复.md)定期执行。

## 开发与验证

集群通过 Secret 挂载数据库口令及首次管理员文件。本地独立开发可先用 Python 3.11 安装 `requirements.txt`，为专用开发库设置 `DATABASE_URL` 和 `FLOWDESK_ADMIN_PASSWORD_FILE`，再执行 `python server.py`。不要将开发指向业务库。

```sh
(cd frontend && pnpm install --frozen-lockfile && pnpm run build)
python -m unittest discover -s tests -v
```

- 普通回归使用临时 SQLite 夹具验证共享业务流程。指定 `FLOWDESK_TEST_DSN` 与 `FLOWDESK_IMPORT_TEST_DSN` 后还会运行 PostgreSQL 事务与迁移集成测试。仅为测试使用独立可创建 schema 的数据库，未配置时明确跳过。
- 在测试环境安装 Python Playwright 和 Chromium。执行 `python tests/verify_modern_ui.py` 验证演示工作台。执行 `python tests/verify_production.py` 会创建随机命名的临时 Compose 工程，完成生产登录、多人交付与恢复测试后移除该临时工程和其测试卷。此脚本需要本机 Docker 与可用的前端构建产物。
- 安装 PyYAML 并提供 kubectl 可运行离线清单回归。正式切换前还需在目标集群验证真实 TLS、网络策略、异机加密备份与恢复时长、通知目标、峰值负载及员工验收。
