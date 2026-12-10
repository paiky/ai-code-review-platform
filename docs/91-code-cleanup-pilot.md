# 91 · 原项目代码瘦身试点

2026-12-10，原项目基线 `main@5738c3d`。**进度：原项目第一批清理已完成，Review 流程页面验收通过；继续筛查原项目候选，尚未同步开源副本。** 目标是尽可能减少已经失去用途的代码，同时保留现有页面、API、历史数据读取、部署方式和可用的开发工具。按可独立验收的功能逐批清理，记录净删行数和文件数，不设减半指标。

## 1. 在 main 上复核的候选

| 候选 | 当前证据 | 处置 |
|---|---|---|
| `frontend/src/App.jsx` 内的旧展示函数 | 用 Babel 解析当前 JSX，沿模块顶层函数的绑定与引用追踪。28 个函数未从当前入口到达，定义共删除 1,019 行。包括旧的 `HighAccuracyFlowView`、其步骤与上下文摘要，以及 `AnalysisView`、`FocusIndicatorPanel`。现有任务详情使用 `ReviewJourneyTimeline`、`ReviewExecutionProcess` 等组件；前端验收文件也检查旧视图不再挂载。 | **已完成。** 删除 28 个函数及其闲置导入和常量；App.jsx 的 Git 差异为删除 1,154 行、新增 1 行。 |
| `deploy/agent-egress-squid.windows.conf` | Windows 启动脚本调用 `Write-AgentEgressProxyConfig`，把运行配置写入 `.local/`，再由 `AGENT_REVIEW_WINDOWS_PROXY_CONFIG_FILE` 指定 Compose 绑定挂载源。Linux 代理镜像读取另一份 `deploy/agent-egress-squid.conf`。仓库内无引用此静态文件的启动入口或文档。 | **已完成。** 删除 Windows 静态副本；保留运行时生成器、Compose 挂载和 Linux 镜像配置。 |
| 旧展示对应的 CSS 选择器 | 17 个选择器只服务于已退役的重点变更、差异缺口和高精度流程视图，前端源码与测试无其它引用。 | **已完成。** 删除 99 行孤立样式，PostCSS 解析通过。 |
| `frontend/src/providerLifecycle.js` | 全仓引用仅见原 `frontend/tests/providerLifecycle.test.mjs`，生产源码没有导入；当前设置页只读取 Provider 列表供 Profile 选择，没有对应的 Provider 创建/删除页面流程。 | **已退役。** 删除 79 行未使用的创建/删除辅助实现及其专属测试。 |
| `frontend/src/command-center/platformRuntimeMapRenderer.js` | 生产源码没有导入；当前指挥中心由 `CommandCenterCanvas` 使用 DOM/SVG 和 CSS 动画渲染。原 renderer 测试只覆盖该退役模块。 | **已退役。** 删除 915 行 renderer 和专属测试；移除信息架构测试中只用于确认该旧模块未被引用的字符串断言。 |
| `backend-python/app/agent_review_spike/synthetic_*.py` | 9 个离线回放脚本共约 1,238 行源代码，互相复用，并由 Runner 协议测试及多个专题验收步骤引用。Agent Worker 导入同目录的正式 Runner、分组执行、预算、协议和检索模块，但不导入 `synthetic_*.py`。 | **已从 Worker 镜像构建上下文排除，源码保留。** Dockerfile 专属 ignore 规则仅作用于 Worker 构建；仓库源码及 Agent Spike 镜像仍包含这 9 个回放脚本。 |

复核入口：[前端实现](../frontend/src/App.jsx) · [旧视图的既有验收断言](../frontend/tests/reviewJourneyInformationArchitecture.test.mjs) · [Worker 启动脚本](../scripts/run-agent-worker.ps1) · [Windows Compose](../deploy/docker-compose.windows-agent.yml) · [代理镜像](../deploy/agent-egress-proxy.Dockerfile)。

## 2. 推进与验收

