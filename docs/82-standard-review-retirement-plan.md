# 82 · Standard Review 引擎退役推进方案

2026-12-01，基线 `main@884f8ab`。阶段零已合入主线，阶段一完成指定部署只读盘点，阶段二、三完成 Agent 单写与专属实现清理。**阶段四已在 `feat/standard-review-retirement` 完成开发和 MySQL 5.7 隔离验收，待发布。** 外部调用方和网络故障处置已由用户确认，切换窗口仍须复查在途作业。实际部署的迁移与上线后用量尚待验证。

## 1. 决策与规模

**完整退役的改动量为大。** 开源版的正式 AI Review 统一走 Agent，规则识别和提醒卡片独立运行。仅配置普通 HTTP Provider 的部署需要配置 Agent Runtime 和 Worker 才能继续执行 AI 审查。演进背景由本文和最后一个双引擎版本的 Git 历史承载。案例评估、回放记录等质量治理页面的去留另行决策。

目标是仓库中没有可运行或可重新启用的 Standard Review，也没有失去调用者的实现、配置、入口和示例。旧任务的引擎标识、审计事件和已发布的迁移仍有读取或重建用途。按历史数据保留并可查看来设计；若要求连历史标识也消失，需要另行决定归档范围、停读时间和数据处置。

指定部署的用量、降级原因和 Worker 快照见阶段一。部署外的调用方、缺少事件的历史选择及未来峰值容量仍有不确定性。

## 2. 实际影响和拆除边界

| 链路 | 主线中的依据 | 退役处理 |
|---|---|---|
| 手工、重试、MR、Push | [code_quality/service.py](../backend-python/app/code_quality/service.py) 中的 `create_manual_review`、`enqueue_manual_review`、`retry_review_task`、`enqueue_retry_review`、自动触发和 `_resolve_review_targets` 包含同步、排队、按目标类型及 Provider 拆多个结果的路径 | 收敛到现有 Agent 入队链路。分别核对无请求体重试、指定 reviewKey、手工立即执行和自动事件，防止从内部入口继续投递普通 Provider 作业 |
| 项目准入和默认值 | [项目策略](../backend-python/app/project_integration/repository.py) 的 `get_project_review_policy` 当前给出 AGENT 和允许源码外发的固定值；[引擎解析](../backend-python/app/agent_review/service.py) 仍接受显式覆盖，缺值分支取 STANDARD，并检查外发策略、Runtime、Worker 在线及领取能力 | 移除双引擎选择，保留实际准入、全局开关、项目事件策略和 Profile。区分项目组历史列、当前生效策略和客户端显式选择；迁移不得额外打开源码外发或将普通 Provider 密钥改作 Agent 凭据 |
| 失败、领取、过期及重启 | [Agent 服务](../backend-python/app/agent_review/service.py) 和[任务仓储](../backend-python/app/agent_review/repository.py) 会标记待降级；`schedule_agent_standard_fallback`、`list_unscheduled_agent_standard_fallback_run_ids` 补发作业。[应用启动和周期恢复](../backend-python/app/main.py) 能在没有新用户请求时触发恢复 | 保住 Agent 租约、接管、超时及回调幂等。以现有 `finish_agent_without_standard` 的失败落库和完成通知为参考，去除待降级标记、专用作业及主动扫描；取消、部分完成各走自己的终态 |
| 模型、连接和 Prompt | [接口](../backend-python/app/code_quality/api.py)、[schema](../backend-python/app/code_quality/schemas.py)、[传输实现](../backend-python/app/code_quality/providers.py) 包含 Standard 连接、预设、独立 `run_provider`、请求模板和进度写入。Agent 也有模型连接和 Prompt 元数据 | 删除普通审查调用、专用消息构造、输出解析、Prompt 标记写入及专属模型选择。逐项反查共用函数；保留 Agent Runtime、评级策略、Profile 和确有修复消费者的连接、凭据管理与连通性校验 |
| 修复预览、自动修复和复审 | 人工预览按结果、Profile 或默认 Provider 解析连接；[自动修复补丁](../backend-python/app/auto_fix/patching.py) 也调用 `run_fix_provider`。[自动修复](../backend-python/app/auto_fix/service.py) 和 `dispatch_auto_fix_review` 使用原结果引擎、快照及固定提交复审 | 保留生成补丁和预览所需的 Provider 读写配置入口。排空旧 Standard 来源的修复链；切换后禁止从它创建同源复审。核对 Agent 来源的快照、修复门槛和收敛判断，沿用 [80 号评级协议](80-finding-severity-policy-plan.md) |
| Context Pack、Planner、Retriever、预算 | 普通审查组装请求和 `_run_finding_refinement` 都调用 [build_review_context_pack](../backend-python/app/review_context/service.py)。后者按单文件为高影响、上下文不足的 Finding 补证；Agent 还引用同包的本地仓库能力。[规则缺口](../backend-python/app/code_quality/rule_gap_dashboard.py) 和[评估](../backend-python/app/evaluation/service.py) 会读历史 `CONTEXT_PACK_BUILT` | 删除普通审查自动构建 Context Pack 的调用及只服务该路径的配置。保留定向补证可达的检索、裁剪和本地仓库能力。新 Agent 任务抽屉按实际发生的阶段显示；补证详情跟随对应 Finding，历史事件随旧任务查看 |
| 设置、任务详情与运营 | [App.jsx](../frontend/src/App.jsx)、[模型连接](../frontend/src/reviewModelConnections.js)、[审查流程](../frontend/src/reviewJourney.js) 消费引擎选择、分组结果和进度；[质量观测](../backend-python/app/review_quality/agent_observation.py)、命令中心、通知及记忆摘要使用引擎或降级来源 | 移除新建入口、双引擎对照操作和新任务的降级提示。历史 Standard、多结果、降级记录和 Prompt 审计仍可定位。区分记忆库 `MemoryKind.STANDARD`（规范文档类型）与审查引擎，保留规范上传及加载 |
| 持久化与启动补列 | [V42](../backend-python/migrations/bootstrap_sql/V42__agent_review_production_validation.sql) 引入结果引擎字段及项目组策略，[V46](../backend-python/migrations/bootstrap_sql/V46__fixed_agent_review_project_group_policy.sql) 调整项目组默认值，[V56](../backend-python/migrations/bootstrap_sql/V56__remove_legacy_project_groups.sql) 已删除 `project_groups` 整表。[V64](../backend-python/migrations/bootstrap_sql/V64__standard_review_switch.sql) 增加 Standard 开关 | 首次切换零 DDL。后续唯一计划删除的列是 `code_quality_review_settings.standard_review_enabled`。核对[迁移器](../backend-python/app/migrate.py)、[配置及结果仓储](../backend-python/app/code_quality/repository.py)和 [Agent 仓储](../backend-python/app/agent_review/repository.py) 的运行时补列 |

