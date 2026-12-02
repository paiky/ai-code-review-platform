# AI代码质量审查平台

本仓库是一个可接入 GitLab、钉钉和多模型 Provider 的研发质量平台。平台接收 MR、Push、manual review、commit range 或 branch diff，先通过规则生成结构化提醒卡片，再按项目配置触发代码质量 AI Review。

当前主线包括：

- 规则驱动的变更提醒：识别接口、数据库、缓存、MQ、配置等高价值变更。
- AI 驱动的代码质量审查：关注正确性、数据一致性、安全性、事务、并发、测试和可维护性。
- 审查质量评估：维护者用人工标注的固定样本离线复核模型裁决。
- 可选 Agent Review：使用受控只读 Agent 获取更多源码证据，并与标准 Review 做生产对照。

## 代码目录

- `backend-python/`：当前主后端，Python 3.12+ / FastAPI。
- `frontend/`：React 前端，当前以 Ant Design 为主，并逐步使用 Material Design 3 / MUI。
- `backend/`：已停止维护的 Java 历史后端，仅在明确需要对照旧行为时读取。
- `docs/`：设计、API、schema、路线和操作文档。
- `examples/`：Webhook、manual review 和生产验证示例。
- `scripts/`：本地启动、测试、构建、迁移和部署打包脚本。
- `deploy/`：Dockerfile、Compose 和运行环境示例。

## 文档入口

README 只提供项目入口和最短运行方式。详细配置、部署、验证和功能行为以专题文档为准。

### 开发与接入

- `docs/42-development-deployment-and-validation-guide.md`：本地配置、启动、数据库迁移、Docker 部署、离线打包和验证命令。
- `docs/18-project-integration-user-guide.md`：项目接入使用手册。
- `docs/23-help-gitlab-dingtalk-project-onboarding.md`：GitLab、钉钉和项目首次接入。
- `docs/03-api-contract.md`：HTTP API 契约。
- `docs/04-risk-card-schema.md`：提醒卡片 JSON schema。
- `docs/02-domain-model.md`：领域模型。
- `docs/06-change-analysis-rules.md`：变更分析规则。

### 产品与路线

- `docs/43-project-phase-acceptance-report.md`：平台能力规划与一期至四期分期验收标准。
- `docs/37-review-platform-target-product-roadmap.md`：长期产品目标和完整验收标准；仅在目标或验收标准变化时更新。
- `docs/38-review-lifecycle-and-frontend-entrypoints.md`：Review 生命周期、任务、反馈和前端入口。
- [83 号退役方案](docs/83-quality-governance-retirement-plan.md)说明质量治理旧页面、保留接口与历史数据的范围。
- [84 号退役计划](docs/84-risk-card-and-project-target-retirement-plan.md)说明风险提醒卡和项目端类型的退役顺序，以及 Profile、项目记忆和历史任务的验收方式。
- `docs/40-review-evidence-pipeline-and-multi-target-roadmap.md`：确定性检查、Planner 多端感知和证据链专项。
- `docs/41-server-side-readonly-agent-review-plan.md`：服务器侧只读 Agent Review、安全边界和生产验收。
- `docs/47-agent-review-multi-worker-pool-and-queue-governance-plan.md`：Agent Worker 池化、并发领取、扩缩容和队列治理。
- `docs/48-review-task-detail-unified-progress-ui-plan.md`：任务详情统一 Review 进度 UI 专项。
- `docs/49-review-progress-animation-style-extension-plan.md`：暂停的 Review 进度动画专项；运行态工作台见 `docs/50-review-running-immersive-workspace-plan.md`。
- `docs/62-agent-review-memory-library-plan.md`：项目记忆库、资料管理和后续 Review 接入；默认显示独立菜单 `/settings/review-memory`（旧 `/settings/ai-review/memory` 链接兼容），可通过 `VITE_REVIEW_MEMORY_UI_ENABLED=false` 隐藏。
- `docs/63-memory-library-central-management-plan.md`：记忆库独立菜单、集中资料管理与项目关联调整。
- `docs/65-memory-assets-project-decoupling-plan.md` 和 `docs/66-memory-settings-project-configuration-plan.md`：当前公共资料关联、项目记忆开关与默认值。
- `docs/ai-review-flow-map.html`：退役前的双引擎链路地图（历史版本）。

### 排障与历史