| 阶段 | 目标、范围与边界 | 验收与停止点 |
|---|---|---|
| 一 · 原项目清理旧前端展示。改动量等级：小，范围集中在单个页面模块内部。 | 在原项目 `main` 删除已复核的旧组件和私有函数。保留当前任务详情、历史结果展示、对外路由和测试文件。 | **已完成。** `scripts/run-frontend.ps1 build` 构建成功；内置浏览器复核近期任务 2596 的统一进度和历史任务 146 的旧摘要与阶段进度。近期任务结果接口原本返回 HTTP 500，前后均显示“暂无代码质量 Review 结果”，本次不处理该既有问题。未运行单元测试。 |
| 二 · 原项目清理闲置文件，继续筛查。改动量等级：中，需要跨脚本、Compose、前端和验收入口判定调用关系。 | 核查 Windows 静态代理副本及阶段一删除入口对应的闲置样式，不改变代理策略、公共接口、迁移账本或第三方署名。 | **已完成。** 删除静态配置副本与孤立样式；Compose 配置解析成功，Windows 代理配置挂载源仍指向启动脚本生成的 `.local/agent-egress-squid.windows.conf`，Linux Dockerfile 仍复制 `deploy/agent-egress-squid.conf`。未启动、停止或重建 Worker。汇总并停在原项目，交由维护者验收。 |
| 三 · 原项目退役未使用的 Provider 与指挥中心 Canvas 实现。改动量等级：中，涉及两个前端模块、其专属测试及信息架构断言。 | 删除生产源码无调用方的 Provider 生命周期辅助模块和旧指挥中心 Canvas renderer，并退役只验证这两处旧实现的测试。保留当前 DOM/SVG 指挥中心、Review Canvas renderer 及其共享 Canvas Runtime。开源副本不在本阶段修改。 | **已完成。** 全仓生产源码不再引用退役模块；Review Canvas 仍使用保留的共享 Runtime；前端构建成功，`git diff --check` 通过。未运行单元测试。停止在原项目可审阅差异。 |
| 四 · 筛查并裁剪原项目 Worker 镜像内容。改动量等级：小，只调整 Worker 专属构建输入，不改变仓库源码、Spike 镜像或 Worker 运行入口。 | 检查后端模块依赖，并从 Worker 构建上下文排除没有运行时导入的离线合成回放脚本。保留回放源码、HTTP、Worker、CLI、迁移和 Spike 镜像。开源副本不在本阶段修改。 | **已完成。** 未发现可安全整模块删除的后端业务模块。Worker 专属 ignore 文件排除 9 个 `synthetic_*.py`；Worker 镜像构建成功，镜像内无这些脚本且 `import app.agent_review.worker` 成功。Spike 镜像构建成功，仍包含 9 个脚本且 Runner 导入成功。未运行单元测试。 |
| 五 · 同步验收通过的原项目清理到开源副本。改动量等级：中，两个仓库基线及公开版定制存在差异。 | 原项目候选筛查和获准清理完成后，查看副本工作区状态，按符号或文件逐项同步。保留最小配置、公开版帮助文案和许可证等独立改动。 | 在开源目录复核差异和引用，并重复受影响的构建、页面或配置验收。发现两个版本的调用链不同，则在副本保留相应代码并记录原因。停止在可审阅的工作区差异；Git 提交与远程推送遵循维护者的发布安排。 |

每批记录候选、删除依据、实际差异、验证结果及回退范围。回退时只恢复该批差异。单元测试遵循项目约定，只有当前任务明确要求时才新增、修改或运行。本轮仅落地本文。

## 2.1 原项目后续筛查记录