## 3. 切换后的行为契约

| 场景 | 目标行为与可见证据 |
|---|---|
| 新手工审查、重试 | 合法请求只入 Agent 队列；不可用时返回有原因的错误。显式 `reviewEngine=STANDARD` 或指定旧 Standard 目标的请求在写任务、扣预算或外发源码前返回 4xx。无请求体重试也要先识别历史结果，拒绝会覆盖原结果或清除预览的操作 |
| 历史任务重审 | 对含直接 Standard、降级或混合结果的任务，后端在刷新 MR 或清除数据前拦截有损的原地重跑。同一 Runtime 的 Agent 重试会复用 `(task_id, review_key)`，也须在写入前保护。用户显式新审时校验权限、Runtime 和输入，生成独立任务 ID。复审原版本须核实原提交及对应 diff；只能取得当前 MR 时，展示实际提交，由用户明确发起该版本的新审。[重跑入口及清理](../backend-python/app/review_record/service.py) · [Agent 重试写入](../backend-python/app/agent_review/service.py) |
| 自动 MR / Push | 保留全局、项目、Profile 和规则提醒链。符合策略且可运行才创建 Agent 作业。未开始执行的准入跳过记录原因；入队或执行异常留下失败证据。规则卡片、通知和任务落库仍能独立完成 |
| Agent 故障与恢复 | Worker 离线、凭据失败、领取过期、运行超时、取消、部分覆盖及所有组无有效结果分别核对。按现有重领规则恢复同一 Agent 作业或结束；重放回调、重启 Backend 后只产生一份正式终态及相应通知。部分完成保留有效 Findings 与未覆盖范围；无有效结果不能记为“审查通过、零问题” |
| 旧写端和配置端 | 手工与重试当前接收 dict；设置 schema 接受额外字段。变更前明确正常请求字段和错误协议，防止删除字段后仍返回假成功。旧 Standard 连接／预设写请求拒绝，通用设置仍可保存，保留合法的 Agent 及修复操作。按同一发布单元更新前后端和调用示例；任何过渡适配写明撤除版本 |
| 历史、统计与修复 | 保存原 `requestedEngine`、`effectiveEngine`、`reviewKey`、结果、修复和通知关联；历史缺字段按旧版本可证语义解释，无法判断则显示来源未知。跨切换日的对照按时期、任务及引擎计数，区分 Agent 跳过、执行失败及曾由 Standard 接管。旧快照不能自动换引擎复审或据此宣告修复成功 |

## 4. 分阶段推进

阶段一获准访问指定部署做只读汇总，开关对照在独立临时库完成。后续阶段及实际发布按对应范围授权执行。

### 阶段零 · 优先移除「审查准备」抽屉中的 Standard 布局

**改动量等级：小**。改动集中在任务详情的一个阶段抽屉，复用现有 Review 事件、阶段状态和历史记录入口，无需变更接口。

