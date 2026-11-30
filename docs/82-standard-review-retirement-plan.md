# 82 · Standard Review 引擎退役推进方案

2026-11-30。阶段零已在本地 main 工作树实施并通过浏览器回放，阶段一至四待实施。本方案按 `main@1a38c74` 核对 Python 后端、任务恢复、React 前端和数据库，可独立于 81 号布局改动实施。

**首项交付是清理任务详情 → Review 流程 →「审查准备」抽屉中的 Standard 布局。** 这项前端改动可在当前双引擎版本上单独验收和发布。阶段一的用量盘点可并行进行，抽屉清理无需等待盘点结论或后端停写。

## 1. 决策与规模

**完整退役的改动量为大。** 建议停止投资第二套 AI 审查引擎，保留规则识别与提醒卡片，正式 AI Review 统一走 Agent。单关 `standardReviewEnabled` 可以观察没有 Standard 接管时的运行情况，但开关、执行器、后台补调、管理接口和旧默认值都还在。真正的工作量集中在三处：让所有入口和恢复路径都遵守同一终态，保住使用同一 Provider 的修复能力，以及让旧任务继续按原始结果解释。

目标是仓库中没有可运行或可重新启用的 Standard Review，也没有失去调用者的实现、配置、入口和示例。旧任务的引擎标识、审计事件和已发布的迁移仍有读取或重建用途。按历史数据保留并可查看来设计；若要求连历史标识也消失，需要另行决定归档范围、停读时间和数据处置。

源码只能证明哪些路径可达。线上直接使用量、Agent 不可用时由 Standard 接住的数量、旧客户端以及 Worker 容量均待阶段一盘点；现有布局或 Finding 验收样本不能用来估算这部分流量。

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
| 持久化与启动补列 | [V42](../backend-python/migrations/bootstrap_sql/V42__agent_review_production_validation.sql) 为结果及项目组引入默认值，[V46](../backend-python/migrations/bootstrap_sql/V46__fixed_agent_review_project_group_policy.sql) 调整项目组默认策略，[V64](../backend-python/migrations/bootstrap_sql/V64__standard_review_switch.sql) 增加开关。[迁移器](../backend-python/app/migrate.py) 有 V64 专用检查，Agent 仓储也有运行时补列逻辑 | 同步清理 ORM、repository、默认值和运行时建表补列。历史结果的 requested/effective engine 是审计数据；只删除已退出全部读写路径的配置列。新建库和现有库升级到同一终态 |

## 3. 切换后的行为契约

| 场景 | 目标行为与可见证据 |
|---|---|
| 新手工审查、重试 | 合法请求只入 Agent 队列；不可用时返回有原因的错误。显式 `reviewEngine=STANDARD` 或指定旧 Standard 目标的请求在写任务、扣预算或外发源码前返回 4xx。旧任务可查看；用户明确发起一次新的 Agent 审查时，重新校验访问权限、固定提交及 Runtime，新结果可与旧结果区分。旧任务无请求体重试若会产生歧义则拒绝 |
| 自动 MR / Push | 保留全局、项目、Profile 和规则提醒链。符合策略且可运行才创建 Agent 作业。未开始执行的准入跳过记录原因；入队或执行异常留下失败证据。规则卡片、通知和任务落库仍能独立完成 |
| Agent 故障与恢复 | Worker 离线、凭据失败、领取过期、运行超时、取消、部分覆盖及所有组无有效结果分别核对。按现有重领规则恢复同一 Agent 作业或结束；重放回调、重启 Backend 后只产生一份正式终态及相应通知。部分完成保留有效 Findings 与未覆盖范围；无有效结果不能记为“审查通过、零问题” |
| 旧写端和配置端 | 手工与重试当前接收 dict；设置 schema 接受额外字段。变更前明确正常请求字段和错误协议，防止删除字段后仍返回假成功。旧 Standard 连接／预设写请求拒绝，通用设置仍可保存，保留合法的 Agent 及修复操作。按同一发布单元更新前后端和调用示例；任何过渡适配写明撤除版本 |
| 历史、统计与修复 | 保存原 `requestedEngine`、`effectiveEngine`、`reviewKey`、结果、修复和通知关联；历史缺字段按旧版本可证语义解释，无法判断则显示来源未知。跨切换日的对照按时期、任务及引擎计数，区分 Agent 跳过、执行失败及曾由 Standard 接管。旧快照不能自动换引擎复审或据此宣告修复成功 |

