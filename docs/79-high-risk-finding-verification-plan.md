# 79 高风险 Finding 取证与复核修正方案

2026-11-30，两阶段已实现并完成本地链路验收；真实模型对照和生产启用待验证。本专题承接 [71 号路线](71-review-engine-improvement-plan.md) 和 [74 号事实复核](74-agent-review-fact-check-rollout-plan.md)。先用固定样本验证提示词对首审误判的影响，再用独立样本验证从正式结果移除已证伪 Finding。复核继续使用已有组内 diff；本期范围不含新增复核补证能力。

## 1. 任务 2575 的故障依据

固定样本为 swdcloud MR !1767，base `392cccc9c7c8126c00e499c66bd21a4ee1a53c6a`，head `9dc75f41bed5bcacdddd7723dc6adca58640d015`，Agent run 1119。第 25 组审 7 个文件，首遍 17 轮后提交 1 条 `MAJOR / HIGH / SUFFICIENT`。末轮上下文估算 62,906 Token，未记录强制收尾。随后独立的复核请求估算 5,386 Token，返回 `NEEDS_CONTEXT`。次遍 9 轮查遗漏，新增为零，按 `NO_NEW_FINDINGS` 结束。轮次记录不足以还原逐轮读取的全部文件。[任务](http://ai-review.ihere.net/tasks/2575) · [第 25 组逐遍记录](http://ai-review.ihere.net/api/review-tasks/2575/code-quality-progress?view=groupPasses&reviewKey=agent-runtime-agent-custom-ec25e902b9a8&runId=1119&claimAttempt=1&groupId=25)

首审证明了查开关和构造 APP 消息分别使用两套编号，却把“设置以 APP 投递类型为键”作为前提。实际设置以服务类型建行，到期为 1、升级为 2；每行分别保存 APP、邮件和 PC 开关。两个策略在查询处传入的值正是 1、2。按原建议换成投递编号 3、10，会让到期提醒读到轨迹回放的开关，升级提醒找不到配置。[服务类型](http://192.168.100.88:19523/huangjinjian/swdcloud/-/blob/9dc75f41bed5bcacdddd7723dc6adca58640d015/alarm-service/src/main/java/com/swd/ljdw/alarm/constant/ServicePushTypeEnum.java#L9) · [配置生成](http://192.168.100.88:19523/huangjinjian/swdcloud/-/blob/9dc75f41bed5bcacdddd7723dc6adca58640d015/alarm-service/src/main/java/com/swd/ljdw/alarm/service/impl/ServicePushRuleServiceImpl.java#L123) · [开关读取](http://192.168.100.88:19523/huangjinjian/swdcloud/-/blob/9dc75f41bed5bcacdddd7723dc6adca58640d015/cloud-commons/src/main/java/com/swd/ljdw/commons/util/ServicePushUtils.java#L20)

74 的复核请求只带所在组 diff 和原 Finding 的部分字段。主审的取证历史、证据清单及上下文摘要没有随请求传入；裁决附在原 Finding 上。现有定向补证入口读取**首审**的 `contextStatus`，只接受 `PARTIAL / INSUFFICIENT`，随后生成 Context Pack 并记录检索结果。本例首审填了 `SUFFICIENT`，复核疑问既不会进入该入口，也不会交回次遍主审。[复核输入与证据校验](../backend-python/app/agent_review_spike/fact_check.py) · [组内新增判断](../backend-python/app/agent_review_spike/grouped.py) · [补证资格与执行](../backend-python/app/code_quality/service.py)

## 2. OCR 对照与采用范围

对照 Alibaba Open Code Review 固定版本 `d4f568f`。平台采用与其一致的 70 份文件规则正文和路径映射；整套检查清单重写、普遍增加审查遍数均排在本专题范围之外。

| 环节 | OCR 机制 | 79 的取舍 |
|---|---|---|
| 规则与主审 | 按路径解析 CLI、项目、用户和内置规则。Plan 为风险写出待验证的问题与工具用途，主审可查相关源码。 | 采用“先明确待证前提，再查证”的方法。平台 Profile 管业务关注点，引擎管取证范围和提交协议。保留 Standard 与 Agent 的能力差异。 |
| 复核与加审 | 独立请求只看组内 diff 和新增评论，默认保留；仅对符合删除条件的评论执行过滤，对并发、行为兼容等主题设保护。后续主审继续查遗漏。 | 保留三种裁决，只从正式结果移除带有效明确反证的 `CONTRADICTED`。`NEEDS_CONTEXT` 保留原 Finding 及复核说明，次遍继续查遗漏。 |
| 其他模板 | OCR 另有重定位、压缩、全仓 Scan 和 Behavior 分析等模板。 | 保留平台的固定提交定位、预算、Review Card、修复预览和自动修复契约。借鉴 Behavior 追踪调用方与消费者的要求。 |

[OCR 主审与计划](https://github.com/alibaba/open-code-review/tree/d4f568f/internal/config/template/prompts) · [OCR 复核判据](https://github.com/alibaba/open-code-review/blob/d4f568f/internal/config/template/prompts/review_filter_task_user.md) · [OCR 复核后的调度](https://github.com/alibaba/open-code-review/blob/d4f568f/internal/agent/agent.go#L1585)

## 3. 优先级一 · 统一 Profile 职责和高风险取证要求

**改动量等级：中**。涉及已保存的 Profile、两种审查引擎的提示词组装和历史版本回放，沿用现有输出契约。

- **目标与范围**　以实际渲染的请求为准核对 6 个线上 Profile。后端旧 Profile 的摘要与 2575 快照匹配，其“只审查用户提供的 diff”容易混淆报告范围与取证范围。将其明确为“只报告本次变更引入的问题，可结合可用上下文核实”。Android 保留生命周期、权限、ANR 等业务要求，清理与平台 Review Card 冲突的审批结论和重复 JSON 定义。Standard 说明可用材料，Agent 说明只读工具；在共享定级说明中要求高风险给出可达触发条件和实际后果。
- **首审判例**　对“类型、配置键或字段用错”，核对定义或写入、查询或消费、实际取值及失败条件。方法名相异、常量数值不同可以引导检索。判断漏推时须说明哪种已保存配置会使哪次投递被跳过。对证据仍不充分的情况沿用上下文与置信度字段。
- **兼容与非目标**　只对与已知旧默认精确匹配的配置应用默认升级；自定义 Profile 逐条提供文案差异，保留项目自定义检查项。新指令使用可区分的版本标识，历史请求按原版本回放。此阶段不调整复核、计数和门禁。
- **验收、授权与停止点**　先在本地或隔离环境核对两种引擎的渲染请求与历史回放，再按第 5 节做同模型的新旧提示词对照。只统计首遍提交、尚未应用复核的 Findings。改进不稳定或真问题召回下降时，停在本阶段检查原因。生产 Profile 编辑与真实 Provider 回放按已有授权执行；回退使用原指令版本及对应 Profile 原文。

[内置 Profile 与旧默认识别](../backend-python/app/code_quality/repository.py) · [共享定级](../backend-python/app/review_severity.py) · [提示词回放](../backend-python/app/review_prompt_metadata.py)

## 4. 优先级二 · 从正式结果移除已证伪 Finding

**改动量等级：大**。正式卡片、门禁、通知、修复入口与详情共同消费有效结果；同一批次切换口径才能避免页面已撤销而通知或修复仍执行。

- **先验证误伤**　复用 74 的人工标注评估。在隔离环境先对照“按新口径会排除哪些 Finding”，逐条检查被判反证的高风险及已知真问题；记录误删数与样本分母、仍存疑数。样本不足、真问题被错删或证据引用失效时，停在评估与人工可见的裁决。
- **生效规则**　只有 `COMPLETED / CONTRADICTED` 且反证通过现有冻结 diff 的路径、侧与行段校验时，才从新审查的正式风险结果移除。保留原始 Finding、指纹、反证与裁决供审计。`KEEP`、`NEEDS_CONTEXT`、复核失败或跳过、无效引用均保留原 Finding 和原严重度，门禁沿用现有策略；历史结果按原版本读取。
- **下游一致性**　统一从有效结果得出卡片条目、风险数量与最高级别，并对照任务详情、门禁、钉钉摘要和修复入口。已排除项不可作为修复预览或自动修复的目标。使用稳定 Finding 身份保持审计与反馈关联；检查排除第一条及排除全部时的索引、摘要和终态。旧结果按当时版本读取。
- **验收、授权与停止点**　先在隔离环境验证有效项、待核实项和已排除项的端到端对账，再以人工标注结果决定是否另行安排生产启用。非目标为物理删除、追溯改写历史通知或自动重跑历史任务。回退新任务的结果消费策略，保留已有审计记录。

## 5. 固定样本与对照口径

首审 A/B 固定 base/head、文件分组、模型及推理配置、规则、工具权限和预算，只切换新旧提示词组合。人工标签和判例答案只用于评分。逐样本记录误报是否出现及其等级、真问题是否检出；降级与消除分开统计。对受模型波动影响的样本做配对重复，列出运行次数、误报次数和真问题命中数。单一 MR 的结果只支持对该样本的结论；若要判断总体趋势，加入未用于拟定提示词的人工标注样本。过滤验收另用相同的冻结 Finding 和复核裁决对比消费结果。

| 样本 | 验收方法与预期 |
|---|---|
| 2575 第 25 组，APP 提醒误报 | 在过滤前比对两版首审是否报出“APP 开关类型用错”，并核对证据。若原样回放历史 `NEEDS_CONTEXT`，预期正式结果继续保留该项。 |
| 同一任务，高风险列表第 5 条“展示记录将已提交批次覆盖回未填写” | 核对展示读到状态 0、提交按状态更新为 1、展示按主键写回旧实体的交错。真实并发风险继续进入有效结果；同一组是否新增其他 Finding 不影响该条判断。[展示与提交代码](http://192.168.100.88:19523/huangjinjian/swdcloud/-/blob/9dc75f41bed5bcacdddd7723dc6adca58640d015/device-service/src/main/java/com/swd/ljdw/device/service/impl/RenewalRemindServiceImpl.java#L131) |
| 冻结 diff 中同一路径在访问列表首项前已有空集合返回，Finding 却声称缺少保护 | 用这条明确反证独立验收过滤：有效 `CONTRADICTED` 退出正式风险结果且审计可查；把反证改为错侧或越界时应保留。分别核对卡片、计数、门禁、通知和修复入口。 |

每阶段记录固定提交、Profile 与指令版本、模型或替身、实际可见证据、逐条裁决和风险计数。历史 2575 提供输入与人工判例；改后回放结果、真实 Provider 成本及生产启用状态在实际执行后登记。

## 6. 实施与验证记录 · 2026-11-30

### 首审提示词与线上 Profile

Standard 和 Agent 的 V3 共同要求在 `evidence` 中证明高风险所依赖的前提、可达条件和具体后果。Standard 仅能使用请求内材料；Agent 沿用各执行模式已有的源码工具和收尾预算。分组首审继续保留过滤前的提交记录。已将 V1/V2 的平台回放文本与基线 `8906978` 逐字对照；V3 回放可区分普通 Agent、上下文审查及带候选定位的上下文审查。 [平台指令](../backend-python/app/review_severity.py) · [回放版本](../backend-python/app/review_prompt_metadata.py)

只读核对线上六份 Profile。Web、iOS、跨端和文件规则 Profile 原文均与仓库默认一致。后端和 Android 都未命中已发布旧默认的精确指纹。后端文本比 SQL V16 的 `openai_instructions` 少了最后一条测试缺口检查，因此没有把它登记为可自动覆盖的旧默认。隔离回放与生产编辑可按下表应用局部修改。行号对应本次读取到的文本。 [线上 Profile](http://ai-review.ihere.net/api/code-quality-review-profiles) · [V16 原文](../backend-python/migrations/bootstrap_sql/V16__stronger_default_ai_review_prompt.sql)

| Profile | 建议编辑 |
|---|---|
| 后端（指纹前缀 `06a88ba4b5d8`） | 第 1–2 行改为“你是资深后端代码质量审核助手。只报告本次变更引入的问题，可结合本次提供或按需取得的上下文核实。审查说明使用简体中文。”第 8 行改为“4. 核对调用方行为或配置时以可用证据为准；缺少证据时不要报告，除非潜在影响很高且必须人工确认。”其余业务条款保留。 |
| Android（指纹前缀 `626b12f5ada9`） | 第 11–25 行的分级和输出格式改为“修改建议应贴合当前项目写法，并说明必要的验证场景”。保留第 27–104 行的业务清单。第 106–118 行去掉审批结论，把自测、弱网、真机兼容和 Release 混淆验证并入业务检查项。移除第 120–129 行重复的平台协议，在开头补入与后端相同的取证范围和语言要求。 |

用第 1 节固定提交生成两个单文件缩小样本，分别为 `StatisticsCarExpiredServiceImpl.java`（误报）和 `RenewalRemindServiceImpl.java`（真实并发问题）。两臂使用同一份文件规则、用户消息和工具模式，只切换后端 Profile 的上述两处文案与 V2/V3 引擎指令。在本次渲染中，两例用户消息的 SHA-256 前缀分别为 `f0f135b36d25`、`0c06a597b29e`；系统消息前缀分别从 `c1f29f2f108e` 变为 `ee2474db3f7e`、从 `18626560c83b` 变为 `6cc19ee27862`。此处仅核验请求差异，没有复现原第 25 组的完整 7 文件输入。

本地数据库没有该项目的 `AGENT_CUSTOM_EC25E902B9A8 / gpt-6.1-sol`，也没有该模型的评估记录或任务 2575 的标注记录。新旧真实模型配对轮数为 **0**。取得相同 Runtime 的隔离环境后，固定同一组输入、head 工作树、推理配置及预算，直接调用对应版本 Responses Runner 的 `run` 执行单个组的首遍，记录 `card.findings` 和用量；两臂各自核对 APP 误报的等级与展示写回问题的召回。原始组清单缺失时沿用已注明的单文件样本。按第 5 节配对重复后再判断是否降低误判。 [首遍 Runner](../backend-python/app/agent_review_spike/responses_runner.py)

### 复核过滤、审计和发布

Backend 的 `AGENT_REVIEW_FILTER_CONTRADICTED` 默认关闭。启用时在新任务入队时冻结该选择。完成回调按原下标校验反证并附加定位，再生成正式 Findings；原卡片存在重复项导致下标不可靠时跳过按下标关联。详情 API 的 `findings`、`findingCount`、`overallLevel` 和摘要使用正式口径。只读数组 `excludedFindings` 中的每项保存原 Finding、从零开始的 `originalIndex`、既有反馈算法生成的 `fingerprint`、`factCheck` 和已有定位。旧结果返回空数组。详情页在独立折叠区显示反证理由和行段。反馈、修复预览、自动修复及通知继续从正式数组取项。 [完成回调](../backend-python/app/agent_review/service.py) · [结果存取](../backend-python/app/code_quality/repository.py) · [任务详情](../frontend/src/App.jsx)

| 本地隔离验收输入 | 正式结果 | 审计和任务状态 |
|---|---|---|
| 首项紧急被有效反证；另有 KEEP、NEEDS_CONTEXT、错侧、越界、失败、跳过及无裁决，共 8 项 | 7 项，最高 HIGH；通知移除首项，自动修复紧急候选为 0 | 1 项已排除，两条错误引用均为 INVALID_EVIDENCE；任务为 MAJOR |
| 两项均被有效反证，含同组跨文件引用 | 0 项，LOW，通知显示无待修问题 | 2 项有原始下标和指纹，任务为 NO_RISK |
| 老任务快照无过滤标记，含有效反证 | 原紧急项保留 | 0 项排除，任务为 CRITICAL |
| 固定 Git 提交重试，已覆盖组排除全部项，另有缺 diff 文件 | 0 项，LOW | 1 项已排除，任务仍为 REVIEW_PARTIAL |

以上用 SQLite 隔离库调用真实 `complete_job`、结果读取、通知格式化和紧急候选筛选；各场景重复完成回调均返回幂等成功。既有分组 Worker 替身另跑 9 组、7 次复核，超时和无效引用均保留。前端生产构建通过。迁移 V71 在本地 MySQL 8.0.45 临时表上验过可空 MEDIUMTEXT；未在 5.7 实例实跑。未发送钉钉消息，未运行单元测试。

2575 的 run 1119 保存了 33 项，其中 22 项 KEEP、10 项 NEEDS_CONTEXT、1 项无裁决；其中 10 项高风险各有 5 项 KEEP 和 NEEDS_CONTEXT。按新规则排除 **0/33**，APP 误报仍保留，展示写回的高风险也保留。该次运行没有可供衡量误删的 CONTRADICTED 样本。 [历次执行进度](http://ai-review.ihere.net/api/review-tasks/2575/code-quality-progress?reviewKey=agent-runtime-agent-custom-ec25e902b9a8)

发布时先执行仓库数据库迁移 V71，再更新 Backend、Worker 和前端。隔离环境可设置 Backend 的 `AGENT_REVIEW_FILTER_CONTRADICTED=true`，新建任务按上表对账。生产启用需另行依据 74 的人工样本记录被证伪项分母、误删数和高风险分层。回退过滤时将开关设为 false 并重新加载 Backend，后续入队任务恢复原口径；已完成任务按当次落库结果读取。 [迁移 V71](../backend-python/migrations/bootstrap_sql/V71__agent_review_excluded_findings.sql)

### 2575 线上重审观察 · run 1123

2026-11-30 14:00（北京时间）部分完成。与 1119 使用同一 base/head 和模型 `gpt-6.1-sol`。1119 入队 diff 为 1,032,890 字节、分成 59 组；1123 采用固定提交重试，入队 diff 为 172,242 字节，随后补取 267 个文件，分成 42 组。368 个必审文件覆盖 367 个，缺少的是 `HelpCenterConfig.java`。公开进度没有此次 Worker 实际发送的提示词版本标记，部分完成结果也没有 Profile 快照。因此只能比较两次运行的输出。 [逐遍进度](http://ai-review.ihere.net/api/review-tasks/2575/code-quality-progress?reviewKey=agent-runtime-agent-custom-ec25e902b9a8) · [重审正式结果](http://ai-review.ihere.net/api/review-tasks/2575/code-quality-results)

| 按 Finding 条目计数 | 1119 | 1123 |
|---|---:|---:|
| 首遍新增 / 其中高风险 | 27 / 8 | 22 / 6 |
| 首遍高风险中可直接证伪 | 1 / 8 | 2 / 6 |
| 两遍合计正式项 / 其中高风险 | 33 / 10 | 26 / 8 |
| 正式高风险中可直接证伪 | 1 / 10 | 2 / 8 |

- 旧 APP 开关误报消失。新增第 13、14 项（LK 和 GT02）均在第 31 组首遍以 `MAJOR / HIGH / SUFFICIENT` 提交。调用实际为 `ascii(data, 1, end - 1)`，第三参是长度，刚好取到终止符前一字节。首审引用的排他结束下标属于另一个函数 `slice`。同一错误前提生成了两条 Finding，复核对两条均判 NEEDS_CONTEXT。本次全部 26 项的复核为 15 KEEP、11 NEEDS_CONTEXT，排除 0 项。 [调用处](http://192.168.100.88:19523/huangjinjian/swdcloud/-/blob/9dc75f41bed5bcacdddd7723dc6adca58640d015/protocol-service/src/main/java/com/swd/ljdw/protocol/detection/parser/LegacyTextProtocolProbes.java#L114) · [ascii 与 slice 的实现](http://192.168.100.88:19523/huangjinjian/swdcloud/-/blob/9dc75f41bed5bcacdddd7723dc6adca58640d015/protocol-service/src/main/java/com/swd/ljdw/protocol/detection/util/ProbeSupport.java#L85)
- 旧 10 条高风险的人工判定为 8 条有代码依据、1 条明确误报、1 条高风险证据不足。8 条有依据的问题中，事务与缓存、展示写回、客户汇总授权这 3 个仍报高风险；签名密钥、无历史点的基站处理这 2 个降为 MINOR；BD02_VF 的未定位名单、关闭批次覆盖并发提交、G21L 应答变化这 3 个没有再报。G21L 的应答字节变化有依据，设备端后果仍待验证。原证据不足的自主注册问题也没有再报，新第 22 项是另一条邀请注册路径。 [关闭写入](http://192.168.100.88:19523/huangjinjian/swdcloud/-/blob/9dc75f41bed5bcacdddd7723dc6adca58640d015/device-service/src/main/java/com/swd/ljdw/device/service/impl/RenewalRemindServiceImpl.java#L316)
- 新 8 条高风险中，第 2、8 项有直接的写入时序证据；第 5、6、17、23 项在仓库代码中有授权缺口依据，部署侧访问边界未实测。第 17 与 23 项分别定位客户汇总的 Controller 和 Service，引用同一查询与导出链，按业务缺陷合并为一项。故新结果为 5 个有代码依据的独立问题，加上由同一解析误读产生的 2 条误报。本表只统计高风险的明确误报，未估算全部严重度的误报率。 [客户汇总调用](http://192.168.100.88:19523/huangjinjian/swdcloud/-/blob/9dc75f41bed5bcacdddd7723dc6adca58640d015/user-service/src/main/java/com/swd/ljdw/user/controller/CustomerSummaryController.java#L33) · [查询实现](http://192.168.100.88:19523/huangjinjian/swdcloud/-/blob/9dc75f41bed5bcacdddd7723dc6adca58640d015/user-service/src/main/java/com/swd/ljdw/user/service/impl/CustomerSummaryServiceImpl.java#L59)