**改前问题。** 只记录了文件规则的 Agent Review 也会出现「未记录字段（N 组）」，展开后能看到整套 Standard 诊断表。阶段零已将抽屉收敛到准备状态、实际采用的规则及异常提示。[抽屉渲染](../frontend/src/App.jsx) · [事件与详情组装](../frontend/src/reviewJourney.js)

| 当前区块 | 抽屉处理 |
|---|---|
| Context Pack 摘要、本地仓库与 Planner / Retriever、Requested Context 可用性、预算裁剪和未注入证据 | 从准备抽屉移除这四套诊断表及其「未记录字段」占位。若本次确有影响审查的仓库准备失败，用阶段告警说明原因；文件规则自身的 Prompt 裁剪也仍归到文件规则。 |
| Finding 级补证据摘要、规则缺口诊断 | 移出准备抽屉。单条补证仍在对应 Finding 查看，跨任务缺口仍在规则缺口页面查看。 |
| 阶段状态、预检、文件审查规则 | 保留本次阶段状态和可靠的异常原因。分组 Agent 已有关联自动预检时显示其结果；有文件规则事件时显示实际采用的规则、默认回退或解析异常。任务级最新扫描保持独立标识，缺失计数不能显示成零。 |
| 历史 Standard 或 Agent 降级事件 | 保留原引擎归属和已有「高级执行记录」中的安全事件摘要。对照历史样本确认构建、检索和失败事件仍可追溯，避免为历史任务重新挂回整套表格。 |

**推进步骤**

1. 从主线任务详情打开一个只有文件规则／预检记录的 Agent 样本和一个有真实 Context Pack 事件的样本，记录所选 Review 的 `reviewKey`、阶段状态、可见区块及历史事件入口，作为改前对照。
2. 在 `context` 阶段移除上述六个区块及缺失分组的渲染，保留文件规则、预检与阶段告警。核对摘要的消费位置，只清理因此失去调用者的前端逻辑；历史事件、确定性预检与 Finding 补证仍可能消费同一事件。
3. **验收**：从正常任务详情入口做宽屏和窄屏回放。Agent 正常样本应直接看到准备结果，展开抽屉也找不到旧区块；规则回退或准备失败样本应看得到原因；无记录样本不出现空表或假零值。在 Standard、降级以及同任务多 Review 样本间切换，核对引擎归属和事件，确认不会串用另一轮 Review 的文件规则或预检。前端构建通过后可单独交付。

**非目标与授权边界**：实施范围限于准备抽屉及其专用展示逻辑。后端事件生产、Standard 开关、Finding 补证、规则缺口页面，以及 81 涉及的其他抽屉和时间轴改版，均有各自的推进边界。

**停止点与恢复**：抽屉验收通过即可结束该阶段。记录改前后对照和历史样本，必要时单独回退该前端改动；引擎切换继续按阶段一至四推进。

**本地验收（2026-11-30）**：用任务 2573 的只读接口数据打开本地构建页。改前 Agent 抽屉可见「本地仓库与 Planner / Retriever」「Finding 级补证据摘要」及「未记录字段」；改后在 1920 和 390 像素宽度均保留预检、默认文件规则与高级执行记录，旧区块和空表已移除，抽屉内容无横向溢出。基于同一响应构造仓库失败、准备详情缺失、Standard、降级及双 Review 五种变体验收，确认故障告警、历史 Context Pack 事件及按 Review 切换规则版本可用。前端构建通过，未运行单元测试。

### 阶段一 · 盘点用量，验证关闭后的影响

- **改动量等级：中**。涉及多个入口、异步作业和外部调用方，主要工作是只读盘点和受控回放。
- **用量口径**：选择正常业务周期，按项目和触发类型列出全部 AI 审查任务及实际执行 Standard 的数量。对已执行的 Standard 再分为可确认直接使用、前置降级、运行后降级和来源未确认。单列未执行记录。MR / Push 在引擎解析时得到 `AGENT_UNAVAILABLE` 后可能按 `STANDARD / STANDARD` 落库；缺 Profile 的 `SKIPPED` 也可能带 Standard 默认值。用执行事件、结果、run 和作业交叉核对，分别报去重任务数、结果数及 run 数，对无法归因的样本保留未知。
- **配置与在途盘点**：从持久化配置读取目标 Provider、项目模型映射、仅有普通 Provider 的项目，记录旧客户端、在线 Worker 和峰值队列。列出已排队、执行中、待补调、待修复复审的记录。[项目编辑器](../frontend/src/project-config/projectConfigurationModel.js) 会将 Provider 草稿置空、模型列表设为空数组，[项目保存](../backend-python/app/project_integration/repository.py) 会替换持久化映射；盘点仅使用读取操作。
- **验收**：在隔离环境使用现有开关关闭 Standard，通过手工、MR、Push 分别验证正常 Agent、不可用和失败；记录规则通知、任务终态及有多少原可完成的审查转成跳过或失败。形成项目迁移清单、容量缺口和在途作业处置清单。
- **非目标与授权边界**：不改代码、不改真实项目策略；外部调用记录与生产数据仅在获授权环境统计，输出汇总和样本 ID。
- **停止点与恢复**：有调用方未定位、在途结果无法归属或 Agent 容量缺口不可接受时，保留当前版本。结束演练后恢复隔离环境原开关。