- `docs/11-agent-environment-pitfalls.md`：环境、脚本、部署、Codex、检索和工具链避坑；遇到问题时按关键词检索。
- `docs/24-bug-log.md`：业务缺陷和修复记录。
- `docs/10-local-dev-pitfalls.md`：历史避坑归档，仅追溯旧问题时读取。
- `docs/36-review-platform-current-roadmap.md`：2026 年 7 月 Review 路线与阶段记录归档，不再作为当前总控或继续更新。
- `docs/19-python-backend-refactor-plan.md`：已完成的 Python 迁移历史。
- `docs/39-review-accuracy-and-material-ui-roadmap.md`：已完成的准确率与前端体验专项记录。

## Agent 文档路由

新对话默认只读取 `AGENTS.md`。不要完整通读 README 或批量加载 `docs/`，先根据任务使用 `rg` 搜索关键词，再局部读取命中章节。

- 启动、配置、部署、迁移和验证：在 `docs/42-development-deployment-and-validation-guide.md` 中搜索。
- 当前阶段和推进顺序：以用户明确指定的专题文档及其中的停止点为准，不再维护全局阶段登记表。
- Review 生命周期和前端入口：在 `docs/38-review-lifecycle-and-frontend-entrypoints.md` 中搜索。
- 证据链和多端能力：在 `docs/40-review-evidence-pipeline-and-multi-target-roadmap.md` 中搜索。
- 服务器侧只读 Agent Review：在 `docs/41-server-side-readonly-agent-review-plan.md` 中搜索。
- Agent Worker 副本数、池化和队列治理：在 `docs/47-agent-review-multi-worker-pool-and-queue-governance-plan.md` 中搜索。
- API、规则和 schema：通过 `rg` 定位对应专题文档。
- 环境和工具问题：在 `docs/11-agent-environment-pitfalls.md` 中搜索具体症状。
- 历史计划和归档：只有明确追溯历史决策时读取。

功能行为、阶段记录、接口语义和验收结果写入对应专题文档，不再默认追加到 README。

## 当前主链路

```text
GitLab MR webhook / GitLab Push webhook / 手动审查
  -> 创建 review task 并保存原始事件
  -> 获取 changed files / diff
  -> 变更分析
  -> 规则引擎生成提醒卡片
  -> 规则结果落库
  -> 按全局开关和项目策略判断是否调度 AI Review
     -> 已调度：Agent 执行，保存 AI 结果与进度，按策略通知
     -> 未调度：按规则提醒策略处理通知
  -> 任务详情展示结果、进度、确定性证据和通知记录
```

后端 JSON 仍兼容历史 `riskCard`、`riskItems`、`riskLevel` 等字段；展示层统一使用“提醒卡片 / 提醒项”。字段重命名需要单独迁移 schema、API、数据库和历史数据。

## 当前能力

### 规则提醒

- 接收 GitLab `Merge Request Hook` 和 `Push Hook`，并提供手动审查入口。
- MR payload 缺少 diff 时可通过 GitLab API 补拉；Push 支持 compare API 和 payload fallback。
- 识别 API、DB、缓存、MQ、配置等信号，并通过模板生成结构化提醒卡片。
- 提醒项保留命中证据、文件位置和 diff，可生成 SQL、Redis、MQ、Nacos 等维护草稿。
- 审查任务、分析结果、提醒卡片和通知记录统一落库。
- 钉钉使用项目关联的机器人和模板关注类型发送提醒。

### AI Review

- 在模型设置中选择 Agent Runtime；Worker 需在线并支持对应协议。
- 全局开关、项目触发策略和 Profile 共同控制 MR 和 Push 的自动审查。手工发起及重试使用当前 Runtime。
- finding 包含风险等级、证据、上下文状态、置信度、缺失上下文和安全摘要。
- 支持调度队列、失败通知、finding 级补证据和修复 Patch 预览。
- 修复 Provider 用于生成补丁和 Finding 修复预览。前端通过结果和 progress API 轮询展示审查进度。

### 证据与准确率

- Context Planner 识别变更信号、端类型、语言和覆盖状态。
- Local Retriever 在受控 worktree 内检索方法、字段和 DTO 引用，以及 DB/Mapper、缓存证据。MQ 和配置变更可由 Planner 提出上下文需求。
- 预算裁剪后通过安全摘要说明未注入证据，避免模型把“未提供”误解为“不存在”。
- `SECRET_SCAN` 在 MR、Push、manual 和 retry 的 Agent 执行前自动运行。
- 确定性检查失败默认 fail-open，脱敏失败摘要进入 progress 和 Context Pack。
- 通过样本维护 API 录入或修订裁决，使用固定 diff 复核误报和真问题，操作见 [74 号固定样本说明](docs/74-agent-review-fact-check-rollout-plan.md)。

