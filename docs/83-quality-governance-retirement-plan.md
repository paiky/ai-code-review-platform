# 83 · 质量治理后台退役方案

2026-12-01，以 `main@58581fd` 为基线。**当前状态：阶段 0 已交付，阶段一已完成隔离验收与调用方盘点，阶段二前端已在 `feat/quality-governance-retirement` 完成构建与浏览器验收，待发布。阶段三尚未开始。** 本文承接 [82 号 Standard Review 退役方案](82-standard-review-retirement-plan.md) 留下的质量治理议题。原始设计见 [35 号质量评估与规则缺口方案](35-review-quality-evaluation-and-rule-gap-governance.md)。

**实施顺序：先修复任务详情返回列表（0A），再收敛模型连接入口（0B），随后进入质量治理退役的阶段一至三。** 两项优化可分别交付。下文的 4,185 行和 14 个拟撤 API 仅统计质量治理部分。

## 0. 优先处理的两个优化

### 阶段 0A · 从任务详情返回原任务列表

- **改动量等级：小。** 影响 React 任务列表的状态和详情返回导航，沿用现有任务查询 API。
- **现状与目标。** 列表“详情”链接已把当前路径、查询串和 hash 存入 `location.state.from`。普通详情和沉浸式详情的“返回上一层”共用 `onBack`，没有来源时回到 `/tasks`。能从源码确认的问题是列表把筛选、页码、每页条数放在组件状态中，重新挂载总是加载第 1 页。实施时先复现并记录返回后的实际 URL，分别核对误到首页 `/` 与回到 `/tasks` 后状态丢失这两种现象。[列表、详情与返回处理](../frontend/src/App.jsx)
- **范围与授权边界。** 用 `/tasks` 查询串保存已提交的关键字、项目、端类型、触发类型、审查状态、页码和每页条数；列表按该查询一次性初始化并加载。详情沿用来源地址，切换 `reviewKey` 时继续携带来源。由运行总览等其他入口打开时尊重原有返回目标；无来源直达详情时回任务列表。本项仅涉及前端。
- **验收与停止点。** 在有足够数据的列表应用筛选、更改每页条数并翻到第 2 页，进入任务，点击“返回上一层”。核对地址仍为 `/tasks`、筛选控件与分页一致，列表请求参数与进入详情前一致。覆盖普通详情、沉浸式详情和切换 Review 后返回；再核对无来源深链及浏览器后退。前端构建通过后可独立交付。

### 阶段 0B · 「模型与运行」只新增 Agent Review 模型连接

**产品边界。** 移除「修复 Provider 配置」卡片、混合连接列表中的修复连接及其编辑抽屉，新增弹窗直接进入 Agent Review 配置。修复 Provider 目前仍承载历史 Finding 修复预览和自动修复补丁。现有部署继续使用原连接，管理员仍可通过既有 Provider API 轮换密钥、测试连通性和设置默认值。新增 Agent 连接只建立 Agent Runtime；它不会自动获得补丁生成职责。[设置页面](../frontend/src/App.jsx) · [82 号修复兼容记录](82-standard-review-retirement-plan.md)