#### 阶段一结果 · 2026-12-01

**基线。** 指定部署实际连接为 MySQL 5.7.31，使用只读事务。按库中 `review_tasks.created_at` 取 2026-11-03（含）至 2026-12-01（不含）四个完整星期，用 `task_id` 关联结果、run、作业及事件。下表的结果数是盘点时保留的结果行数，同一任务可以经历多次 run。配置和队列取 12-01 约 10:00（UTC+8）的快照。

| 入口 | 任务数 | 有 AI 结果的任务 / 结果行 | Agent run |
|---|---:|---:|---:|
| MR | 302 | 301 / 301 | 307 |
| Push | 91 | 31 / 31 | 29 |
| 手工 | 0 | 0 / 0 | 0 |
| 合计（22 个项目） | **393** | **332 / 332** | **336** |

**Standard 用量。** 14 个任务有普通审查作业、`PROVIDER_SELECTED` 和 `SAVE_RESULT`，其中 13 次发起 HTTP 请求并成功，1 次在发请求前失败。按证据可确认前置降级 1 次、运行后降级 3 次、显式直接选择 0 次，另有 10 次进入原因未确认。实际成功接管至少 3 次。23 条 `STANDARD / STANDARD` 跳过记录均有 `PROFILE_NOT_CONFIGURED`；排除这批记录后再计算普通审查用量。

| 项目 ID / 入口 | 证据与迁移关注点 |
|---|---|
| 3 / MR | #2289 前置检查 `VALIDATION_ERROR` 后尝试降级，普通作业失败；#2418 在 Agent 网络失败后由 Standard 完成。另有 6 次普通审查成功，来源未确认。#2576 是关闭降级后工作树不可用的失败样本，无 AI 结果行。 |
| 10 / Push | #2364、#2365 均有失败 run、降级排队事件和成功结果。与 #2418 的失败码同为 `AGENT_CUSTOM_NETWORK_ERROR`，退役后需由 Agent 承担这类故障的恢复。 |
| 2、34 / MR | 各 2 次普通审查成功，与项目 3 的 6 次同在 11-24。均有 HTTP 请求和保存事件，缺少能区分显式选择与准入降级的记录。 |
| 33 / Push、35 / MR | 分别有 14、9 条缺 Profile 的跳过记录；快照中两个项目均未配置默认 AI Profile。启用 AI 审查需由项目方明确配置。 |
| 其余 16 个项目 | 窗口内没有普通审查作业。用过 Standard 并产出成功结果的 4 个项目也都有 Agent 成功样本。 |

Agent 的 295 条当前结果含成功 293、部分完成 1、跳过 1；336 个 run 含成功 314、部分完成 3、失败 17、取消 2。另有 61 个任务没有 AI 结果行，其中 1 个为上述 MR 入队前失败，60 个 Push 分别因项目策略关闭（49）、变更未达阈值（7）、无 diff（2）、防抖（2）跳过。

**配置、容量和在途。** 快照中全局 AI 已启用，Standard 开关已关闭；6 个普通 Provider 已启用。35 个项目中，启用的目标配置 Provider 覆盖、项目默认 Provider 及启用的项目模型映射均为 0，6 个启用的 Profile 也没有 Provider 覆盖。4 个有普通审查成功记录的项目应保留历史和修复所需的全局连接。

- Agent 当前使用 Responses Runtime，两个近期有心跳的 Worker 都上报所需的 Responses 和上下文审查能力，当时均空闲，各 1 个槽位。按历史 Agent 作业的 `[queued_at, started_at)` 区间重建，窗口内 330 个有入队和领取时间的作业，等待峰值 2 个，中位数 0 秒、P95 约 2 秒、最长 375 秒。快照无法证明故障集中时两槽可承接全部任务。
- 在途快照：排队或运行的调度作业、运行中结果、非终态 Agent run、待补投降级、自动修复 run 均为 0。开关所在设置行最后更新时间为 11-27，只有当前开关值可核实；该时间之后创建的任务中有 Agent 成功 21、部分完成 1、缺 Profile 跳过 1 条结果。
- 已定位仓库内调用方：任务详情重试会携带原引擎和 `reviewKey`，设置页读取 Standard 预设并保存开关，生产验证示例含显式 `reviewEngine=STANDARD`。数据库未提供外部 HTTP 调用方身份；窗口内手工任务为 0 仍不足以确认外部客户端已经退出。
- 同期本地开发库（MySQL 8.0.45）仅有 6 个任务、5 个 Agent 成功结果，本地 Standard 开关开启。两套环境分别统计。

