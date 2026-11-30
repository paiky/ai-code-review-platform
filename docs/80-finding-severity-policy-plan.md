# 80 · Finding 三档评级与全局配置

2026-11-30。两个阶段已在本地实现并完成隔离验收，生产发布与实模复评待进行。本专题负责 Standard 和 Agent 的单条 Finding 定级，79 号负责事实取证、反证过滤与审计。[79 号取证与复核](79-high-risk-finding-verification-plan.md)

## 1. 默认规则与评级依据

新审查使用高、中、低三档。高档合并原紧急档覆盖的严重后果。采用 OCR 计划阶段的后果分类，保留平台对实际可达性、决定性前提和项目收录范围的要求。OCR 正式评论工具另有 `critical`，此处选用的是其计划三档。[OCR 计划规则](https://github.com/alibaba/open-code-review/blob/d4f568f/internal/config/template/prompts/plan_task_system.md#L27) · [OCR 评论协议](https://github.com/alibaba/open-code-review/blob/d4f568f/internal/config/toolsconfig/tools.json#L65) · [平台现行规则](../backend-python/app/review_severity.py)

| 新 Finding 等级 | 设置页默认判定条件 |
|---|---|
| 高 · `MAJOR` | 实际可达的路径可能造成安全边界失守、有效数据或已提交状态丢失、系统不可用、关键业务动作失败。指出受影响的资产、数据或动作，说明触发条件和后果。单个客户、单次请求或低频并发也可以达到高档。 |
| 中 · `MINOR` | 已确认功能、兼容性、性能或维护问题，已知后果限于部分输入、局部状态、性能退化或验证能力下降。有更严重后果的疑点时，写明尚缺的证据。 |
| 低 · `LOW` | 变更违反明确的工程约束，或存在有具体修复价值的轻微缺陷，目前只能确认有限的工程影响。 |

三档描述可编辑。引擎继续要求引用本次变更和源码证据，区分 severity 与 confidence，保留有实际影响的删除类变更，过滤纯风格、命名偏好及已证伪项。Profile 和文件规则可说明本业务的关键动作与工程约束；等级枚举、提交格式和复核协议由引擎统一维护。事实复核的 `NEEDS_CONTEXT` 沿用原级，符合 79 反证条件的 Finding 退出正式结果。

## 2. 设置入口与生效契约

在「模型连接与 Review 配置」中依次展示「模型与运行」「策略与 Prompt」「评级规则」。第三个 tab 的路由为 `/settings/ai-review/severity`，沿用已有页签直达、刷新和未保存切换处理。页面显示高、中、低三个带标签的多行输入框和保存操作。首次进入显示第 1 节默认文本。保存成功后提示已保存，校验或保存失败时保留草稿。全平台共用一份设置，保存后的规则适用于随后发起的普通 Review，已启用紧急项自动修复的 MR 自动审查例外，详见第 5 节。[现有设置导航](../frontend/src/settingsNavigation.js) · [设置页](../frontend/src/App.jsx)

| 接口 | 请求与返回 |
|---|---|
| `GET /api/code-quality-reviews/severity-policy` | 返回 `version`（整数）、已保存的 `rules` 和内置的 `defaultRules`。两组规则均使用固定键 `MAJOR`、`MINOR`、`LOW`，值为判定文本。设置页可逐档将默认值恢复到草稿，点击保存后生效。PUT 成功响应也携带 `defaultRules`，保存请求仍只提交 `version` 和 `rules`。 |
| `PUT /api/code-quality-reviews/severity-policy` | 与现有全局 Review 设置采用相同访问权限。提交读取时的 `version` 和完整 `rules`，三项去除首尾空白后长度均为 1 至 2000 个字符；缺项、未知等级或非文本返回校验错误。一次保存三档并返回生效对象。版本过期返回冲突，提示重新读取后合并。 |

V72 在全局 Review 设置记录新增规则文本与修订号两列，原记录默认使用第 1 版。**输出协议版本**区分旧三档与新三档，**规则修订号**标识管理员保存的文本。新执行创建时冻结协议版本、修订号及三档原文。Agent 分组、多遍、Worker 重新领取和同次 Standard fallback 共用该快照；用户重新发起一次 Review 时读取当时生效的规则。历史任务详情和提示词回放读取当次快照，旧记录沿用原模板。预览与实际请求在同一处替换定级段，避免模型同时看到两份冲突定义。[全局设置入口](../backend-python/app/code_quality/api.py) · [提示词回放](../backend-python/app/review_prompt_metadata.py)

## 3. 实施阶段与停止点

### 阶段一 · 三档协议、默认规则与历史兼容

**改动量等级：大**。单条等级贯穿模型工具、Worker、结果、页面与策略消费端，需要在同一个可用版本内打通新值写入和读取。

- **目标与范围**　先用第 1 节默认值打通普通 Review 入口。Standard 结构化输出、结果归一化、Agent 提交与校验统一输出 `MAJOR / MINOR / LOW`。旧版仍按 `CRITICAL / MAJOR / MINOR` 解读；不改写历史行或在途旧任务。新协议不得将 `LOW` 归并成 `MINOR`。冻结默认规则并为新模板增加回放标识。[Standard 解析](../backend-python/app/code_quality/providers.py) · [Agent 提交协议](../backend-python/app/agent_review_spike/schema.py)
- **结果与消费端**　同步任务列表与详情、指挥中心、通知、筛选、修复预览的枚举及最高等级计算。仍按正式有效 Finding 汇总：单条低风险应计数并显示低风险，成功且零条才显示无风险，即使两张卡片的 `overallLevel` 均为 `LOW`。历史紧急仍可查看和筛选。[任务汇总](../backend-python/app/review_record/repository.py) · [指挥中心](../backend-python/app/command_center/service.py)
- **策略兼容**　核实实际消费 `severityThreshold`、`blockOnSeverities` 和通知阈值的位置，列出仅选紧急的存量策略及对新审查的效果。原自动修复链按紧急项启动并以紧急计数判断收敛；既有修复及其复审需沿用启动协议，防止把新协议无紧急误判为已修完。不得直接把全部高风险纳入既有紧急专用的自动操作。上线前明确每项生效策略的适用范围及迁移选择；有歧义的策略保留旧执行路径，待处置后切换。[Profile 默认策略](../backend-python/app/code_quality/repository.py) · [自动修复触发与收敛](../backend-python/app/auto_fix/service.py)
- **验收**　分别检查 Standard、Agent 与 fallback 的实际请求和返回；对照仅低风险、零条、混合等级、历史紧急及跨版本在途执行，逐项核对详情、数量、通知与触发结果。用第 4 节样本验证评级。
- **非目标、授权与停止点**　本阶段实现范围限默认规则和兼容链路。可在隔离环境使用默认值独立验收；发布时先就绪兼容读端再启用新写入。回退前先处理已生成的 V4 任务和结果。本地实施已完成。部署和二进制回退顺序见第 5 节。

### 阶段二 · 全局规则编辑与新任务生效

**改动量等级：大**。设置页、配置持久化和公开读写接口跨前后端，需验证保存、运行快照及历史回放的一致性。

- **目标与范围**　实现第 2 节接口、第三个 tab 和规则快照来源切换，复用阶段一的两类引擎渲染与回放。等级名称、档数、权限、项目覆盖和自动化阈值不在编辑范围。
- **验收**　通过第三个 tab 修改中档描述并保存，刷新后核对文本，通过接口返回值核对版本。对照保存前已入队的 A、保存后的新任务 B，检查 A 的后续分组及回放仍显示旧文本，B 的 Standard 或 Agent 实际请求只有新定义；两个引擎分别验收。再验证空白、过期版本、取消编辑、浏览器后退及既有两个 tab 的直达链接。
- **授权与停止点**　已在本地贯通设置读写至新执行生效的完整链路。本地或隔离验收后停止，生产配置修改与发布另行安排。若需撤回一版文案，将上一版三档文本保存为新修订，已启动任务按各自快照完成。

## 4. 评级与事实准确性验收

固定 swdcloud `392cccc9 → 9dc75f41`、#2575 run 1124 的 23 条 Finding 及相同源码证据。线上原结果为高 7、中 16。下表为**默认规则的人工复评参照**；完整重跑可能改变发现集合，不能用重跑总数代替逐条评级。[任务记录](http://ai-review.ihere.net/tasks/2575?reviewKey=agent-runtime-agent-custom-ec25e902b9a8)

| 主判 | Finding 编号 | 关键分界 |
|---|---|---|
| 高 10 | 1、2、3、4、5、6、7、10、13、15 | #1 缓存实际决定告警投递；#2 并发覆盖成功退订；#7 错误关闭导致企业提醒静默；#10 凭据进入日志；#13 数据报尾部无法补读。 |
| 中 12 | 8、9、11、12、14、16、17、18、19、20、21、22 | #14 缓存分类错误，但原始基站数据仍进 MQ；#9 删除回归覆盖；#12 应答字节改变，终端侧后果待证。 |
| 低 1 | 23 | 新 POM 行违反 SNAPSHOT 路径规则，已知影响限于工程约束。 |

评级对照逐条记录误升、误降及其依据。另用 79 中旧 APP 开关、LK/GT02 参数误读检查误报是否消除；把误报降到低档仍计误报。保留真实并发覆盖项作为高风险对照。另选历史紧急样本验证后果合入高档、旧记录可回放及关联策略的实际行为；#2575 缺少这一类样本。[历史判例与运行差异](79-high-risk-finding-verification-plan.md#2575-线上重审观察--run-1123)

## 5. 本地实施、验收与上线顺序

| 范围 | 实施与核验 |
|---|---|
| 规则编辑 | 在本地 Chrome 打开第三个页签，修改中档并保存，核对版本递增、刷新后仍显示服务端值。隔离 API 验证空白文本校验与旧版本提交返回 409。浏览器验证撤销编辑、切换页签后后退，以及合并其他人已保存的高档与本地编辑的中档后再次保存。[设置页实现](../frontend/src/SeverityPolicySettings.jsx) · [服务端读写](../backend-python/app/code_quality/severity_policy.py) |
| 任务与回放 | 普通人工审查、事件审查和用户重试在发起时读取配置。Agent 分组从运行输入继承快照，同次 Standard fallback 从原运行输入取值。V4 结果快照和平台提示词记录保留三档原文与版本。用本地模型响应替身从手动 Standard 入口跑到结果与进度落库，核对 LOW Finding 和快照；另核对三种 Agent HTTP 协议的提交 schema，通过 Chat Completions 两轮实际走读源码、提交 LOW。分别与 Standard、Agent 的 V4 回放原文比对。另将配置从 v2 保存为 v3，让一个保留 v2 输入的失败 Agent 执行真实 Standard fallback，核对发送和落库仍使用 v2。[任务创建与回退](../backend-python/app/code_quality/service.py) · [Agent 结果保存](../backend-python/app/agent_review/service.py) |
| 等级消费 | 仅低风险、零条、历史紧急分别归入低风险、无风险、紧急。新结果通知按高中低分组，历史结果通知沿用旧分类。Profile 的 severityThreshold、blockOnSeverities 目前由设置接口存取，未发现执行定级或阻断审查的消费者。修复预览可显式选择 LOW，沿用原有默认选择。 |
| 紧急自动修复 | 受信任 MR webhook 且全局与项目均已开启自动修复时，该次自动审查使用旧协议。既有修复作业的复审也沿用旧协议，保持 CRITICAL 启动门槛及紧急项计数的收敛判断。手工重试按发起时的全局评级规则生成新结果。[原触发与收敛条件](../backend-python/app/auto_fix/service.py) |
| 准确性边界 | 将第 4 节人工标注的 23 条送入新分组合并，得到高 10、中 12、低 1。这验证了各档可完整保留。真实模型的误升、误降和事实误报率仍须在固定提交上逐条对照。 |

发布时先执行 V72，再升级全部 Agent Worker 与兼容新旧等级的读端，最后启用生成 V4 任务的后端。旧 Worker 不能正确处理 V4 提交。已在隔离 SQLite 核验迁移语句和部分迁移后的列识别，生产 MySQL 5.7 的迁移与实际旧任务回放留作上线验收。[V72 迁移](../backend-python/migrations/bootstrap_sql/V72__finding_severity_policy.sql)

若只需撤回文案，将原三档内容保存为新的修订号。若需回退程序，先暂停新审查入口，让在途 V4 任务完成，再回退生产者与 Worker；已生成的 LOW 结果和 V4 回放继续使用兼容读端。保留新增列与已保存的结果。