| 后端范围 | 评估与拟定契约 |
|---|---|
| 页面与新建入口 | 仅实现页面收敛可做到 **0 项后端改动**：移除 `FIX_PROVIDER` 列表项、类型切换和创建分支，复用 `POST /api/review-model-connections` 创建 Agent。此时直接调用 `POST /api/code-quality-review-providers` 仍可新建。建议再收口这个独立写入口，使“只新增 Agent”在 API 层也成立。 |
| 独立创建接口 | 拟撤销 `POST /api/code-quality-review-providers`。同路径仍提供 GET，旧客户端 POST 预期收到 405；在 OpenAPI 移除该操作。核对并清理仅供它使用的 `CreateProviderRequest`、`create_provider_response` 和 `create_provider`；修正旧 Standard 创建请求的提示，避免继续指向已撤的创建入口。内置 Provider 初始化和存量维护单独保留。[路由](../backend-python/app/code_quality/api.py) · [请求校验](../backend-python/app/code_quality/schemas.py) · [存储操作](../backend-python/app/code_quality/repository.py) |
| 配置读取与存量维护 | Profile 编辑器仍读取 Provider 列表并保存 `providerCode` 覆盖；撤模块时要保住这个读端，核对仅修改 Profile 名称或指令时原覆盖值仍在。保留 Provider 查询、已有连接的修改、连通性测试、设默认及现有删除保护。 |
| 修复执行与复审 | 人工预览优先使用结果中的 Provider；缺失时按既有项目、Profile 或全局配置解析。自动修复按 `AUTO_FIX_PROVIDER_CODE` 或全局默认值选连接并在执行时复核配置，随后用原 Agent Runtime 复审。移除配置卡片不会消除这些依赖。若以后要让 Agent 连接直接承担补丁生成，须另行设计协议、凭据和历史选择规则。[预览](../backend-python/app/code_quality/service.py) · [自动修复](../backend-python/app/auto_fix/service.py) · [生成补丁](../backend-python/app/auto_fix/patching.py) |
| DDL 与历史 | **0 项 DDL，0 项数据迁移。** 新 Agent 连接继续写 `code_quality_agent_runtimes`。保留 `code_quality_model_providers`、已有密钥、全局默认值、项目及 Profile 映射、历史结果和在途修复引用；无需转换 Provider 为 Runtime。 |

按可独立验收的边界分两步：

1. **0B-1 · 收敛设置页。改动量等级：中。** 同一设置页的列表、抽屉、新增弹窗及 Profile 共用数据。限前端实施；页面仅展示 Agent 连接，新增只发 Agent 请求。用“同时有两类连接”和“尚无 Agent 连接”两种配置验证；确认 Agent 新增、编辑、测试及切换正常，Profile 读写可用，前端构建通过。此处可停止并单独交付页面优化。
2. **0B-2 · 收口新建 API。改动量等级：大。** 代码集中在创建链，但会改变公开 HTTP 契约。先交付 0B-1，再撤独立 POST，避免旧前端继续提供失效的创建按钮。范围仅限新建；隔离库验收旧 POST 返回 405 且未增行、Agent 新建成功、已有 Provider 能轮换凭据，以及历史 Finding 可重新生成预览、Agent 来源的自动修复可生成补丁并复审。外部调用用此前确认及仓库调用点复核；不调用真实模型或修改部署。到此可停在待发布状态。需要回退时先恢复创建接口，再恢复旧设置页。

### 阶段 0 交付与验收 · 2026-12-01

| 范围 | 实际结果 |
|---|---|
| 原列表与详情返回 | 修改前，Chrome 回放中返回地址为 `/tasks`，列表请求却从带关键字的第 2 页变成无筛选的第 1 页；该路径未复现跳转至 `/`。修改后，列表按 URL 恢复已提交的筛选与分页。构建页验证第 2 页往返、每页 50 条、多状态筛选、切换 Review 后返回、浏览器后退和无来源深链。 |
| 沉浸式详情 | 正式前端的自动沉浸入口默认关闭。仅在临时构建中启用该入口，用执行中的 Agent 任务触发沉浸式页面，点击其返回按钮，读回原筛选和第 2 页。 |
| 模型与运行 | Chrome 使用模拟接口分别验收只有存量修复 Provider 和两类连接并存的目录。新增弹窗直接创建 Agent 连接，随后可编辑、发起连接测试、设为当前；Profile 仅改名称时仍提交原 Provider 覆盖值。 |
| 创建契约与修复 | 隔离 SQLite 经 FastAPI 验证旧 Provider 创建返回 405，OpenAPI 移除 POST，拒绝前后 Provider 行数一致。Agent 创建成功；三种存量修复协议均能轮换密钥并用模拟响应生成补丁。历史 Finding 强制重新生成预览成功；自动修复走通临时 Git 提交、同 Runtime 复审及模拟修复 MR。 |