**隔离演练。** 对开、关各建一个临时 SQLite 库，经 FastAPI 手工入口及 MR / Push webhook 回放同一组合成 diff。为项目配置启用的后端 Profile、规则模板和匹配的 Push 分支与阈值。先令 Worker 离线，再用模拟 Worker 走真实心跳、领取和完成／失败 API。普通 Provider 使用模拟 HTTP 响应，钉钉禁用，核对通知落库；未调用真实模型或投递外部通知。

| 场景（每行各跑手工、MR、Push） | Standard 开启 | Standard 关闭 |
|---|---|---|
| Worker 离线 | 3 个普通审查均成功，最终结果都标为 STANDARD | 手工返回 409 `NO_REVIEW_ENGINE_AVAILABLE`；MR、Push 均落规则结果、AI 状态 SKIPPED |
| Worker 正常领取并完成 | 3 个 Agent 成功 | 3 个 Agent 成功 |
| Worker 领取后回报失败 | 3 个失败 run 均转交 Standard 并成功 | 3 个 Agent 结果均为 FAILED，任务标记 REVIEW_FAILED |

18 次回放中，开关关闭侧新增普通审查作业 **0** 个。配对的 9 个场景里，3 个正常场景继续成功，另外 6 个从模拟可成功转为 1 次拒绝、2 次跳过、3 次失败。两侧所有 MR / Push 均保留规则结果和 SKIPPED 通知记录。已读回隔离开关恢复到初值；指定部署全程只读。此对照验证切换行为，线上实际损失量须结合 10 条未知来源和外部调用方证据判断。

**阶段停止点。** 盘点快照无需处置在途作业。阶段二发布前应重新核对队列、确认外部调用方，以及项目 3、10 对网络故障失去兜底的接受度；项目 2、3、34 的 10 个未知来源结果保留原引擎归属。当前仅交付证据，未切换写路径。

### 阶段二 · 停止 Standard 写入，打通 Agent 的完整终态

- **改动量等级：大**。API 接单、异步调度、失败恢复、前端请求和修复复审共同决定一次任务能否结束；它们需要在同一切换点生效。
- **目标与范围**：按第 3 节收紧所有写入口，移除普通审查投递和降级补调，停止新建 Standard 来源的自动修复。首版零 DDL，终态历史数据原表保留。新执行的结果显式写入引擎，修正 `save_result` 新建和更新时缺值默认为 Standard 的分支；未执行记录用状态和原因表达。历史读端按原证据解释。
- **发布顺序**：先在旧版本阻止新增 Standard（含降级），查明仍会被旧恢复进程领取的作业。对已开始的作业、等待补调的 run、修复后的复审逐类核对，能自然完成的排空，其余以可审计的失败或取消结束。核对任务、子结果、租约、回调和通知后停止旧写进程，再放行新写入。若现有开关不能阻止某个入口，切换窗口同时暂停该入口及相应消费者。禁止新旧后台同时对同一条待降级记录结算。
- **在途结算**：切换窗口结束仍未完成的旧作业写明“Standard 引擎退役”及失败或取消状态。旧自动修复链保留补丁、提交和轮次记录，未完成同源复审的标明原因，只有实际完成的复审可作收敛依据。
- **验收**：按第 3 节逐项回放，核对新普通审查、降级结果和补调作业均为零。另验证以下三个易损场景，并走通规则提醒、Agent 正式结果、部分完成和自动修复闭环。
  1. 对含旧降级结果、当前 Runtime 相同且 MR 已推进的任务，分别操作“重试 AI Review”“重新执行审阅”“复制为新任务重跑”。核对拒绝发生在任何清理之前；允许的新审核对新任务 ID、实际 SHA，以及原链接、逐条结果、Findings、预览、进度和通知关联。
  2. `recover_stale_running_reviews_on_startup` 当前按 Provider 超时阈值筛选旧的 RUNNING 结果。用结果已超阈值但租约仍有效的 Agent 任务重启，验证继续运行；用领取后掉线、租约耗尽和重复回调验证按 Agent 规则收尾。对照 run、result、任务状态与通知。
  3. 在带有旧 Provider 和模型映射的项目仅修改通知或记忆设置，比较保存前后的映射，并验证历史 Finding 修复预览实际解析出的 Provider。确需迁移的映射先记录来源和去向。
- **非目标与授权边界**：实施覆盖前后端与恢复契约，沿用原有 Worker 执行协议；仅在回调兼容性确有需要时联动 Worker。此阶段不删除物理列或历史记录。
- **停止点与恢复**：可以停在“全量新流量走 Agent、老结果可读”的版本。上述入口若分批对外开放，会出现页面报成功、后台又转入 Standard 的中间状态，故作为一个切换单元。回退时先停接新流量并结算新版本已接任务，再恢复上一套兼容的应用和配置，按任务 ID 核对重复执行。