### 服务器侧只读 Agent Review

- 自动审查按项目触发策略进入 Agent 路由，实际执行检查运行时和 Worker 可用性。手工入口可省略引擎或指定 `AGENT`。
- 独立 Worker 使用加密 Key、持久化 Job/Run 和只读 workspace。Claude CLI 通过 MCP 使用项目自定义工具，HTTP Runner 通过模型协议使用同一组函数工具。
- Worker 离线时手工入口拒绝接单，自动入口保留规则结果并记录跳过；领取后的故障由 Agent 结算。主动取消、安全路径跳过和必需记忆失败按各自分支处理。
- 生产观察支持 STANDARD / AGENT 对照、人工标注、脱敏导出和合成 demo。
- `docs/41-server-side-readonly-agent-review-plan.md` 记录只读 Agent 专项的安全边界与生产样本门禁。

## 环境要求

- Python 3.12+
- 新部署和生产多 Worker 使用 MySQL 8.0+。既有 MySQL 5.7 保留兼容路径，Agent Job 使用串行领取。
- 前端 Node.js `^20.19.0 || >=22.12.0`，以 Vite 锁定依赖为准。
- 可选：Docker Engine + Docker Compose plugin

详细环境和依赖安装见 `docs/42-development-deployment-and-validation-guide.md`。

## 最小配置

后端读取环境变量；仓库脚本也会加载 `.local/gitlab.env`。最小本地配置：

```powershell
$env:DATABASE_URL="mysql+pymysql://root:root@localhost:3306/ai_code_review?charset=utf8mb4"
```

需要补拉真实 GitLab diff 时再配置：

```text
GITLAB_API_ENABLED=true
GITLAB_BASE_URL=https://你的GitLab地址
GITLAB_TOKEN=具备项目读取权限的token
```

AI Review 全局能力初始默认关闭。模型连接和审查策略在「设置 → AI Review 配置」维护，项目触发开关在「设置 → 项目 / 端类型配置」维护。完整变量表见 `docs/42-development-deployment-and-validation-guide.md`，部署示例见 `deploy/.env.example`。

## 快速启动

### 1. 创建数据库

```sql
CREATE DATABASE ai_code_review
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

### 2. 初始化并启动后端

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-backend.ps1 migrate
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-backend.ps1 dev
```

后端默认地址：`http://localhost:8090`。

```powershell
curl http://localhost:8090/api/health
curl http://localhost:8090/actuator/health
```

### 3. 启动前端

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-frontend.ps1
```

前端默认地址：`http://localhost:5173`，`/api` 默认代理到本地 8090 后端。