前端生产构建、后端 Ruff、Python 编译检查及差异检查通过。阶段 0 未执行 DDL、生产操作或单元测试。发布时先更新前端，再更新后端；若需恢复旧创建按钮，先回退后端。

## 1. 退役决策

开源版撤下质量看板、评估样本、规则缺口、验收记录、回放记录五个页面，分阶段清理专属 API 和实现。保留两项实际能力：用户在任务里处理 Finding 和反馈；维护者用人工标注过的固定样本验证模型或提示词改动。退役前，五页菜单和任务详情里的“加入评估样本”按钮已隐藏，五个列表及两个详情仍能通过 URL 访问。阶段二撤下这些前端路由，后端操作留到阶段三处理。[导航与页面路由](../frontend/src/App.jsx)

| 能力 | 退役理由或保留用途 |
|---|---|
| 质量看板、双引擎对照与导出 | Standard 退役后，新增任务无法继续积累两种引擎的同任务配对样本。看板的“误报率”以被人选入的样本数为分母，不能推算全平台误报率。撤下该看板和专属导出。 |
| 规则缺口看板 | 它读取 `CONTEXT_PACK_BUILT` 中的缺口摘要，结合人工归因生成补规则建议。近期仍有历史格式事件，指定库里没有人工归因记录。撤下聚合、打分及建议生成；任务级规则识别、进度和 Finding 补证分别有自己的调用者。 |
| 验收记录与回放记录 | 前者供人工登记改动和结论；后者创建批次时登记 `PENDING` 样本，创建操作本身不会执行 Agent。指定部署两项累计均为零。撤下管理界面和专属 HTTP 操作。 |
| 固定样本与离线事实复核 | 已有人工标注的真问题和误报。离线入口按固定 diff 调用复核器，比较人工与模型裁决，输出正确排除误报数、误删真问题数、耗时与 Token。保留录入、修订、找回样本以及执行复核的路径。 |

### 规模与使用证据

基线中 Git 跟踪的 `backend-python/app/**/*.py` 共 55,450 个物理行，以文件行数计，含注释、空行和包入口。五页对应的四块实现涉及 16 个文件，共 **4,185 行（7.5%）**。该数用于估算维护面，其中包含要保留的离线工具和共享读写；最终净删除量以实施 diff 为准。

| 后端实现 | 物理行 |
|---|---:|
| [样本与回放](../backend-python/app/evaluation) | 1,434 |
| [质量看板与 Agent 对照](../backend-python/app/review_quality) | 1,230 |
| [规则缺口看板](../backend-python/app/code_quality/rule_gap_dashboard.py) | 898 |
| [验收记录](../backend-python/app/review_quality_acceptance) | 623 |

2026-12-01 对指定部署的 MySQL 5.7.31 进行了只读汇总。近 28 天按数据库查询时点和各表 `created_at` 统计。以下反映业务写入量；直接 URL 访问、只读 API 调用和其他部署的使用情况需另看访问记录。

| 记录 | 累计 | 近 28 天新增 |
|---|---:|---:|
| AI 审查结果 | 1,986 | 317 |
| 评估样本 | 8 | 0 |
| 回放批次 / 批次明细 | 0 / 0 | 0 / 0 |
| 验收记录 | 0 | 0 |
| 审查反馈（共享） | 4 | 1 |

8 条样本来自 3 个项目、6 个任务，均关联 AI Finding；含 5 条误报、1 条真问题、1 条等级过高、1 条上下文不足，最后更新于 7 月 27 日，登记缺口归因数为 0。同期有 14 条 `CONTEXT_PACK_BUILT` 事件，事件数并不代表缺口数。另有 2 份成功的手工质量监测报告，归属独立的监测表，本专项不处理。

## 2. 页面、接口与数据边界

