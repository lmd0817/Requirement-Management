# Flowdesk · Kubernetes 部署与恢复

面向已有 Kubernetes 的单组织内网。采用 [kubectl 内置 Kustomize](https://kubernetes.io/docs/tasks/manage-kubernetes-objects/kustomization/)。应用和数据库独立发布，附件、账号和会话均随 PostgreSQL 16 持久化。生产使用当前 React 构建，`prototype/` 仅用于设计评审，不进镜像。

| 场景 | 准备数据库 | 应用入口 |
| --- | --- | --- |
| 已有受运维管理的 PostgreSQL 16，推荐 | 独立库、业务角色和 CA，跳过集群内建库 | `deploy/k8s/external` |
| 内部试点、无现成数据库 | `kubectl -n flowdesk apply -k deploy`，含共用脚本和数据库资源 | `deploy/k8s/app` |
| 已有 Compose 或旧 SQLite | 先迁移到上述目标库，核对后再启动应用 | 按目标库二选一 |

两套应用清单名称相同，**每个命名空间只选一种**。不要递归套用整个 deploy 目录。`deploy/k8s/db` 仅为资源片段，完整数据库入口是 `deploy`。应用默认两个副本，集群内 PostgreSQL 为单实例，不可通过增大 StatefulSet 副本数实现高可用。

## 1. 发布准备

在仓库根目录使用 Linux Shell、kubectl、Docker、Python 3。先确认目标集群、权限、独立命名空间和镜像仓库。下例的镜像、主机和证书均需替换。请使用自己的发布目录和不可重复的版本号。没有访问目标集群或推送权限时只做本地渲染。

```sh
set -eu
kubectl config current-context
kubectl get storageclass
# 新命名空间只建一次
kubectl create namespace flowdesk
k() { kubectl -n flowdesk "$@"; }
# 如修改了正式前端，先在 frontend/ 用 pnpm install --frozen-lockfile 和 pnpm run build 生成 web_dist
IMAGE=registry.example.invalid/platform/flowdesk:1.0.0
# 将上行替换为本次实际仓库与版本，然后再继续
docker build -t "$IMAGE" .
docker push "$IMAGE"
```

在本次发布的配置副本中编辑 [app/kustomization.yaml](../deploy/k8s/app/kustomization.yaml) 的 `images.newName` 和 `newTag`，与刚推送的镜像一致。两种接入路径都继承该设置。私仓按集群方式预配拉取凭据，或在 Pod 的 `spec.imagePullSecrets` 引用已有 Secret。生产记录镜像摘要和渲染结果以便追溯。不要把口令、私钥或真实环境配置提交到仓库。

命名空间内需提供以下 Secret。优先用现有秘密管理系统同步。无此系统时可在受控运维机从文件创建，参数中不传口令。空库首次启动才会创建 `admin`，强制首次改密，已有用户时不会重置密码。保留这个挂载用于以后的重启。禁止发布管理员初始口令。

```sh
# 仅新环境生成，外部数据库需由 DBA 安全提供匹配的 db_password 文件
export FLOWDESK_SECRETS_DIR="$HOME/.flowdesk/k8s-production"
python3 scripts/init_secrets.py
keys=$FLOWDESK_SECRETS_DIR
db_password_file="$keys/db_password"
# 外部库在此改用 db_password_file=/secure/path/实际业务账号密码文件
k create secret generic flowdesk-db --from-file=db_password="$db_password_file"
k create secret generic flowdesk-admin --from-file=admin_password="$keys/admin_password"
```

## 2. 选择一种 PostgreSQL 接入方式

### A. 已有 PostgreSQL

由 DBA 创建 UTF-8 专用库，业务账号需拥有该库及 public 下建表、索引、迁移权限，无须超级用户或建库权限。数据库名、业务账号及密码需与部署配置一致。编辑 [external/kustomization.yaml](../deploy/k8s/external/kustomization.yaml) 的 `PGHOST`、`PGPORT`、`PGUSER`、`PGDATABASE`。主机名须匹配证书，`PGSSLMODE=verify-full`。先开通应用到数据库的网络访问及 DNS，再配置颁发服务端证书的 CA。

```sh
APP=deploy/k8s/external
k create configmap flowdesk-db-ca --from-file=ca.crt=/secure/path/db-ca.crt
```

备份、时间点恢复和异机容灾交由数据库平台执行，定期恢复到独立新库。切库按第 6 节操作。**不要**为此路径创建集群内 PostgreSQL 或其超级用户 Secret。

### B. 集群内单实例

两个独立 20 GiB RWO 卷用于数据库与备份。默认 StorageClass 需支持动态供给和 fsGroup 70 写入。创建前按容量和恢复副本调整 `volumeClaimTemplates`，确认快照、扩容和回收策略。检查 CNI 确实执行 [NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/)，仅同命名空间的应用标签可访问 5432，限制在该命名空间创建 Pod 和 exec 的权限。此路径默认集群内明文 TCP + SCRAM，要求链路加密时选 A 或先完成数据库 TLS 配置。

```sh
APP=deploy/k8s/app
k create secret generic flowdesk-postgres --from-file=postgres_password="$keys/postgres_password"
k apply --dry-run=server -k deploy
k apply -k deploy
k rollout status statefulset/flowdesk-postgres --timeout=12m
k get pvc
k exec flowdesk-postgres-0 -- psql -X -U flowdesk -d flowdesk -c 'SELECT current_user, current_database()'
```

首次初始化仅读取空数据目录。若初始化中断，检查日志、卷和账号状态，勿删除卷重试。长耗时崩溃恢复前调整 10 分钟启动探针预算。密码轮换须协调停写、数据库角色改密、Secret 更新及应用重启，仅改 Secret 不会改变已有库的密码。镜像使用 postgres:16-alpine 的 UID/GID 70，更换镜像前核对身份、数据格式及备份。

## 3. 有历史数据时先迁移

**新工作区直接去第 4 节。** 迁移时停旧入口和旧应用写入，保留原卷及可验证备份。目标应用暂不启动，防止空库被提前初始化。用脱敏副本演练，切换前核对单号、用户、基线、角色、附件数量与摘要。

**从 Compose PostgreSQL 迁到 B**。沿用[单机手册](部署与恢复.md)的源环境、项目名和原库名，不能套用新生成的目标秘密目录。在旧主机原配置下执行，准备一个仅本人可读写的空目录，将两个文件安全传到运维机。

```sh
docker compose stop app
archive=$(docker compose exec -T db sh /opt/flowdesk/backup.sh)
docker compose cp "db:/backups/$archive" ./
docker compose cp "db:/backups/$archive.sha256" ./
```

在目标运维机核对同一归档名 `archive` 和摘要，使用互不重复的文件名。以 `k cp "$archive" "flowdesk-postgres-0:/backups/$archive"` 和 `k cp "$archive.sha256" "flowdesk-postgres-0:/backups/$archive.sha256"` 传入两份文件。按第 6 节恢复到新库并修改 `PGDATABASE`。全新目标无旧 Pod 时跳过缩容。已有账号沿用原密码，旧会话失效。目标为 A 时请 DBA 校验摘要，在独立空库用业务账号运行 `pg_restore --exit-on-error --single-transaction --no-owner --no-acl`，执行 [restore.sh](../deploy/restore.sh) 末尾清理会话和通知的 SQL，再验收。

**从旧 SQLite 迁移**。使用[只读快照和附件要求](../README.md#从旧-sqlite-工作区迁移)。在授权运维机安装 requirements.txt。B 路径另开终端运行 `kubectl -n flowdesk port-forward pod/flowdesk-postgres-0 15432:5432`，以下变量只在导入子进程生效。A 路径使用实际 TLS 主机、端口、库名和用户名，另设 `PGSSLMODE=verify-full PGSSLROOTCERT=/secure/path/db-ca.crt`。

```sh
(
  unset DATABASE_URL
  export PGHOST=127.0.0.1 PGPORT=15432 PGDATABASE=flowdesk PGUSER=flowdesk
  export PGPASSWORD_FILE="$db_password_file" FLOWDESK_ADMIN_PASSWORD_FILE="$keys/admin_password"
  python3 -m flowdesk.import_sqlite /secure/snapshot/prototype.sqlite --uploads /secure/snapshot/uploads
)
```

导入失败时不要启动应用，先修复数据。成功后停止临时端口转发。核实停用账号及历史最大编号。生产镜像与备份内均不应带入旧 SQLite 文件。

## 4. 上线及入口

```sh
release=$(mktemp)
kubectl kustomize "$APP" > "$release"
# 核对镜像和数据库，任何未替换的占位符都应阻止发布
if grep -F '.example.invalid' "$release"; then exit 1; fi
k apply --dry-run=server -f "$release"
k apply -f "$release"
k rollout status deployment/flowdesk --timeout=10m
k get pods,svc,pdb
k port-forward service/flowdesk 8765:80
```

在另一终端检查 `curl -fsS http://127.0.0.1:8765/healthz` 和 `curl -fsS http://127.0.0.1:8765/readyz`，分别验证进程和数据库。新库用 admin 首次登录并改密，再创建人员和项目。验证两副本共享会话、附件和工作区。异常用 `k describe pod <名称>`、`k logs deployment/flowdesk --tail=80` 排查。应用启动迁移使用数据库事务锁，数据库需先可达。

默认只有 ClusterIP。外部访问复用组织的内网网关，也可编辑 [ingress.yaml](../deploy/k8s/ingress.yaml) 后另行 `k apply -f deploy/k8s/ingress.yaml`。先替换内部 IngressClass、两处域名和 TLS Secret，落实 HTTPS 强制跳转、来源限制和限流。域名根路径转发到服务 80，保留原始 Host 含非标准端口，避免来源校验失败。入口请求体至少允许 18,000,000 字节，建议 20 MiB。验证 HTTPS 登录、上传和权限后才开放用户流量。

## 5. 备份与演练

B 路径在 Pod 内运行脚本，**每次从当前 Deployment 对应配置获取真实库名**。调度时需校验当前发布稳定、避免与切库重叠。可由现有定时作业平台调用，设置失败告警、容量阈值、保留周期和加密异机复制。下例使用独立空目录，备份卷不能代替异机备份。

```sh
cfg=$(k get deploy flowdesk -o jsonpath='{.spec.template.spec.containers[0].envFrom[0].configMapRef.name}')
db=$(k get configmap "$cfg" -o jsonpath='{.data.PGDATABASE}')
test -n "$db"
archive=$(k exec flowdesk-postgres-0 -- env FLOWDESK_DB_NAME="$db" sh /opt/flowdesk/backup.sh)
umask 077
out=$(mktemp -d)
k cp "flowdesk-postgres-0:/backups/$archive" "$out/$archive"
k cp "flowdesk-postgres-0:/backups/$archive.sha256" "$out/$archive.sha256"
(cd "$out" && sha256sum -c "$archive.sha256")
```

## 6. 恢复、切换与回退

A 路径请 DBA **仅在已核对名称的独立恢复库上**完成以下事务，确保平台快照不会带回有效会话或触发真实通知，随后直接执行本节的核对与切换步骤。

```sql
BEGIN;
DELETE FROM sessions;
UPDATE settings SET value='false' WHERE key='webhook_enabled';
UPDATE settings SET value='' WHERE key='webhook_url';
COMMIT;
```

B 路径只接受可信同源归档和对应摘要。脚本新建库，拒绝覆盖已有库。恢复命令不会自动切换应用。

```sh
target="flowdesk_restore_$(date -u +%Y%m%d_%H%M%S)"
k exec flowdesk-postgres-0 -- sh /opt/flowdesk/restore.sh "$archive" "$target"
k exec flowdesk-postgres-0 -- psql -X -U flowdesk -d "$target" -v ON_ERROR_STOP=1 \
  -c 'SELECT count(*) AS sessions FROM sessions' \
  -c 'SELECT id, octet_length(data), encode(sha256(data), $$hex$$) FROM files ORDER BY id'
```

1. 核对恢复库会话为零、通知关闭、人员、单据和附件无误。失败则停止切换。原始 `flowdesk` 库须保留供数据库就绪检查。
2. 切换和不兼容升级前关闭用户入口，暂停 GitOps 自动同步、自动伸缩、外部写入与备份调度。保留源配置与版本。已运行的目标应用要执行以下两步，确认没有旧 Pod，最后备份原库并对账恢复点后的增量。禁止让两个版本跨库同时写入。

```sh
k scale deploy/flowdesk --replicas=0
k wait --for=delete pod -l app.kubernetes.io/name=flowdesk --timeout=120s
k get pods -l app.kubernetes.io/name=flowdesk
```

3. 在所选应用配置中持久更改 `PGDATABASE` 和所需连接信息，核对发布系统使用同一份配置。按第 4 节重新渲染、发布并检查。验证原会话失效、重新登录、单据与附件、恢复点后密码和停用变更。重新确认通知地址。同步备份库名并验证一次新备份后才恢复调度和入口。
4. 同一数据库且新旧版本兼容时可正常滚动更新。变更前保留可恢复备份。旧镜像不接受更新的迁移历史，`rollout undo` 不能撤销数据库迁移。回退时先停写，核对切换后数据。如有新增写入，先保全并对账，必要时升级修复或将升级前备份恢复到独立新库，避免丢失数据。切勿删除 PVC、旧库或原部署的持久卷。

## 7. 验证边界

`python3 -m unittest discover -s tests -p 'test_kubernetes.py' -v` 使用 kubectl 和 PyYAML 离线检查配置。现场另需验证存储故障恢复、网络策略拦截、Ingress 与证书、备份告警和峰值容量。连接按请求创建，副本、滚动更新额外副本和上传并发都会增加数据库连接及内存压力。以实际负载确定资源限制与数据库连接预算。