首次安装 Python 依赖和本地配置步骤见操作手册。启动时可用 `-Port` 指定端口，用 `-WorktreeBranch` 选择已检出的分支。 [指定端口和工作树的示例](docs/11-agent-environment-pitfalls.md#脚本入口)

## Docker 快速部署

Windows 打包与远程部署窗口：`powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy-console.ps1`。环境检测、目录迁移和首次安装见 [部署指南](docs/42-development-deployment-and-validation-guide.md#图形部署窗口)。

```bash
cd deploy
cp .env.example .env
```

至少配置：

```text
PUBLIC_HTTP_PORT=8090
PLATFORM_BASE_URL=http://你的域名或服务器IP:8090
DATABASE_URL=mysql+pymysql://ai_review:强密码@数据库地址:3306/ai_code_review?charset=utf8mb4
```

启动并验证：

```bash
docker compose up -d --build
docker compose ps
curl http://127.0.0.1:8090/api/health
```

### Agent Worker 副本数

每个 `agent-worker` 容器同时只执行一个 Agent Review。生产首次池化推荐使用 2 个 Worker，
Worker 数量由 Docker Compose 的 `--scale` 参数显式控制，不在设置页中配置：

```bash
WORKER_COUNT=2
docker compose up -d --scale agent-worker=$WORKER_COUNT
```

升级时只重建 Worker 和受限出站代理：

```bash
WORKER_COUNT=2
docker compose up -d --scale agent-worker=$WORKER_COUNT agent-egress-proxy agent-worker
```

Worker 相关配置：

| 配置 | 默认值 | 说明 |
| --- | --- | --- |
| `--scale agent-worker=N` | 未指定时单副本 | Worker 容器数量；`2` 为历史池化验收基线 |
| `AGENT_REVIEW_WORKER_ID_PREFIX` | `agent-worker` | Worker ID 前缀；Linux 容器自动追加 hostname，通常无需修改 |
| `AGENT_REVIEW_WORKER_TOKEN` | 无 | Backend 与 Worker 共用的内部鉴权密钥，必须配置且不得写入仓库 |
| `LOCAL_REPO_WORKSPACE_HOST_DIR` | 部署配置决定 | 挂载到 Worker 的只读仓库工作区宿主机目录 |

注意：

- 普通 `docker compose up -d` 不应作为保持多副本数量的部署命令；升级、执行 `down` 后重建或调整数量时，
  应重新显式传入 `--scale agent-worker=N`。
- `docker compose restart` 和服务器基于 `restart: unless-stopped` 的重启通常会保留现有容器数量。
- Worker 收到 SIGTERM 后进入 `DRAINING`。离线部署使用 `deploy-stage3.sh upgrade --workers N`，调整副本数使用 `deploy-stage3.sh scale --workers N`，以操作手册的容量检查为准。
- 生产多 Worker 要求 MySQL 8；MySQL 5.7 只保留串行领取兼容。

GitLab webhook：

```text
http://你的域名或服务器IP:8090/api/webhooks/gitlab/merge-request
```

外部 MySQL、内置 MySQL profile、本地仓库 volume、离线镜像包、升级、回滚和 Agent Worker 部署见 `docs/42-development-deployment-and-validation-guide.md`。

## 最小验证

发送 Mock MR webhook：

```powershell
$payload = Get-Content -Raw .\examples\gitlab-mr-webhook.mock.json
Invoke-RestMethod `
  -Method Post `
  -Uri "http://localhost:8090/api/webhooks/gitlab/merge-request" `
  -ContentType "application/json" `
  -Headers @{ "X-Gitlab-Event" = "Merge Request Hook" } `
  -Body $payload
```

查询任务：

```powershell
curl http://localhost:8090/api/review-tasks
```

完整 Mock Push、manual review、真实 GitLab diff、确定性检查和 Agent Review 验证见操作手册与 `examples/`。

## 常用验证命令

按影响范围选择最小验证集。全量测试命令包含单元测试，Agent 仅在当前任务明确要求运行单元测试时使用。

```powershell
# Python 后端全量测试
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-backend.ps1 test

# Python lint
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-backend.ps1 lint

# 前端生产构建
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-frontend.ps1 build
```

- 前端样式或交互改动优先考虑 build 或浏览器验收。
- Python 局部逻辑优先考虑聚焦静态检查、人工核验或适用的契约验证。授权运行单元测试时按影响范围选择目标。

## 主要接口入口

规则提醒与任务：

```text
POST /api/webhooks/gitlab/merge-request
POST /api/review-tasks/manual
POST /api/review-tasks/{taskId}/rerun
GET  /api/review-tasks
GET  /api/review-tasks/{taskId}
GET  /api/review-tasks/{taskId}/result
GET  /api/review-tasks/{taskId}/diff-context
```

代码质量 Review：

```text
POST /api/code-quality-reviews/manual
POST /api/code-quality-reviews/tasks/{taskId}/retry
GET  /api/review-tasks/{taskId}/code-quality-results
GET  /api/review-tasks/{taskId}/code-quality-progress
GET  /api/code-quality-review-profiles
GET  /api/code-quality-review-providers
```

完整字段、请求体和管理接口见 `docs/03-api-contract.md`。

## 前端入口

- `任务`：任务列表、详情、提醒卡片、分析、AI Review、执行过程和调度队列。
- 首页 `/` 展示 Agent 运行总览，`/?view=diagnostics` 可查看诊断数据。
- `设置`：项目 / 端类型配置、钉钉机器人库、AI Review 配置、项目记忆库和全局设置。
- `版本更新`：近期功能变化、部署注意和验证提示。
- 构建时开启 `VITE_REVIEW_LEARNING_UI_ENABLED=true` 后，可直达反馈池 `/risk-feedback`。

详细页面职责、生命周期和高级入口见 `docs/38-review-lifecycle-and-frontend-entrypoints.md`。

## 文档维护规则

- README 只维护项目入口、最短启动方式和专题文档路由。
- 环境、部署、迁移和验证步骤写入 `docs/42-development-deployment-and-validation-guide.md`。
- 新环境或工具踩坑写入 `docs/11-agent-environment-pitfalls.md`。
- 接口语义和 schema 写入对应 API 或设计文档。
- 阶段目标、落地记录和验收结果写入对应路线或专项文档。
- 业务缺陷和规则误判写入对应设计文档或 `docs/24-bug-log.md`。