| 对象 | 实施完成后的行为 |
|---|---|
| 五个旧页面及详情 | 移除 `/review-quality`、`/evaluation-cases`、`/rule-gaps`、`/acceptance-gates`、`/evaluation-runs`，以及验收、回放的 `/:id`。旧书签走现有前端通配路由返回首页。同步移除任务详情的看板跳转和隐藏的样本录入组件，任务内原有证据照常可读。 |
| 样本维护 API（4 个） | 建议复用现有 `GET/POST /api/evaluation-cases` 和 `GET/PUT /api/evaluation-cases/{id}`。维护者可查找样本、从真实 Finding 建样及修订裁决，沿用既有字段与校验；空库也有录入路径。 |
| 页面专属 API（14 个） | 撤下质量看板、Agent 对照和导出 3 个，规则缺口看板 1 个，验收记录 4 个，样本缺口归因 GET/PUT 2 个，以及 `/api/evaluation-runs` 批次及明细操作 4 个。实施后从 OpenAPI 移除，旧地址返回 404。实际路由按[质量看板](../backend-python/app/review_quality/api.py)、[规则缺口](../backend-python/app/code_quality/api.py)、[验收](../backend-python/app/review_quality_acceptance/api.py)和[样本与回放](../backend-python/app/evaluation/api.py)核验。 |
| 离线复核 | 维护者按 [74 号固定样本操作说明](74-agent-review-fact-check-rollout-plan.md) 提供 `caseId/base/head/diff`。CLI 在进程内读取样本，创建批次并回写逐条结果，输出带 `evaluationRunId` 的报告；移除公开批次 API 时须保留这些内部函数及其依赖。[实际执行入口](../backend-python/app/evaluation/fact_check.py) |
| 历史与数据库 | 全阶段 **0 项 DDL、0 项历史回填**。保留 `evaluation_cases`、`evaluation_runs`、`evaluation_run_items`、`review_quality_acceptance_gates`，保留原 ID、裁决、快照及关联。其他部署即使已有批次和验收记录，升级也保留原行；页面退役后历史仍可按 ID 只读查库。无需修改已发布迁移或引入新迁移。 |
| 共享消费者 | 默认首页运行总览和 `/?view=diagnostics` 保留。诊断页的 `/api/command-center/governance` 仍查询样本、批次、验收与反馈模型，保持响应契约和空数据语义。[治理投影](../backend-python/app/command_center/repository.py) |
| 反馈、记忆与任务执行 | `review_feedback` 的 815 行单独计量。任务反馈、按开关访问的 `/risk-feedback`、项目策略、项目记忆及 Finding 指纹仍有使用者。保留正式 Agent 事实复核、任务执行过程与会话回放、规则匹配、Context Pack 和定向补证。[反馈接口](../backend-python/app/review_feedback/api.py) · [记忆页的反馈调用](../frontend/src/reviewMemory/api.js) |

## 3. 实施阶段与停止点

### 阶段一 · 验证离线评估和共享入口

- **改动量等级：中。** 涉及样本维护、离线复核、诊断和反馈的跨模块兼容验证。
- **目标与范围。** 在隔离库用现有 API 录入至少一条误报、一条真问题，修订并读回裁决。用固定提交与 diff 执行离线复核，核对报告分母、逐条裁决、批次及明细。记录诊断页的空库与有数据响应，以及任务详情反馈和记忆入口的行为，作为后续对照。
- **授权边界与非目标。** 此阶段限隔离数据和模拟 Provider；模拟结果只验证链路。部署用量沿用上文盘点。核对已知脚本、CI 或访问记录是否调用拟撤的 14 个接口；82 号关于审查及设置 API 的结论不自动覆盖这批地址。
- **验收与停止点。** 从新增样本到报告可以复现，明确列出已知外部依赖和访问记录覆盖范围。发现仍在用的接口时，在撤销该接口前与调用方明确迁移方式；该阶段可单独结束，线上行为照旧。

#### 阶段一验收记录 · 2026-12-01