- `providerLifecycle.js` 的全仓运行时代码引用为零，当前设置页只读取 Provider 列表供 Profile 选择，没有对应的 Provider 创建/删除页面流程。本批删除 79 行实现及仅导入该模块的测试。
- `platformRuntimeMapRenderer.js` 的生产代码引用为零，当前指挥中心通过 DOM/SVG 和 CSS 动画展示运行拓扑。本批删除 915 行旧 renderer 与其专属测试，并去掉信息架构测试中只检查旧 renderer 文件名不存在的断言。
- 保留 `frontend/src/canvas/canvasRuntime.js` 和 `frontend/tests/canvasRuntime.test.mjs`，因为现役 [reviewCanvasRenderer.js](../frontend/src/reviewCanvasRenderer.js) 仍使用共享 Runtime。未修改 `CommandCenterCanvas` 当前的 DOM/SVG 实现。
- 首页 vNext 计划曾把旧 renderer 列入可修改文件；该计划已标为完成并等待部署确认。本次现役代码和测试引用核验显示它已不再承载页面行为，故按当前实现退役。未修改该历史计划正文。
- 本批 Git 差异删除 1,539 行，其中两个旧模块 994 行、专属测试 544 行、信息架构测试断言 1 行。`scripts/run-frontend.ps1 build` 构建成功；输出保留既有约 1.9 MB 主 bundle 体积提示。`git diff --check` 通过。未运行单元测试。
- 后端筛查确认 FastAPI 应用模块、Worker 核心模块及数据库维护 CLI 都有生产/运维入口或被其它应用模块依赖，未形成整模块删除清单。9 个离线回放脚本仍由测试、脚本或专题验收复用，因此保留在源码和 Agent Spike 镜像中。
- 新增 [Worker Docker 忽略规则](../deploy/agent-review-worker.Dockerfile.dockerignore)，沿用根 `.dockerignore` 规则，并只对 Worker 构建排除 `backend-python/app/agent_review_spike/synthetic_*.py`。Worker Docker 构建成功，容器内确认 0 个 `synthetic_*.py` 且 Worker 模块导入成功；Agent Spike Docker 构建成功，容器内仍有 9 个回放脚本且 Runner 导入成功。未运行单元测试，镜像大小未做前后对比。

## 3. 两个仓库的边界

原项目位于 `D:\projects\ai-code-review-platform`，开源副本位于 `D:\projects\ai-code-review-platform-open-source`，各自拥有独立的 `.git`。开源目录在原项目工作树之外，因此无需加入原项目的 `.gitignore`。在原项目根执行 `git add .` 只会暂存本工作树的文件；两边的修改和提交均需在各自仓库操作。

## 4. 本轮实施记录与维护者验收

- 原项目 `main` 共删除 3 组内容：App.jsx 中 28 个旧函数及闲置声明、17 个孤立 CSS 选择器、Windows 静态 Squid 配置副本。全局差异为删除 1,272 行、新增 1 行；App.jsx 删除 1,154 行、新增 1 行，样式删除 99 行，配置文件删除 19 行。未创建 Git 提交或推送。
- 验证：前端生产构建成功；App JSX 和 CSS 静态解析通过；Docker Compose 配置展开成功，运行配置挂载仍指向 `.local/` 生成路径。未运行单元测试。
- 页面复核：近期任务 2596 仍显示任务元信息和统一 Review 阶段进度；历史任务 146 仍显示旧格式 Review 摘要、Finding 数量和阶段进度。任务 2596 的结果接口在清理前后均 HTTP 500，因此无法用该任务确认最终结果内容。维护者后续复核生产任务 #2741 与本地 #2608，确认本地页面已恢复显示五个 Review 阶段；接口数据与当前源码计算结果一致，代码差异中未发现五阶段生成逻辑被清理改动修改。
- **维护者验收记录**：维护者已确认本地任务 #2608 Review 流程显示正常。近期任务详情、历史任务兼容展示，以及 Windows Agent Worker 的配置生成与挂载路径已在前序阶段完成核验。
- 后续停止点：先完成第四阶段的原项目后端候选筛查及可独立验收的清理。原项目瘦身批次验收后，再按第五阶段计划处理 `D:\projects\ai-code-review-platform-open-source`；本轮没有修改开源副本。
