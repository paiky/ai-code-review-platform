# 开发、部署与验证操作手册

> 本文承接原 README 中的本地环境、后端配置、启动、数据库迁移、Docker 部署和验证步骤。项目入口与最短启动方式见 `README.md`；环境和工具异常先在 `docs/11-agent-environment-pitfalls.md` 中按关键词检索。

## 一、环境要求

- Python 3.12+
- 新部署和生产多 Worker 使用 MySQL 8.0+。既有 MySQL 5.7 兼容及串行领取见 [Worker 部署](#七服务器侧只读-agent-review)。
- 前端 Node.js `^20.19.0 || >=22.12.0`，以 Vite 锁定依赖为准。
- Windows 本地开发使用 PowerShell 和仓库 `scripts/` 脚本
- Docker 部署需要 Docker Engine 和 Docker Compose plugin

当前主后端是 `backend-python/`，前端是 `frontend/`。`backend/` Java 后端仅作历史参考，默认不启动、不测试。

仓库 Windows 自动化脚本统一使用 `.ps1`，不再维护 `.cmd` 转发层。以下示例使用 PowerShell 直接调用语法；若本机执行策略禁止直接运行脚本，使用
`powershell.exe -NoProfile -ExecutionPolicy Bypass -File <脚本路径> <参数>`，无需永久修改系统执行策略。

## 二、本地配置

后端读取环境变量；仓库脚本还会自动加载 `.local/gitlab.env`。可从示例开始：

```powershell
New-Item -ItemType Directory -Force .local
Copy-Item examples/gitlab.env.example .local/gitlab.env
```

本地优先配置 SQLAlchemy 连接串：

```powershell
$env:DATABASE_URL="mysql+pymysql://root:root@localhost:3306/ai_code_review?charset=utf8mb4"
```

未设置 `DATABASE_URL` 时，后端兼容 `MYSQL_URL`、`MYSQL_USERNAME` 和 `MYSQL_PASSWORD`。

### 核心变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | 空 | SQLAlchemy MySQL 连接串，优先级最高 |
| `MYSQL_URL` | `jdbc:mysql://localhost:3306/ai_code_review?...` | 兼容 JDBC 连接配置 |
| `MYSQL_USERNAME` | `root` | MySQL 用户 |
| `MYSQL_PASSWORD` | `root` | MySQL 密码 |
| `SERVER_PORT` | `8090` | Python 后端监听端口 |
| `PLATFORM_BASE_URL` | `http://localhost:5173` | 钉钉详情链接等外部访问地址 |
| `GITLAB_API_ENABLED` | `false` | 是否通过 GitLab API 补拉 diff |
| `GITLAB_BASE_URL` | 空 | GitLab 可访问 base URL |
| `GITLAB_TOKEN` | 空 | 具备项目读取权限的 access token |
| `GITLAB_DIFF_PER_PAGE` | `100` | MR diff 分页大小 |
| `LOCAL_REPO_CONTEXT_ENABLED` | `false` | 是否启用本地仓库上下文 |
| `LOCAL_REPO_WORKSPACE_ROOT` | `.local/review-workspaces` | mirror / worktree 根目录 |
| `LOCAL_REPO_MAX_FETCH_SECONDS` | `120` | Git clone / fetch / worktree 超时 |
| `LOCAL_REPO_CLEANUP_ENABLED` | `true` | 是否执行 best-effort workspace 清理 |
| `LOCAL_REPO_WORKTREE_RETENTION_HOURS` | `24` | task worktree 保留时间 |
| `LOCAL_REPO_MIRROR_RETENTION_DAYS` | `30` | 项目 mirror 保留时间 |
| `CODE_QUALITY_REVIEW_ENABLED` | `true` | 平台 AI Review 初始化值，后续以数据库设置为准。引擎开关在「全局设置」维护。 |
| `CODE_QUALITY_REVIEW_PROVIDER` | `DEEPSEEK` | 默认 Provider 初始化值 |
| `CODE_QUALITY_REVIEW_PROXY` | 空 | 修复补丁、修复预览和 Provider 连接测试使用的 HTTP 代理；不影响 GitLab、钉钉和数据库 |
| `OPENAI_API_KEY` | 空 | OpenAI 初始化 Key |
| `OPENAI_RESPONSES_URL` | `https://api.openai.com/v1/responses` | OpenAI Responses API |
| `OPENAI_CODE_REVIEW_MODEL` | `gpt-5.4` | OpenAI 模型 |
| `ANTHROPIC_API_KEY` | 空 | Anthropic 初始化 Key |
| `ANTHROPIC_MESSAGES_URL` | `https://api.anthropic.com/v1/messages` | Anthropic Messages API |
| `ANTHROPIC_CODE_REVIEW_MODEL` | `claude-sonnet-4-5` | Anthropic 模型 |
| `DEEPSEEK_API_KEY` | 空 | DeepSeek 初始化 Key |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | DeepSeek base URL |
| `DEEPSEEK_CODE_REVIEW_MODEL` | `deepseek-v4-pro` | DeepSeek 模型 |
| `XIAOMIMO_API_KEY` | 空 | XiaoMIMO 初始化 Key |
| `XIAOMIMO_BASE_URL` | `https://api.xiaomimimo.com/v1` | XiaoMIMO base URL |
| `XIAOMIMO_CODE_REVIEW_MODEL` | `mimo-v2.5-pro` | XiaoMIMO 模型 |
| `GLM_API_KEY` | 空 | GLM 初始化 Key |
| `GLM_BASE_URL` | `https://open.bigmodel.cn/api/paas/v4` | GLM base URL |
| `GLM_CODE_REVIEW_MODEL` | `glm-5.1` | GLM 模型 |

Provider URL、模型、Key 和超时建议在前端“设置”页维护。真实 Key 不得提交到仓库、文档、测试快照或日志。

## 三、本地启动

### 1. 创建数据库

```sql
CREATE DATABASE ai_code_review
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

### 2. 准备 Python 环境

```powershell
python -m venv backend-python\.venv
Push-Location backend-python
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
Pop-Location
```

### 3. 初始化数据库

```powershell
.\scripts\run-backend.ps1 migrate
```

### 4. 启动后端

```powershell
.\scripts\run-backend.ps1 dev
```

默认地址为 `http://localhost:8090`。临时修改端口：

```powershell
.\scripts\run-backend.ps1 dev --port 9090
```

健康检查：

```powershell
curl http://localhost:8090/api/health
curl http://localhost:8090/actuator/health
```

### 5. 启动前端

```powershell
.\scripts\run-frontend.ps1
```

前端默认访问 `http://localhost:5173`，Vite `/api` 默认代理到 `http://localhost:8090`。需要连接其他后端时设置 `VITE_API_PROXY_TARGET`。首次运行脚本会安装依赖。

## 四、数据库迁移

应用当前运行环境的迁移入口：

```powershell
.\scripts\run-backend.ps1 migrate
```

- Python 迁移实现位于 `backend-python/app/migrate.py`。
- 历史 bootstrap SQL 位于 `backend-python/migrations/bootstrap_sql/`。
- 空数据库会按版本顺序初始化历史表和内置数据，并在 `schema_migrations` 登记 version/checksum。
- 已存在核心表但尚无迁移账本的数据库不会重放历史 SQL；必须先通过 schema baseline 校验并显式登记 V1～V47。
- 已登记数据库只执行待应用版本；已执行文件的 checksum 变化、版本重复或历史 schema 不完整时拒绝继续。
- Docker backend 启动时会先运行 `python -m app.migrate`；普通迁移自动执行，标记为破坏性的迁移默认延后并保持 pending。
- 回滚应用镜像不会自动回滚 schema；迁移应优先新增表或列，避免在可回滚窗口删除、重命名旧字段。

迁移后至少检查健康接口和任务列表接口；涉及共享模型或数据库兼容时运行全量 Python 测试。

### 本地库与测试线库目标隔离

本地与测试线连接分别保存在 Git 已忽略的文件中：

```text
.local/database.local.env
.local/database.test.env
```

`database.local.env` 只供本地 Backend 和本地迁移使用；`database.test.env` 保留原测试线 JDBC/SQLAlchemy URL，
不得被本地 Backend 自动加载。可填写 `DATABASE_URL`，或填写 `MYSQL_URL + MYSQL_USERNAME + MYSQL_PASSWORD`；
`DATABASE_URL` 非空时优先。真实连接串和密码不得出现在命令参数、Git、文档或终端输出中。

执行 `run-backend.ps1 dev` 或其 `migrate` 动作时，启动脚本先读取通用的
`.local/gitlab.env`，再读取并校验 `database.local.env`，因此本地数据库变量固定覆盖通用文件或父进程中的同名变量。
`database.local.env` 存在时必须声明 `DATABASE_TARGET=LOCAL` 并提供完整连接信息；启动脚本不会读取
`database.test.env`。修改数据库目标后必须停止并重新启动 Backend，Uvicorn reload 不会重新执行 PowerShell 启动脚本。

双目标迁移工具：

```powershell
# 只解析目标、检查本地/测试线不是同一个 schema，并查看迁移状态
.\scripts\run-database-migration.ps1 status local
.\scripts\run-database-migration.ps1 status test

# 只展示计划，不执行 DDL/DML
.\scripts\run-database-migration.ps1 dry-run local

# 历史库首次接入账本；只有 schema 满足 V1～V47 基线才能登记
.\scripts\run-database-migration.ps1 baseline local

# 应用待执行版本并校验
.\scripts\run-database-migration.ps1 apply local
.\scripts\run-database-migration.ps1 verify local
```

测试线的 `baseline` 和 `apply` 额外要求显式确认参数，并且仍需遵守变更前备份和用户授权：

```powershell
.\scripts\run-database-migration.ps1 baseline test -ConfirmTest
.\scripts\run-database-migration.ps1 apply test -ConfirmTest
```

每次 schema 或登记数据变更使用同一迁移文件，顺序固定为“本地 dry-run/apply/verify → 测试与备份 → 测试线
dry-run/apply/verify → 比对 version/checksum”。这不是业务数据双向同步；任务、Worker、队列和运行状态不得自动在
两套数据库间复制。测试线到本地的一次性脱敏数据迁移属于 `docs/53` 阶段三 B，必须在用户配置变量并再次确认后执行。

### 项目组最终清理的两段式远程迁移

阶段六将远程升级拆为两个数据库停止点：

- V55 只收敛 `projects.target_type` 与唯一启用项目端配置。唯一人工配置优先；不可唯一判断时拒绝迁移并输出项目 ID；
- V56 删除项目组表和兼容字段，属于不可由镜像回滚恢复的破坏性迁移，必须显式传入 `--allow-destructive`。

加载新镜像但尚未启动新 Backend 时，先执行只读检查：

```bash
docker compose run --rm backend python -m app.migrate dry-run
```

确认输出没有项目端类型阻断项并完成数据库备份后，执行 V55；命令会自动延后 V56：

```bash
docker compose run --rm backend python -m app.migrate apply
docker compose up -d backend frontend
```

此时先验收项目列表端类型、Profile 和路径配置。以下命令放行该镜像中的所有待执行破坏性迁移。若本窗口只批准 V56，应使用包含 V56 且最高迁移版本低于 V73 的对应镜像。验收通过并进入最终维护窗口后，再停止业务容器并显式执行 V56：

```bash
docker compose stop frontend agent-worker backend
docker compose run --rm backend python -m app.migrate apply --allow-destructive
docker compose run --rm backend python -m app.migrate verify
docker compose up -d
docker compose ps
docker compose logs --tail=100 backend
```

V56 执行前必须确认 `.env` 中的 `DATABASE_URL` 指向目标远程库，并保留可恢复的 MySQL 备份。命令输出和工单中不得粘贴数据库密码或完整连接串。

### Standard Review 退役的 V73 迁移

1. **应用切换**。先按 [82 号方案](82-standard-review-retirement-plan.md#阶段二--停止-standard-写入打通-agent-的完整终态)复查并排空旧审查作业，退出所有旧写进程。在 V72 库部署阶段四应用，默认启动迁移输出 `current=V72 pending=V73`。先验收设置、历史任务详情和一条新 Agent 审查。此时仍可在 V72 上回退应用。
2. **备份与执行**。在已授权的 DDL 窗口暂停写入，记录设置表各行的 `id, standard_review_enabled`，保存一致的 V72 完整备份并确认可恢复。用下列命令核对待执行版本为 V73，再执行并核验。Windows 指定目标库的等价命令为 `.\scripts\run-database-migration.ps1 apply local -AllowDestructive`；测试线使用 `apply test -ConfirmTest -AllowDestructive`。

   ```bash
   docker compose run --rm backend python -m app.migrate dry-run
   docker compose run --rm backend python -m app.migrate apply --allow-destructive
   docker compose run --rm backend python -m app.migrate verify
   ```

3. **读回与恢复服务**。预期账本为 `current=V73 pending=none`。用 `SHOW COLUMNS FROM code_quality_review_settings LIKE 'standard_review_enabled'` 确认返回空集；查询 `information_schema.columns` 确认结果表两列引擎默认值均为 `UNKNOWN`。重启新版后用原任务 ID 和 `reviewKey` 核对一条历史记录，恢复流量并观察 Agent 完成率、失败原因和排队时间。DDL 已提交但未登记时，核对实际列状态后可原命令重跑。
4. **回退**。V73 后切回阶段三镜像需要 V72 的 schema 和账本。仍在停写窗口内时，将完整备份恢复至独立库，用旧版迁移器 `verify`，核对开关原值、结果列默认值和历史详情，再切换连接及应用。若已恢复写流量，先保全并核对切换后的新增任务、回调和配置；回退方案须覆盖这些增量，避免直接覆盖活动库。

### 历史库 baseline 前的索引修复

历史库 baseline 前若缺少 V1～V47 的命名索引，使用 reconcile 工具先做只读计划：

```powershell
.\scripts\run-database-baseline-reconcile.ps1 plan local
.\scripts\run-database-baseline-reconcile.ps1 plan test
```

计划会输出表/索引名、唯一性、估算行数、数据/索引字节和唯一索引重复状态，不读取或输出业务行值。实际增加索引是
写操作，本地要求 `-ConfirmWrite`，测试线同时要求 `-ConfirmWrite -ConfirmTest`：

```powershell
.\scripts\run-database-baseline-reconcile.ps1 apply local -ConfirmWrite
.\scripts\run-database-baseline-reconcile.ps1 apply test -ConfirmWrite -ConfirmTest
```

索引 DDL 固定使用 `ALGORITHM=INPLACE, LOCK=NONE`；任一缺失唯一索引存在重复数据时整次 apply 在首条 DDL 前拒绝。
测试线仍必须另行确认备份和变更窗口。

测试线数据单向复制到空本地库：

```powershell
# 只读检查客户端、源库容量和本地表数量
.\scripts\run-database-data-copy.ps1 plan

# 写入本地；读取测试线，不修改测试线
.\scripts\run-database-data-copy.ps1 apply -ConfirmCopy -ConfirmSourceData
```

复制工具要求本地库表数量为 `0`，使用 `mysqldump --single-transaction` 流式传给本地 `mysql` 客户端，不生成持久化
dump 文件；连接凭据只写入执行期临时 client option 文件，命令参数和日志不包含密码，结束后立即删除。导入成功后在
本地事务中执行安全清理：

- 清空修复 Provider Key、Agent 双 Key、Webhook、Worker 注册和 Scheduler Job；
- 关闭 Agent Review、普通 AI Review、钉钉通知、项目自动触发和自动修复预览；
- 清除通知目标/响应、Worker 心跳和配置测试状态；
- 把未完成 Agent Run 标记为本地迁移取消，保留已完成任务、Review 结果和进度用于复现；
- Review/source 历史会复制到本地，因此 apply 额外要求 `-ConfirmSourceData`，本地机器仍须满足源码数据授权。

当前推荐写入顺序是“流式复制到空本地库 → 本地索引 reconcile → 本地 baseline/verify → 切换本地 Backend 并验证 →
测试线备份与窗口确认 → 测试线索引 reconcile → 测试线 baseline/verify”。任何一步失败都停止，不自动推进下一目标。

## 五、Docker 部署

### 1. 部署结构

`deploy/docker-compose.yml` 的默认拓扑：

```text
宿主机 :${PUBLIC_HTTP_PORT}
  -> frontend Nginx :80
  -> React 静态页面
  -> /api 反向代理到 backend:${BACKEND_PORT}
backend Python FastAPI，仅在 Docker 网络内访问
外部 MySQL；可通过 local-mysql profile 启动内置 MySQL
```

### 2. 首次部署

```bash
git clone <repo-url> ai-code-review-platform
cd ai-code-review-platform/deploy
cp .env.example .env
```

至少配置：

```text
PUBLIC_HTTP_PORT=8090
PLATFORM_BASE_URL=http://你的域名或服务器IP:8090
DATABASE_URL=mysql+pymysql://ai_review:强密码@数据库地址:3306/ai_code_review?charset=utf8mb4
```

`PUBLIC_HTTP_PORT` 是浏览器和 GitLab webhook 的对外端口；`PLATFORM_BASE_URL` 用于生成钉钉详情链接等外链。二者通常应指向同一用户可访问地址。`BACKEND_PORT` 仅为容器内部端口。

按需配置：

```text
GITLAB_API_ENABLED=true
GITLAB_BASE_URL=https://你的GitLab地址
GITLAB_TOKEN=具备read_repository权限的token
LOCAL_REPO_CONTEXT_ENABLED=true
LOCAL_REPO_WORKSPACE_ROOT=/app/.local/review-workspaces
LOCAL_REPO_WORKSPACE_HOST_DIR=./review-workspaces
LOCAL_REPO_WORKTREE_RETENTION_HOURS=72
LOCAL_REPO_MIRROR_RETENTION_DAYS=180
CODE_QUALITY_REVIEW_ENABLED=true
```

模型 Key 可通过部署环境完成首次初始化，之后在「AI Review 配置」维护。钉钉 webhook 在「项目 / 端类型配置 → 钉钉机器人库」录入，再在「项目配置」关联机器人。

启用内置 MySQL：

```text
COMPOSE_PROFILES=local-mysql
MYSQL_ROOT_PASSWORD=强密码
MYSQL_DATABASE=ai_code_review
MYSQL_USERNAME=ai_review
MYSQL_PASSWORD=强密码
DATABASE_URL=mysql+pymysql://ai_review:强密码@mysql:3306/ai_code_review?charset=utf8mb4
```

启动和检查：

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f backend
docker compose logs -f frontend
curl http://127.0.0.1:8090/actuator/health
curl http://127.0.0.1:8090/api/health
```

GitLab webhook 地址：

```text
http://你的域名或服务器IP:${PUBLIC_HTTP_PORT}/api/webhooks/gitlab/merge-request
```

HTTPS 应在宿主机 Nginx、Caddy 或负载均衡终止 TLS，再转发到 `PUBLIC_HTTP_PORT`。前端容器对 `/api/` 的 JSON 响应启用 gzip。外层反代需转发客户端的 `Accept-Encoding`，或在外层提供等效压缩。部署后可用 `curl --compressed -D - -o /dev/null` 请求大任务的进度接口，核对 `Content-Encoding: gzip`。

### 3. 本地仓库上下文

启用后，宿主机 `LOCAL_REPO_WORKSPACE_HOST_DIR` 挂载到 backend 容器中的 `LOCAL_REPO_WORKSPACE_ROOT`，持久化项目 mirror 和 task worktree。生产建议 worktree 至少保留 72 小时、mirror 至少保留 180 天。

GitLab token 需要 `read_repository` 权限。若出现 `LOCAL_REPO_PREPARE_FAILED` 且 `failurePhase=CLONE`，检查：

- `GITLAB_BASE_URL` 是否从容器和宿主机可访问。
- 项目 `repositoryUrl` 是否仍使用 webhook payload 中的内网 hostname。
- 企业自签名 CA 是否已加入镜像信任链。
- volume 映射和目录权限是否正确。

不要通过关闭 SSL 校验绕过证书问题。更完整的环境排障见 `docs/11-agent-environment-pitfalls.md`。

### 4. 升级

```bash
git pull
cd deploy
docker compose up -d --build
```

升级后检查 backend 日志、健康接口、前端页面和一个最小 webhook 样本。

## 六、本地打包并上传服务器

### 从 Windows 一键升级已有部署

#### 图形部署窗口

运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy-console.ps1`。本机双击入口也可指向这个脚本。左侧核对连接、指纹、目标根目录和副本数，右侧查看检测结果和执行日志。「仅检测环境」读取挂载、容量、容器标签和运行配置；「开始打包部署」会重新检测，再构建和上传。

在另一台 Windows 电脑上使用时，可复制部署窗口离线 ZIP。制包电脑在仓库根目录执行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\package-deploy-console.ps1`，成品在 `.local/docker-deploy/`。包内包含当前架构的 Node.js 和 ssh2 依赖。目标电脑解压 ZIP，双击 `Start-Deploy.cmd`，选择要构建的审查平台源码根目录（含 `scripts/package-docker-deploy.ps1`）。选择同版本的完整工作区，并准备 Linux Docker Engine、SSH 私钥及可信主机指纹。界面中的 ssh2 目录可留空。离线包解决窗口运行依赖；构建应用镜像所需的基础镜像和软件包仍受 Docker 构建环境影响。

窗口根据同一 SSH 目标的 Compose 实例和真实挂载识别来源。多个候选时填写旧部署根目录；原容器已删除时也可手动指定旧目录。只有显式选择全新安装才允许从空环境启动。首次安装使用已建立的外部 MySQL 数据库，填写数据库连接，工具生成独立的 Worker Token 和加密密钥。服务启动时沿用 Backend 自带的迁移流程。

迁移会在新目录准备运行文件，保留原项目名，暂停接单并取消旧 Agent 审查，确认队列归零后停止写入服务并复制两个工作区（含 mirrors、worktrees 与文件权限），然后启动新版本。复制期间有维护窗口。核对新挂载、Worker 容量、历史任务提交和一次新审查后，再单独清理旧目录。历史版本包和 Docker 数据目录不随工作区复制。

服务器需要 Python 3.6+、`findmnt`、`du`、`flock` 和支持 `config --format json` 的 Docker Compose V2。新目录可以尚未创建，但最近存在的父目录须对 SSH 用户可写。例如在 241 上可选择部署账号有权写入的 `/home` 子目录，先点「仅检测环境」核对发现的旧来源及工作区大小。「开始打包部署」会按本次导出包、镜像大小和工作区容量复核空间，再上传。

复制出错时工具会尝试重新启动原先运行的 Backend 与 Worker；若已经发布新 runtime 后升级失败，可对同一新目标再次部署。日志位于 `.local/docker-deploy/logs/console-*.log`。遇到 SSH 中断时，先查看最近一条部署进度、两侧 Compose 容器状态和 Agent 接单开关，再决定继续新目录还是恢复旧实例。旧副本、未完成的上传目录及其磁盘占用由操作人员核实后清理。

本机启动 Docker Desktop 的 Linux Engine，并准备 Node.js、已获服务器授权的 OpenSSH 私钥，以及通过可信渠道核对的服务器 host key `SHA256:…` 指纹。服务器需启用 SFTP，部署账号需能操作 Docker/Compose，且对部署根目录、其中的 `runtime/` 和已配置好的 `runtime/.env` 有写权限。服务器上的 `runtime/docker-compose.yml` 应为现有部署文件，系统需提供 `bash` 和 `flock`。

从仓库根目录运行。已有可用的 `ssh2` 时，可以跳过安装，并在部署命令中通过 `-Ssh2ModulePath` 指向本机对应的 `node_modules/ssh2` 目录。

```powershell
npm.cmd install --prefix .local/docker-deploy/ssh --no-save --no-package-lock ssh2@1.17.0

powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy-remote.ps1 `
  -Server 192.0.2.10 -Port 22 -User deploy `
  -DeployRoot /opt/ai-code-review-platform -Workers 2 `
  -PrivateKeyPath C:\keys\deploy_ed25519 -HostKeyFingerprint 'SHA256:<服务器指纹>'
```

`-DeployRoot` 填 `runtime` 的上一级目录，`-Workers` 默认是 `2`。脚本当前使用未加口令的私钥文件，私钥只在本机读取。脚本先校验 SSH 主机指纹和远端运行环境，再打包并通过 SFTP 上传到独立暂存目录。上传完成后，自动在服务器版本目录执行 `bash load-images.sh`，随后切换到 `runtime` 执行 `./deploy-stage3.sh upgrade --workers 2`。

本机双击文件属于 Git 忽略的个人入口。要打开图形窗口，可将其中 PowerShell 的 `-File` 参数改为 `"%~dp0deploy-console.ps1"`。窗口读取同目录 `deploy-remote.local.ps1` 中的字面量连接参数，成功部署后优先载入本机上次成功的地址、路径和指纹。数据库连接仅用于当次初始化。直接调用 `scripts\deploy-remote.ps1` 时仍使用上例的升级流程。

终端会显示出错阶段和版本号，打包与远端执行日志位于 `.local/docker-deploy/logs/`。日志分别记录各镜像的构建和导出、SFTP 上传、远端镜像加载以及 Stage 3 升级的耗时。预检发现已有一键部署持锁时会在本机打包前退出。若在打包或上传期间发生并发，加载镜像前的部署锁仍会拦住第二次升级。上传失败时服务器可能留有 `.upload-*` 暂存目录，运行目录尚未更新。若镜像加载或 Stage 3 升级失败，先根据日志核对服务器状态，再按下文的手动升级或回滚流程处理。对同一运行目录，请将手动部署、扩缩容和一键升级分开执行。

### 仅打包或手动部署

本机需要先启动 Docker Desktop，并确认 Linux Engine 可用：

```powershell
.\scripts\package-docker-deploy.ps1
```

如需同时打包内置 MySQL 镜像：

```powershell
.\scripts\package-docker-deploy.ps1 -IncludeMysqlImage
```

镜像构建命令默认直接连接当前终端，保留 Docker BuildKit 的蓝色动态进度。脚本会把输出同步记录到
`.local/docker-deploy/logs/`，失败时窗口暂停并给出日志路径。Docker Hub 鉴权、基础镜像元数据、DNS、
TLS 或连接重置失败不会自动重试，请根据日志确认是临时网络问题后手动重新执行。

Backend 镜像使用 Python 基础镜像自带的 pip，在独立层安装 `pyproject.toml` 声明的构建依赖和运行依赖。
该层已缓存时，只改 Backend 源码或迁移 SQL 会复用依赖，只重新安装项目本身。首次构建、依赖文件变化或构建缓存清理后，仍需从 Python 包索引下载依赖。

如果默认 PyPI 下载较慢，可在启动图形窗口或运行打包脚本的 PowerShell 设置以下变量；图形窗口的打包子进程继承启动环境。

```powershell
$env:PIP_INDEX_URL = 'https://pypi.tuna.tsinghua.edu.cn/simple'
```

该设置只用于 Backend 镜像构建。移除本机配置或清除当前终端的 `PIP_INDEX_URL` 后，恢复默认 PyPI。

若本次只修改 Agent Worker，可复用一个已经完整打包成功、且仍存在于本机 Docker 中的旧版本镜像，
只重新构建 Worker：

```powershell
.\scripts\package-docker-deploy.ps1 `
  -AgentWorkerOnly `
  -ReuseVersion 20260728183000
```

`-ReuseVersion` 必须显式指定且不能等于新版本。脚本会校验旧版 Backend、Frontend 和 Agent 出站代理
镜像均存在，将它们重新标记为本次新版本，再和新 Worker 一起生成结构不变的完整离线包；缺少任一旧镜像
立即失败，不会静默改用其它版本。该模式不能用于同时包含 Backend、Frontend、Compose 或出站代理改动的发布。
修复代理入口脚本换行或其它代理镜像内容时，必须执行不带 `-AgentWorkerOnly` / `-ReuseVersion` 的完整打包，
并使用新的版本号；否则脚本会把存在 CRLF 问题的旧代理镜像重新标记到新版本，远程容器仍会循环重启。

产物目录：

```text
.local/docker-deploy/{版本号}/
  ai-code-review-backend-{版本号}.tar
  ai-code-review-frontend-{版本号}.tar
  ai-code-review-agent-worker-{版本号}.tar
  ai-code-review-agent-egress-{版本号}.tar
  docker-compose.yml
  .env.example
  load-images.sh
  deploy-stage3.sh
```

上传并加载：

```bash
scp -r .local/docker-deploy/{版本号} user@server:/opt/ai-code-review-platform/
cd /opt/ai-code-review-platform/{版本号}
chmod +x load-images.sh
./load-images.sh
cd ../runtime
./deploy-stage3.sh upgrade --workers 2
```

`load-images.sh` 是每次离线部署和升级的必执行步骤：它会加载 backend、frontend、Agent Worker 和 Agent 出站代理镜像，并自动将当前版本的 `docker-compose.yml` 复制到 `runtime`，不需要手工替换。脚本只在首次部署创建 `runtime/.env`，升级时只更新 `APP_VERSION`，不覆盖已有连接和密钥。默认保留最近两个应用镜像版本；可用 `KEEP_IMAGE_VERSIONS=3 ./load-images.sh` 临时增加保留数。

`deploy-stage3.sh upgrade` 在运行中的 Backend 上暂停 Agent 接单，取消排队的 Agent 审查，并向正在执行的审查请求取消。脚本等待 Worker 确认或租约到期结算，队列归零后替换代理、Worker 和 Backend；首次安装则先启动 Backend。新 Backend 确认目标 Worker 的本地 Git 审查能力心跳后，更新 Frontend 并恢复原启用状态。取消确认超时会停止升级，保留暂停状态；被取消的审查可在部署完成后从任务详情手动重试。
完整升级成功后，脚本会清理当前 Compose 项目中处于 `created / exited / dead` 状态的旧容器，其中包括
同项目已经停止的 orphan。清理通过运行中 Backend 的 Compose project 标签限定范围，逐个使用
非强制删除；不会删除运行中容器、其它 Compose 项目、镜像、网络、Volume 或数据库数据。部署失败时不执行
清理，以保留故障现场；清理自身失败只输出告警，不改变已经通过的部署结果。

脚本不会读取或打印 Agent Key；失败时若已暂停 Agent，会保持禁用并要求人工检查。常用命令：

```bash
./deploy-stage3.sh status
./deploy-stage3.sh preflight
./deploy-stage3.sh upgrade --workers 2 --dry-run
./deploy-stage3.sh scale --workers 3
```

首次从不支持 DRAINING 的旧 Worker 升级时必须使用默认安全模式，不要绕过队列闸门。`scale` 只执行用户
明确指定的人工 Compose 副本变更，不会根据指标自动扩缩容；容量收敛后同样清理当前项目的已停止旧容器。
如果历史容器来自其它目录或其它 `COMPOSE_PROJECT_NAME`，脚本会按安全边界保留，需先核对标签后人工处理，
不要使用无项目过滤的 `docker system prune`。

回滚时修改 `runtime/.env` 中的 `APP_VERSION`，再执行：

```bash
docker compose up -d --force-recreate
docker compose ps
docker compose logs -f backend
```

镜像回滚不会回滚数据库 schema。

## 七、服务器侧只读 Agent Review

安全边界及该专项的生产验收记录见 `docs/41-server-side-readonly-agent-review-plan.md`。部署至少需要：

```text
AGENT_REVIEW_CONFIG_ENCRYPTION_KEY=Fernet URL-safe base64 key
AGENT_REVIEW_WORKER_TOKEN=后端与Worker共用的高强度随机Token
AGENT_REVIEW_BACKEND_URL=http://backend:8090
```

Linux runtime 默认按 `AGENT_REVIEW_WORKER_ID_PREFIX` 和容器 hostname 生成节点 ID。只有单节点需要固定身份时才显式覆盖 `AGENT_REVIEW_WORKER_ID`，多副本各节点的 ID 必须唯一。

自定义 OpenAI Responses Agent 的目标地址以设置页保存的 Base URL 为准，不再需要额外环境白名单。Backend 接受
HTTP/HTTPS、IP 和自定义端口，拒绝通配符、userinfo、query 和 fragment；Worker 仍通过隔离的 Squid 出站，代理允许
普通 HTTP 和 HTTPS CONNECT 的有效端口。默认 `Claude Code + DeepSeek` 行为不变。

Responses Agent 收到 HTTP 429、500、502、503、504 或 524 时，在本次执行的剩余时间内最多自动重试当前模型请求一次。HTTP Agent 失败后，任务结果及适用的钉钉通知使用 Runner 的安全错误文案。Responses 返回的 HTTP 错误可携带数字状态码，正文和凭据不进入失败文案。

生成密钥：

```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Windows 本地开发可直接初始化这两个基础密钥（不会生成或读取 DeepSeek API Key）：

```powershell
.\scripts\init-agent-review-secrets.ps1
```

命令将缺失或空白的 `AGENT_REVIEW_CONFIG_ENCRYPTION_KEY`、`AGENT_REVIEW_WORKER_TOKEN` 写入 `.local/gitlab.env`，已有非空值保持不变，且不会把生成值打印到终端。随后必须停止并重新执行 `.\scripts\run-backend.ps1 dev`；仅刷新前端不会让已运行的后端进程重新加载环境变量。设置页不再显示“禁止保存 Agent Key”后，才可输入并保存独立 DeepSeek Key。

### Windows + Docker Desktop 启动 Worker

本地后端和前端仍使用仓库脚本启动。`run-backend.ps1 dev` 会在后台等待后端健康并自动确保 Windows 专用 Agent Worker/代理运行，不启动容器 backend，也不要求手工维护 volume 路径。因此日常只需两个终端：

```powershell
.\scripts\run-backend.ps1 dev
.\scripts\run-frontend.ps1 dev
```

自动启动日志写入 `.local/agent-worker-startup-*.out.log` 和 `.local/agent-worker-startup-*.err.log`。如需关闭自动启动，在 `.local/gitlab.env` 设置 `AGENT_REVIEW_AUTO_START_WORKER=false`。手动管理命令仍保留：

```powershell
.\scripts\run-agent-worker.ps1 status
.\scripts\run-agent-worker.ps1 logs
.\scripts\run-agent-worker.ps1 stop
```

Windows 专用代理只允许 Worker 访问 `host.docker.internal:8090`，以及设置页 Base URL 指向的 HTTP/HTTPS 目标；
Worker 自身仍只加入 internal 网络。若后端使用非 `8090` 端口，当前代理不会放行，应先统一回默认端口。

需要通过局域网 HTTP 代理访问 DeepSeek 时，在本机 `.local/gitlab.env` 设置：

```text
AGENT_REVIEW_UPSTREAM_PROXY=http://192.168.100.133:7897
CODE_QUALITY_REVIEW_PROXY=http://192.168.100.133:7897
```

重新执行 `.\scripts\run-agent-worker.ps1 start` 后，Windows 启动脚本会生成本机专用 Squid 配置。`AGENT_REVIEW_UPSTREAM_PROXY` 供 Agent Worker 使用，`CODE_QUALITY_REVIEW_PROXY` 供 Python backend 的修复 Provider 请求使用；本地未显式配置后者时会兼容复用前者。上游代理只承接模型请求，Linux 生产不会自动继承该本机设置。

自定义 Responses Agent 的安全启用顺序：

1. 在设置页确认至少一个在线 Worker 上报 `OPENAI_RESPONSES_CUSTOM`；
2. 保存符合安全 URL 约束的自定义 Base URL、模型和 Key，先保持 Agent Review 关闭；
3. 确认“URL 安全校验通过 / 配置完整”后再启用并执行 synthetic 配置测试。

修改页面 Base URL 不需要重启 Backend、代理或 Worker。配置测试只发送平台生成的 synthetic 文件，不读取生产任务、
仓库或历史 diff。Base URL、模型和运行时会固化到新任务快照，Key 按凭据槽位在 Worker Claim 时瞬时解密，因此后续
修改设置不会改变已排队任务的地址和模型，Key 轮换则立即作用于同一槽位。

Agent Job 领取兼容现有 MySQL 5.7 数据库：后端会使用普通 `FOR UPDATE` 串行领取；MySQL 8.0+ 自动使用 `FOR UPDATE SKIP LOCKED`，多 Worker 并发更好。新建和生产数据库仍按环境要求使用 MySQL 8.0+，无需为 Windows 本地兼容模式修改 Compose。

### Linux 生产启动 Worker

生产 runtime 继续使用完整 Compose，无需叠加 Windows 配置。确认 `runtime/.env` 已配置加密主密钥、Worker Token 和 workspace 宿主机目录后执行：

```bash
cd /opt/ai-code-review-platform/runtime
mkdir -p review-workspaces
docker compose up -d
docker compose ps
docker compose logs --tail=100 agent-worker
```

默认目录映射：宿主机 `runtime/review-workspaces`，backend 容器 `/app/.local/review-workspaces`，Worker 容器 `/workspaces:ro`。`docker compose ps` 中 Worker 健康且设置页显示 `Worker ONLINE` 后，才执行真实配置测试。

Linux runtime 会同时向 Worker 注入 `HTTP_PROXY` 和 `HTTPS_PROXY`，两者都指向项目自带的 `agent-egress-proxy`。
该代理在服务器上直接访问中转站，不读取 Windows 本地专用的 `AGENT_REVIEW_UPSTREAM_PROXY`。因此远程 Agent Runtime
使用 HTTP 中转站时不需要删除 `.env` 中的 `CODE_QUALITY_REVIEW_PROXY`；该变量只控制 Backend 的修复 Provider 请求。

升级 HTTP 中转站支持时，先通过离线包的 `load-images.sh` 加载新镜像并更新 runtime Compose/`APP_VERSION`，再执行：

```bash
./deploy-stage3.sh upgrade --workers 2
```

该命令会暂停接单并取消在途 Agent 审查、更新代理、两个 Worker 和 Backend、核实能力并更新 Frontend，最后恢复
原启用状态。只在旧 runtime 中删除代理变量或重启旧 Worker 不会补齐旧 Compose 缺失的 `HTTP_PROXY`。

Windows 自动启动配置不会进入远程 runtime，也不会改变原离线部署步骤。`scripts/package-docker-deploy.ps1` 仍会打包 backend、frontend、Agent Worker、出站代理和 Linux `docker-compose.runtime.yml`；服务器仍按“加载镜像 -> 维护 runtime/.env -> docker compose up -d”部署。

安全约束：

- Worker 不持有数据库或 GitLab 凭据，只读挂载 review workspace。
- 发布含 87 改动的 Worker 后，Responses 配置测试和审查都会向模型端点请求 SSE。先验证配置测试可提交，再按相同出站路径验证超过 120 秒的请求；前端继续轮询任务进度。[87 号实施与验收](87-agent-responses-streaming.md)
- Agent 使用本仓库的受控工具。Claude CLI 通过 MCP 暴露工具，HTTP Runner 使用模型协议注册的函数工具。运行时不开放 Bash、文件编辑、Web 或子 Agent。
- 自动审查受全局能力开关、项目触发策略、Agent 运行时和 Worker 可用性约束。项目策略当前固定返回 `AGENT` 和外发许可兼容值。部署时应按组织要求确认可发送到模型端点的源码范围。
- Worker 使用受限出站网络，只允许访问已批准模型端点。
- `docs/41` 保存该专项的历史样本门禁与双引擎对照记录。Worker 当前扩缩容操作见本手册部署章节。

无需调用模型即可读取当前 Agent 运行总览：

```powershell
Invoke-RestMethod "http://localhost:8090/api/command-center/runtime" |
  ConvertTo-Json -Depth 20
```

## 八、Mock webhook 与任务验证

### MR webhook

```powershell
$payload = Get-Content -Raw -Path .\examples\gitlab-mr-webhook.mock.json
$response = Invoke-RestMethod `
  -Method Post `
  -Uri "http://localhost:8090/api/webhooks/gitlab/merge-request" `
  -ContentType "application/json" `
  -Headers @{ "X-Gitlab-Event" = "Merge Request Hook" } `
  -Body $payload
$taskId = $response.data.taskId
$response | ConvertTo-Json -Depth 20
```

### Push webhook

```powershell
$payload = Get-Content -Raw -Path .\examples\gitlab-push-webhook.mock.json
Invoke-RestMethod `
  -Method Post `
  -Uri "http://localhost:8090/api/webhooks/gitlab/merge-request" `
  -ContentType "application/json" `
  -Headers @{ "X-Gitlab-Event" = "Push Hook" } `
  -Body $payload
```

### 查询和重跑

```powershell
curl http://localhost:8090/api/review-tasks
curl http://localhost:8090/api/review-tasks/$taskId
curl http://localhost:8090/api/review-tasks/$taskId/result
curl http://localhost:8090/api/review-tasks/$taskId/code-quality-results
curl http://localhost:8090/api/review-tasks/$taskId/code-quality-progress
Invoke-RestMethod -Method Post -Uri "http://localhost:8090/api/review-tasks/$taskId/rerun"
```

手动规则审查和 AI Review 请求结构见 `examples/` 与 `docs/03-api-contract.md`。

## 九、真实 GitLab diff 验证

在 `.local/gitlab.env` 配置：

```text
GITLAB_API_ENABLED=true
GITLAB_BASE_URL=https://你的GitLab地址
GITLAB_TOKEN=具备项目读取权限的token
GITLAB_PROJECT_ID=项目ID
GITLAB_MR_IID=MR IID
```

启动后端并发送真实 MR webhook。后端使用：

```text
GET /api/v4/projects/{projectId}/merge_requests/{mrIid}/diffs?page=1&per_page=100
GET /api/v4/projects/{projectId}/merge_requests/{mrIid}/changes
GET /api/v4/projects/{projectId}/repository/compare?from={beforeSha}&to={afterSha}
GET /api/v4/projects/{projectId}/repository/files/{filePath}/raw?ref={commitSha}
```

`/changes` 是 MR diff fallback。源码 raw 接口只在用户请求展开当前任务变更文件时使用。普通 diff 上下文可验证：

```powershell
Invoke-RestMethod "http://localhost:8090/api/review-tasks/{taskId}/diff-context?viewType=DIFF&filePath={urlEncodedFilePath}"
```

## 十、确定性检查验证

查询和手动运行 `SECRET_SCAN`：

```powershell
Invoke-RestMethod "http://localhost:8090/api/review-tasks/{taskId}/deterministic-checks" |
  ConvertTo-Json -Depth 20

Invoke-RestMethod `
  -Method Post `
  -Uri "http://localhost:8090/api/review-tasks/{taskId}/deterministic-checks/run" `
  -ContentType "application/json" `
  -Body '{"checkType":"SECRET_SCAN"}' |
  ConvertTo-Json -Depth 20
```

MR、Push、manual 和 retry 会在 Provider 调用前运行一次自动 Preflight。同一次多模型调度应复用同一个 `AUTO_PREFLIGHT` run；失败默认 fail-open，并在 progress 和 Context Pack 中记录脱敏摘要。详细设计和阶段记录见 `docs/40-review-evidence-pipeline-and-multi-target-roadmap.md`。

## 十一、自动化验证

按影响范围选择最小验证集。Agent 仅在用户当前任务明确要求时新增、修改或运行单元测试。

Python 后端全量测试（包含单元测试）：

```powershell
.\scripts\run-backend.ps1 test
```

Python lint：

```powershell
.\scripts\run-backend.ps1 lint
```

前端生产构建：

```powershell
.\scripts\run-frontend.ps1 build
```

局部后端改动优先做静态检查、人工核验或适用的契约验证。授权运行单元测试时按风险和影响范围选择目标。前端样式和交互改动优先考虑 production build 或浏览器验收。

## 十二、相关文档

- 接入手册：`docs/18-project-integration-user-guide.md`
- GitLab / 钉钉 / 项目接入：`docs/23-help-gitlab-dingtalk-project-onboarding.md`
- HTTP API：`docs/03-api-contract.md`
- Review 生命周期与前端入口：`docs/38-review-lifecycle-and-frontend-entrypoints.md`
- 历史路线归档：`docs/36-review-platform-current-roadmap.md`
- Review 证据链和多端专项：`docs/40-review-evidence-pipeline-and-multi-target-roadmap.md`
- 服务器侧只读 Agent Review：`docs/41-server-side-readonly-agent-review-plan.md`
- 环境与工具避坑：`docs/11-agent-environment-pitfalls.md`