验收基线为本地提交 `f98ab2b`。在临时 SQLite 库创建一个项目、一个有两条高风险 Finding 的合成任务，使用 FastAPI 的样本维护、反馈和诊断入口。离线执行走 [74 号说明](74-agent-review-fact-check-rollout-plan.md) 中的 `app.evaluation.fact_check` CLI，使用隔离库中选定的 Chat Completions Runtime，仅将模型 HTTP 响应替换为固定裁决。生产库与真实模型均未参与本阶段。

| 链路 | 验收结果 |
|---|---|
| 样本维护 | 以同一个 `taskId/reviewKey` 和两个不同 `findingId` 创建 `AI_FINDING` 样本。第一条从 `UNKNOWN` 修订为 `FALSE_POSITIVE`，第二条为 `TRUE_POSITIVE`。按项目列表找回两条记录，逐条按 ID 读回裁决及原 Finding 快照。 |
| 固定 diff 与裁决 | 临时 Git 仓库中将 `total(values)` 从求和改为“空输入返回 0，其余返回平均值”。对“空输入除零”返回 `CONTRADICTED`，证据为 `amount.py` 新侧第 2～3 行；对“求和变成求平均”返回 `KEEP`。可裁决误报 1 条，正确排除 1 条；真问题 1 条，误删 0 条。该结果用于核对分母、证据定位和写入链路。 |
| 回放落库 | 两个样本提交同一 base、head 和 diff。CLI 发出 2 次模拟请求，报告中的 80 Token 来自模拟响应。按报告的 `evaluationRunId` 读回 1 个 `COMPLETED` 批次，完成 2、失败 0；两条明细的 caseId、裁决、证据、提交及 diff 摘要与 CLI 逐条相符。 |
| 诊断页 | 空库治理响应中样本、批次、验收、反馈均为 0。录入上述数据、1 条关联样本和批次的 `PASSED` 验收记录及 1 条待处理反馈后，同项目四项为 2、1、1、1，样本门槛为 2/30。Chrome 用两次实际 API 响应加载构建后的 `/?view=diagnostics`，“发现问题数 / 受影响任务”分别显示 0/0 和 2/1。两次均请求保留的 `/api/command-center/governance`。 |
| 任务反馈与项目记忆 | 用任务结果中的 Finding 指纹提交误报反馈；任务反馈列表及详情所用结果接口均读回同一反馈 ID。全局记忆反馈列表和项目记忆反馈列表各返回 1 条，项目反馈详情返回原任务链接及 `findingAvailable=true`。 |

复验时，在隔离库按上述两个 Finding 建样并导出实际 caseId；用 [74 号输入格式](74-agent-review-fact-check-rollout-plan.md) 为每条填入同一份固定 diff，再按批次 ID 核对两条明细。本次合成输入指纹为 base `4a981a21b808464f689a4a8254328830eecf9314`、head `ce628404f3af1fe0502b6501c407f229c6861c24`、diff SHA-256 `4c09dd44895e7bd7c27351a0c4a7a4e61ac7482580545620fe63b859558abdd8`。这些提交属于演练仓库。

**调用方与证据覆盖**

- 当前分支可定位的业务 HTTP 调用来自五个治理页面及详情。通用回放的创建和明细更新另有公开契约示例与契约用例；离线 CLI 通过 Python service 写入批次和明细。仓库内启动、部署脚本和可见 CI 配置未检出对拟撤 14 个操作的直接请求。[现有 HTTP 契约](03-api-contract.md) · [离线入口](../backend-python/app/evaluation/fact_check.py)
- 独立分支 `feat/review-quality-monitoring@17d6342` 的问题详情有两个旧页面深链：`/evaluation-cases?caseId=…` 和 `/evaluation-runs/:id`。本机监测验收脚本也模拟缺口归因 API、断言回放链接。若后续合入该分支，须同步改为保留样本/回放编号，样本按保留的读取 API 查询，并调整验收预期；旧链接在阶段二后会返回首页。该分支未合入本次提交。
- 本机 `.local` 顶层 85 个日志文件中没有匹配标准 HTTP access 格式的记录。本次未取得生产反向代理访问日志或仓库外 CI 清单；部署写入量沿用第 1 节，外部只读调用量未知。进入阶段三前，对实际部署另核对调用方或访问记录，发现使用中的接口先落实迁移。