## 4. 分阶段推进

本次实施范围为阶段零。真实环境的停写、排空、部署、凭据变更和数据库操作随对应发布另行安排。

### 阶段零 · 优先移除「审查准备」抽屉中的 Standard 布局

**改动量等级：小**。改动集中在任务详情的一个阶段抽屉，复用现有 Review 事件、阶段状态和历史记录入口，无需变更接口。

**现状与目标。** 主线的 `ReviewStageDrawerContent` 在 `stage.id === 'context'` 时挂载 `ContextStageDrawerDetails`。`buildReviewJourneyContextDetails` 收到单个 `FILE_RULES_RESOLVED` 事件即可返回详情，因此一次只记录了文件规则的 Agent Review 也可能出现「未记录字段（N 组）」，展开后能看到整套 Standard 诊断表。目标是让用户打开抽屉就能判断本次 Review 准备是否就绪、用了哪些规则、哪里失败。[抽屉渲染](../frontend/src/App.jsx) · [事件与详情组装](../frontend/src/reviewJourney.js)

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
- **目标与范围**：选择覆盖正常业务周期的时间窗，按项目、触发类型统计全部 AI 审查任务数、直接 Standard 数、Agent 前置与运行后降级数。另报 distinct task 和 result/run 数以识别多模型重复计数。列出原因、峰值队列、在线 Worker、用到旧请求字段的客户端、仅有普通 Provider 的配置，以及待运行／待补调／待修复复审的记录。未获得的指标标“未知”。
- **验收**：在隔离环境使用现有开关关闭 Standard，通过手工、MR、Push 分别验证正常 Agent、不可用和失败；记录规则通知、任务终态及有多少原可完成的审查转成跳过或失败。形成项目迁移清单、容量缺口和在途作业处置清单。
- **非目标与授权边界**：不改代码、不改真实项目策略；外部调用记录与生产数据仅在获授权环境统计，输出汇总和样本 ID。
- **停止点与恢复**：有调用方未定位、在途结果无法归属或 Agent 容量缺口不可接受时，保留当前版本。结束演练后恢复隔离环境原开关。

### 阶段二 · 停止 Standard 写入，打通 Agent 的完整终态

- **改动量等级：大**。API 接单、异步调度、失败恢复、前端请求和修复复审共同决定一次任务能否结束；它们需要在同一切换点生效。
- **目标与范围**：按第 3 节收紧写契约，迁移第一阶段识别的调用方和配置页面。取消新建、显式重试、MR/Push 及前置降级中的普通审查投递；改造后台领取、过期、失败和补调扫描；旧来源自动修复停止新建。保持当前数据库兼容旧版本。
- **发布顺序**：先在旧版本阻止新增 Standard（含降级），查明仍会被旧恢复进程领取的作业。对已开始的作业、等待补调的 run、修复后的复审逐类核对，能自然完成的排空，其余以可审计的失败或取消结束。核对任务、子结果、租约、回调和通知后停止旧写进程，再放行新写入。若现有开关不能阻止某个入口，切换窗口同时暂停该入口及相应消费者。禁止新旧后台同时对同一条待降级记录结算。
- **验收**：按第 3 节逐项回放；额外模拟领取后掉线、后台重启和重复回调。新产生的普通 Provider 审查作业、降级结果、补调作业均为零。对照一次规则提醒、Agent 正式结果、部分完成及 Agent 自动修复闭环。
- **非目标与授权边界**：实施覆盖前后端与恢复契约，沿用原有 Worker 执行协议；仅在回调兼容性确有需要时联动 Worker。此阶段不删除物理列或历史记录。
- **停止点与恢复**：可以停在“全量新流量走 Agent、老结果可读”的版本。上述入口若分批对外开放，会出现页面报成功、后台又转入 Standard 的中间状态，故作为一个切换单元。回退时先停接新流量并结算新版本已接任务，再恢复上一套兼容的应用和配置，按任务 ID 核对重复执行。