#### 阶段二交付与验收 · 2026-12-01

**发布前业务确认（2026-12-01）。** 用户确认，指定部署除平台页面和 GitLab webhook 外，没有其他调用审查平台 API 的脚本、CI 或系统。项目 3 的 MR、项目 10 的 Push 均接受永久移除 Standard 兜底：Agent 执行中遇到网络故障且最终未恢复时，AI 审查记为失败，规则审查结果保留。发布窗口另定，届时复查排队、执行中、待降级补调和待修复复审的记录；如有无法自然结束的旧任务，按任务 ID 核对影响后决定延期或按退役原因结算。

**写入契约。** 手工入口继续接收 `projectId`、`profileCode`、目标类型、提交、文件、diff 和指令。可省略引擎或指定 `reviewEngine=AGENT`。重试支持无请求体或当前 Runtime 的 `reviewKey`。显式 Standard 和设置开关写入返回 409 `STANDARD_REVIEW_RETIRED`，旧 Provider、模型或错误目标键返回 400。Worker 离线时手工入口返回 409 `AGENT_REVIEW_UNAVAILABLE`。MR / Push 在准入跳过时保留规则结果及原因，入队异常记录失败；领取后的故障由 Agent 自身结算。缺 Profile 或安全过滤全部文件时，新跳过结果的 `effectiveEngine=NONE`。已完成的历史结果沿用原标识。

**历史新审。** 对含 Standard、降级或未知来源结果的 GitLab 任务，原地重跑及 AI 重试均在清理前拒绝。页面提供“按原提交新建 Agent 审查”，MR 另有“按当前 MR 提交新建 Agent 审查”。`GET /api/review-tasks/{id}/rerun-source?version=original|current` 返回 `version/baseSha/headSha`；用户核对后，将这三个字段 POST 到原 `/rerun` 入口。服务端复核版本、固定提交的 diff 和 Agent 工作树 HEAD，再用独立手工 AI 任务执行。版本已变化、原始 SHA 缺失、GitLab 差异不完整时均可见错误。普通 GitLab 任务原有无请求体复制入口继续可用。

**配置与在途。** 设置页分别维护 Agent Runtime 与修复 Provider。创建修复连接使用 `/api/code-quality-review-providers`；旧 `/api/review-model-connections` 的 Standard 写入返回 409。阶段二 GET 设置兼容返回 `standardReviewEnabled=false`，旧物理列保留到阶段四。项目编辑器省略未编辑的 Provider 和模型映射，后端保留目标配置、项目默认 Provider 以及原映射行。启动结算仅处理未结束的旧普通审查作业、旧普通结果和与失败降级 run 关联的在途结果，记录退役原因；旧进程须先退出。Agent 有效租约继续由 Worker 心跳和领取规则管理。

| 隔离验收 | 观察到的结果 |
|---|---|
| FastAPI 手工、MR、Push × 离线、成功、领取后失败 | 手工离线 409；两条自动入口保留规则结果及通知记录；正常三条均成功，失败三条均记录 Agent 失败。重复回调返回幂等。新增普通审查作业、降级作业均为 0。 |
| 重启、租约、凭据、分组 | 已超旧 Provider 阈值的 RUNNING 结果在重启后保留。租约耗尽、凭据错误、超时和取消分别收尾。分组回放覆盖重领、保留有效 Finding 的部分完成、零覆盖失败和重复完成回调。注入旧在途作业后连跑两次恢复，仅结算一次。 |
| 历史与修复配置 | 构造相同 Runtime 的降级结果，保留 Finding 和修复预览，再推进 MR。无请求体重试、带键重试及原地重跑均拒绝；原版与当前版各建独立任务，原任务、规则结果、AI 结果、预览、进度、通知和 run 逐行一致。仅改提醒配置时旧模型映射与两级 Provider 保持一致，强制重新生成历史预览时使用原结果 Provider。 |
| 自动修复 | 临时 Git 仓库应用补丁并创建真实提交，通过同 Runtime 的领取及完成 API 复审。紧急项降至 0 后，仅创建一次模拟修复 MR 并进入待审批；旧 Standard 来源未生成修复候选。 |
| 取消与版本校验 | 排队时取消，以及领取后请求取消并等到租约过期，两种情形均得到作业 SKIPPED、run CANCELLED、审查结果 SKIPPED；再次恢复处理数为 0。GitLab 比较超时、返回其他提交、MR 版本标记 overflow 时均拒绝按该版本发起新审。 |
| 页面与静态检查 | 本地构建页在仅提供 Agent 预设的条件下加载模型设置和修复连接弹窗；历史任务菜单展示确认 SHA，并携带所选版本创建新任务。前端 build、变更 Python 文件 Ruff、语法编译和差异检查通过。 |