### 阶段二 · 撤下五页及专属交互

- **改动量等级：中。** 变更集中在 React，但涉及路由、深链、任务详情和反馈开关。
- **目标与范围。** 删除五页及两个详情、导航项、专属请求、弹窗和样式。检查任务页跳转与治理路由常量引用。旧书签复用现有首页回退；保留独立反馈路由及其开关。
- **授权边界与非目标。** 仅前端；后端保留原 API，使新前端可先升级，旧前端可回退。历史版本更新条目保留当时的产品描述。
- **验收与停止点。** 前端构建通过；逐个直达五个旧地址及两个详情均回到首页。核对默认首页、诊断页、带 `reviewKey` 的历史任务、反馈开关两种状态及项目记忆，确认网络请求不会指向退役页。到此可独立发布前端或回退该前端版本。

#### 阶段二交付与验收 · 2026-12-01

当前分支撤下五页、两个详情及专属交互，移除任务详情的“查看看板”和 Finding 样本录入组件。三个前端源文件合计净减 **2,874 行**。本阶段没有后端或 DDL 改动，14 个页面专属 HTTP 操作仍可供旧前端使用。独立质量监测分支暂不纳入本轮范围。

| 隔离浏览器验收 | 实际结果 |
|---|---|
| 旧书签 | 逐个打开 `/review-quality`、`/evaluation-cases?caseId=55`、`/rule-gaps`、`/acceptance-gates`、`/acceptance-gates/7`、`/evaluation-runs`、`/evaluation-runs/61`，地址均回到 `/`，显示“Agent 运行总览”。 |
| 诊断与任务 | 用阶段一隔离响应加载 `/?view=diagnostics`，显示 2 个 Finding。以 `/tasks/4?reviewKey=legacy` 打开历史 Standard 结果，核对摘要、Finding 和“查看 Diff”入口。任务内仍可显示规则缺口证据。 |
| 反馈与项目记忆 | 默认构建中，直达 `/risk-feedback` 回到任务列表；开启 `VITE_REVIEW_LEARNING_UI_ENABLED` 后可打开反馈池，在任务内提交“有用”反馈，模拟接口收到原 `reviewKey` 和 Finding 指纹。项目记忆的资料列表和误报整理均可打开。 |

运行 `scripts/run-frontend.ps1 build` 通过。Chrome 在默认及启用反馈的构建上均未观察到退役页面专属 API 请求或页面脚本错误。反馈写入仅使用模拟接口，未部署或运行单元测试。

### 阶段三 · 撤销专属 API 并验证历史兼容

- **改动量等级：大。** 涉及 14 个公开 HTTP 操作、内部复核写入和跨模块查询。先独立撤前端，再将路由注销与仅供这些路由使用的实现一起清理，避免共享服务先被删掉。
- **目标与范围。** 按第 2 节核对 FastAPI 注册和调用者，删除看板聚合、双引擎对照导出、验收管理及缺口建议实现。裁剪归因与通用回放 HTTP 操作时保留样本维护和复核依赖，保留诊断页引用的 ORM 模型。按最终 diff 登记实际净减行数。
- **授权边界与非目标。** 开发和验证使用隔离库。真实部署发布另行安排。本方案的范围到应用层清理为止；物理删表、清理历史报告、调用真实模型均不属于本阶段。
- **验收与停止点。** 比较 OpenAPI 并直调旧地址核验 404；重走阶段一的样本录入、裁决修订、离线复核、诊断和反馈。隔离库预置历史批次、明细和验收记录，升级前后按主键核对原值；另验新批次能落库、历史任务及进度可读。完成后停在待发布状态。发布次序为前端后后端；若恢复旧页面，先恢复提供旧接口的后端，再回退前端，同库保留期间新增的样本与批次。