### 阶段三 · 删除专属实现，验收共享能力与历史读端

- **改动量等级：中**。前一步已经停止写入，本阶段按调用者跨模块清理，可按执行器、配置页面和历史读端分别核验。
- **目标与范围**：物理移除 Standard 审查入口下的执行函数、专用 HTTP 审查请求、Prompt、结果解析、专用 Provider job、降级分支、预设及过渡写适配。清理引擎专用设置、页面、演示数据和示例请求，更新仍指导部署或调用的文档。修复连接保留清楚的用途及配置入口。历史显示优先用通用结果和事件组件。
- **验收**：反查第 2 节的符号和调用者。分别走人工修复预览、自动修复补丁及 Agent 同源复审、Finding 定向补证、Agent 本地取证、规范记忆和评级设置。打开历史直接 Standard、先 Agent 后降级、多模型与早期缺字段任务，核对详情、通知跳转和统计；在新 Agent 任务中检查流程抽屉只显示真实事件。
- **非目标与授权边界**：不改变评级规则、历史回放口径，不将 81 的页面改版作为依赖。只删确认没有其他调用者的代码；不删除共享的 Provider 表、密钥或整套 Context Pack。
- **停止点与恢复**：活跃代码只有 Agent 审查写路径，历史和共享功能验收完毕后可以独立发布。代码回退到阶段二仍保持单引擎写入。

### 阶段四 · 清理存储默认值与专属配置，完成退役

- **改动量等级：大**。包含 MySQL 5.7 兼容迁移、已有部署升级和旧二进制回滚边界；应用停止依赖旧列是安全执行 DDL 的前提。
- **目标与范围**：逐列列出当前读者、写者和保留理由。用向前迁移删除 `standard_review_enabled` 等确认专属且没有消费者的列，审查项目组引擎配置及结果列默认值。历史结果显式保留原引擎，新结果由写端显式赋值。核对 `migrate.py` 对旧迁移的判断和仓储运行时补列，避免重启重建旧默认。保留既有版本迁移文件。
- **验收**：在隔离库用实际后端连接核对 `SELECT VERSION()`；用 MySQL 5.7 分别演练空库全迁移、带历史结果库升级，以及升级后再次启动。对比最终列、默认值、结果归属、记录数和索引；重跑一次正常 Agent 审查和历史详情读取。验证备份恢复及切回旧应用所需的 schema。
- **非目标与授权边界**：本阶段仅清理退役配置，历史审计列、在用修复连接和数据保留政策不在删除范围。真实库执行前须具备对应发布授权及已验证的恢复材料。
- **停止点与恢复**：未通过升级或恢复演练时停在阶段三。删除列和旧二进制兼容性紧密关联，先部署不依赖旧列的版本，确认旧进程退出，再独立执行迁移。DDL 后回退须先恢复所需列、默认值和原配置数据，再回退应用。

## 5. 最终验收口径

1. 对活跃后端、前端、脚本、示例及契约用例检索 `standardReviewEnabled`、`standard_review_enabled`、`STANDARD_FALLBACK`、`STANDARD_HTTP`、`schedule_agent_standard_fallback`、`run_provider` 和引擎枚举 `STANDARD`，并从正常入口反查调用链。每个保留命中须有用途，例如历史读协议、迁移重建、拒绝无效输入用例或规范记忆。旧执行器、永远关闭的分支和可重新开启的配置均应为零。
2. 用同一组固定提交覆盖手工、MR、Push、历史重试、Worker 失败恢复和修复复审，记录任务 ID、run、result、通知及预期终态。区分“无 Finding”“未执行”“部分覆盖”和“失败”。公开接口、设置页面及实际执行三者一致。
3. 与阶段一的相同口径比较上线后的 Agent 完成率、因不可用跳过的数量、失败原因及排队时长，注明时间窗和样本量。生产数据未核对前只记录本地或隔离环境验收结果。