**复核与发布边界。** 在隔离库重做时，配置启用的项目/Profile、可匹配的 Worker、同一份固定提交 diff，分别发送手工、MR、Push，按任务 ID 对照调度作业、run、正式结果及通知；再对同一领取凭据重复发送完成或失败回调。历史复制应比较完整 SHA 与源任务关联行。该次演练使用临时 SQLite、本地 Git、模拟 Worker／模型／GitLab 响应，钉钉关闭。未运行单元测试。跨版本 MySQL 实例发布、开关操作和真实外发仍需发布窗口授权；依本节发布顺序先排空旧写端，核对在途归属，再启动新版本。下一阶段是删除已退出写路径的专属实现。

### 阶段三 · 删除专属实现，验收共享能力与历史读端

- **改动量等级：中**。前一步已经停止写入，本阶段按调用者跨模块清理，可按执行器、配置页面和历史读端分别核验。
- **目标与范围**：物理移除 Standard 审查入口下的执行函数、专用 HTTP 审查请求、Prompt、结果解析、专用 Provider job、降级分支、预设及过渡写适配。清理引擎专用设置、页面、演示数据和示例请求，更新仍指导部署或调用的文档。修复连接保留清楚的用途及配置入口。历史显示优先用通用结果和事件组件。
- **设置页撤除顺序**：[模型设置页](../frontend/src/App.jsx) 当前用同一组 `Promise.all` 加载 Agent 和 Standard 预设。先移除页面对 Standard 预设的必需请求，再撤除后端对应能力。用已撤除该端点能力的后端打开设置页，验证 Agent Runtime、Profile 和修复 Provider 可加载、保存，旧 Standard 写请求按协议拒绝。
- **验收**：反查第 2 节的符号和调用者。分别走人工修复预览、自动修复补丁及 Agent 同源复审、Finding 定向补证、Agent 本地取证、规范记忆和评级设置。打开历史直接 Standard、先 Agent 后降级、多模型与早期缺字段任务，核对详情、通知跳转和统计；在新 Agent 任务中检查流程抽屉只显示真实事件。
- **非目标与授权边界**：不改变评级规则、历史回放口径，不将 81 的页面改版作为依赖。只删确认没有其他调用者的代码；不删除共享的 Provider 表、密钥或整套 Context Pack。
- **停止点与恢复**：活跃代码只有 Agent 审查写路径，历史和共享功能验收完毕后可以独立发布。代码回退到阶段二仍保持单引擎写入。

#### 阶段三交付与验收 · 2026-12-01

- 删除普通审查执行器、三种协议的审查请求构造、模型结果解析、Prompt 审计写入和专属 Context Pack 调度。只读历史模板继续按已记录的版本重建当时的指令。保留 Agent 重试的固定提交语义、补证用的 Context Pack、修复任务队列和三种协议的补丁请求。
- 设置页撤下 Standard Prompt 预览和旧引擎配置，只提供 Agent Runtime 和修复连接。预设查询限 `reviewType=AGENT`（Standard 返回 400）；原 Profile 的 `rendered-prompt` 路由移除（404）；设置响应移除 `standardReviewEnabled`。显式 Standard 连接或开关写入仍返回 409。新请求携带启用的 `comparisonMode` 返回 400。项目编辑器撤下旧引擎独占的批量修复预览选项，已有配置留在原表。
- 隔离 FastAPI 回放覆盖手工、MR、Push 的离线、成功和失败九组场景，新增 Standard 作业为 0。保留部分结果、取消、重领和重复回调的行为。用模拟 HTTP 验证 Responses、Anthropic Messages 和 Chat Completions 修复 Provider 均产出预期补丁；自动修复走通真实本地 Git 提交、同 Runtime 复审和模拟 MR 待审批。
- 共享能力验收覆盖创建 Runtime、保存 Profile 和评级、发布并召回 `STANDARD` 规范记忆，以及单个历史 Finding 的定向补证。补证复用临时工作树和真实 Context Pack，模拟工作树准备；Agent 的分组回放另行验证本地取证、部分覆盖和行锚点。
- 在同一任务构造直接 Standard、降级及引擎缺失的三个结果，查询详情、按键读取旧 Prompt、核对观测统计。构建后的 Chrome 页面按通知链接的 `reviewKey` 选中各自的子结果；Agent 阶段抽屉按自身事件展示。历史统计仍包含 Standard 和降级，新合成演示只包含 Agent 样本。
- Python 静态检查、语法编译、前端构建和差异检查通过。按仓库约定未修改或运行单元测试；仓库中仍有断言旧预览接口和旧执行器存在的测试用例。验收使用临时 SQLite、本地 Git、模拟模型及 GitLab 响应，未发布或变更部署。数据库旧列、既有迁移和原始历史结果留到既定的阶段四边界核验。发布窗口仍须复查在途作业。

### 阶段四 · 清理存储默认值与专属配置，完成退役

- **改动量等级：大**。包含 MySQL 5.7 兼容迁移、已有部署升级和旧二进制回滚边界；应用停止依赖旧列是安全执行 DDL 的前提。
- **目标与范围**：应用退出旧开关的 ORM 映射、读写与自动补列后，用向前迁移仅删除 `code_quality_review_settings.standard_review_enabled`。保留既有迁移，核对 `migrate.py` 对 V64 的处理。若同时清理 `code_quality_review_results.requested_engine`、`effective_engine` 的数据库默认值，只调整默认值，先核实结果写端、ORM 及两处运行时补列定义一致。这两列和 `agent_review_runs` 的两列引擎标识继续保存原值。无需搬表、批量回填或删除历史结果。
- **验收**：在隔离库用实际后端连接核对 `SELECT VERSION()`；用 MySQL 5.7 分别演练空库全迁移、带历史结果库升级，以及升级后再次启动。对比最终列、默认值、结果归属、记录数和索引；重跑一次正常 Agent 审查和历史详情读取。验证备份恢复及切回旧应用所需的 schema。
- **非目标与授权边界**：本阶段仅清理退役配置，历史审计列、在用修复连接和数据保留政策不在删除范围。真实库执行前须具备对应发布授权及已验证的恢复材料。
- **停止点与恢复**：未通过升级或恢复演练时停在阶段三。删除列和旧二进制兼容性紧密关联，先部署不依赖旧列的版本，确认旧进程退出，再独立执行迁移。DDL 后回退须先恢复所需列、默认值和原配置数据，再回退应用。

#### 阶段四交付与验收 · 2026-12-01

V73 删除 `code_quality_review_settings.standard_review_enabled`，并将 `code_quality_review_results` 的 `requested_engine`、`effective_engine` 的新增记录默认值改为 `UNKNOWN`。正式写端继续显式传入两列；ORM 建表与两处运行时补列使用同一默认值。迁移仅执行 DDL，保留历史引擎值、结果和关联键。旧开关已退出 ORM 和启动补列，旧字段写请求仍返回 409。V64 及其兼容检查继续用于重建旧版本。

| 隔离演练 | 结果 |
|---|---|
| 空库与分步上线 | 通过后端 SQLAlchemy 连接执行 `SELECT VERSION()` 得到 `5.7.44`。空库完成 V1～V73 并通过 `verify`。另一座 V72 库先用新应用完成 Agent 任务；普通 `apply` 保留开关并报告 `pending=V73`。 |
| 历史与故障恢复 | V72 库含直接 Standard、降级、Agent、来源未知四种结果，旧开关取非默认值 0。模拟两条 DDL 已生效、账本写入前中断；用目标库脚本显式重跑，V73 登记一次，再次执行无待办。按列核对 schema 仅有上述三处差异。45 张业务表除退役列外逐行一致，314 项索引列定义一致。 |
| 重启与审查 | V73 上两次进入 FastAPI 启动生命周期，读取设置和历史结果均成功，旧列未被重建。重启后又走通手工 Agent 入队、模拟 Worker 领取和成功回调，结果两列均为 `AGENT`。 |
| 备份回退 | 用 MySQL 5.7 的 `mysqldump --single-transaction` 备份 V72，并恢复至第三座空库。逐行数据和索引一致，开关恢复为 0，两列默认值恢复为 `STANDARD`。阶段三代码 `836d4f7` 通过 V72 账本校验，实际启动并读取了原配置和四类历史结果。 |

隔离演练使用本机临时容器、合成记录及模拟 Worker，期间未连接指定部署。真实窗口的切换、核验与回退步骤见[部署指南](42-development-deployment-and-validation-guide.md#standard-review-退役的-v73-迁移)。

## 5. 最终验收口径

1. 对活跃后端、前端、脚本、示例及契约用例检索 `standardReviewEnabled`、`standard_review_enabled`、`STANDARD_FALLBACK`、`STANDARD_HTTP`、`schedule_agent_standard_fallback`、`run_provider` 和引擎枚举 `STANDARD`，并从正常入口反查调用链。每个保留命中须有用途，例如历史读协议、迁移重建、拒绝无效输入用例或规范记忆。旧执行器、永远关闭的分支和可重新开启的配置均应为零。
2. 用同一组固定提交覆盖手工、MR、Push、历史重试、Worker 失败恢复和修复复审，记录任务 ID、run、result、通知及预期终态。区分“无 Finding”“未执行”“部分覆盖”和“失败”。公开接口、设置页面及实际执行三者一致。
3. 与阶段一的相同口径比较上线后的 Agent 完成率、因不可用跳过的数量、失败原因及排队时长，注明时间窗和样本量。生产数据未核对前只记录本地或隔离环境验收结果。
