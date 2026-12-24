# 93 · 二进制文件隔离与不完整 Diff 分组修复

## 问题与参考

任务 2825（Run 1327）包含 176 个文件，其中有 48 个 PNG。普通 Push 使用上下文审查模式，分组入口要求所有文件均有可用文本 Diff，否则回退 WHOLE_TASK。二进制文件没有文本 patch，导致 176 个文件整组发送；本地估算输入 184287 tokens，首轮即超过 160000 阈值，两遍均未请求模型。

参考 Alibaba Open Code Review 的文件筛选和分组原则：在分组前排除已确认二进制，分组失败按文件回退，组预算超限拆组。参考源码为 `internal/agent/selection.go` 及分组实现。本项目已有按文件回退、每组最多 10 文件和上下文预算拆组；本次复用，不引入新的分组框架。

## 单阶段交付

- **改动量等级：大。** 涉及派发、Worker、结果覆盖校验和前端覆盖提示的主链路，需同时保证未审文件不会成为成功覆盖，不能拆出只改前端或放宽后端校验的中间版本。
- **目标与范围。** 在现有 OpenAI 上下文审查派发中，优先按固定 base/head 的 Git numstat 判断二进制；Git 不可用时仅接受可解析且无文本 patch 的显式二进制 Diff，不按扩展名猜测。二进制从模型审查集合排除，保留任务变更摘要，沿用 reviewCoverage 增加二进制排除数量。全部排除时保存 SKIPPED。普通上下文输入缺少部分文本 Diff 时，各缺失文件独立失败，其余文件继续原有分组；有成功覆盖时结果 PARTIAL，无成功覆盖时 FAILED。
- **数据与兼容。** 无数据库迁移。reviewCoverage / 派发进度增加可选 `binaryExcludedFileCount`；新增安全进度 `AGENT_BINARY_PATHS_EXCLUDED` 和失败原因 `AGENT_DIFF_UNAVAILABLE`。沿用现有 SUCCESS / PARTIAL / FAILED / SKIPPED 及 groupCoverage 结构，不把二进制当成已审代码，不改变旧终态。现有固定 MR Git 补取和旧版非上下文 Runner 行为保留。
- **非目标。** 不迁移历史运行、不自动重试线上任务、不调整模型窗口和重试次数、不按大小直接丢弃文本文件、不修改项目敏感路径策略和模板协议。超大单文件沿用分页取证。
- **验收。** 聚焦静态检查、前端 build；用临时 Git 仓库和隔离数据库/协议替身验证混合文本与二进制、全二进制、中文路径和重命名、缺失 Diff 的 PARTIAL / FAILED、两种 OpenAI 协议及覆盖校验。核对模板冻结、按组规则、进度与结果持久化、通知策略。未获单元测试授权，不新增、修改或运行单元测试。真实外部模型和生产重审不作为默认验证。
- **授权与停止点。** 已授权本地实现和隔离验收；完成后交付 diff 与验证记录。停止于部署、生产数据库写入、线上重审、提交或推送之前。
- **恢复。** Backend、Worker 和前端配套部署；回退本次代码即可，不需要删除数据库数据。旧 Worker 仍可能采用整组回退，发布时应排空旧 Worker 并确认新 Worker 接管。

## 实施与验证记录

基线 `main@0825eea`（已 fetch 确认与 origin/main 一致），修复分支 `fix/review-binary-grouping`。实现保留工作区原有 AGENTS.md、91 号文档和未跟踪产物。

| 验收场景 | 实际结果 |
|---|---|
| 固定提交混合样本，176 文件 = 128 文本 + 48 二进制 | 临时 Git 仓库覆盖中文路径、新增、删除、重命名。实际 Git numstat 识别 48 个二进制；文本内容的 `.png` 保留。Git 不可用时的显式二进制 Diff 也可识别。 |
| Responses / Chat Completions 派发到完成 | 各排除 48 文件后入队，兼容 Worker 领取，128 文件拆为 13 组；心跳进度、完成回调及结果保存通过。模型采用协议替身，13 组不是实模分组效果承诺。 |
| 模板与通知 | 两种协议的成功组都能通过最终 Prompt 摘要核对并回放。重复完成回调为幂等，各只调用一次通知边界替身；没有对外发送。 |
| 一份可用文本 Diff + 一份缺失 Diff | 可用文件完成，缺失文件独立标记 `AGENT_DIFF_UNAVAILABLE`，结果保存 PARTIAL；把回调改为 SUCCESS 时后端返回 400，拒绝假完整覆盖。 |
| 全部 Diff 缺失 / 全部二进制 | 前者 FAILED 且无模型请求；后者在入队前停止，沿用跳过存储保存当前 Runtime 的 SKIPPED，不创建 Job。手工新建、自动 MR/Push 和原提交重试的异常处理分支均已静态核对。 |
| 固定 MR 本地 Git 路径 | 仍为 LOCAL_GIT 零 Diff 正文 Job，Worker 从固定提交读回 128 个纳入文件并拆为 13 组，结果 SUCCESS。GitLab 版本 Diff 查询使用替身。 |
| 分组输出非法 | 128 个文本文件按单文件回退，结果 SUCCESS，没有回退为 WHOLE_TASK。 |
| 超大文本上下文 | 超预算两文件组拆成两个单文件组；超大单文件沿用 TOOL_PAGED，结果 SUCCESS。没有通过抬高上下文阈值规避问题。 |

静态验证：改动的五个 Python 文件聚焦 Ruff 通过；`scripts/run-frontend.ps1 build` 通过，仍有既有主 bundle 体积提示；`git diff --check` 通过。仓库 lint 脚本固定扫描全后端，报告 `deterministic_checks/repository.py` 的既有未使用 `func`、`risk_engine/service.py` 的既有未使用 `lowered`；按 11 号文档改用同一虚拟环境直接执行聚焦 Ruff，未处理无关项。

隔离验收脚本位于本机 `.tmp/review-binary-grouping/verify.py`，不纳入产品源码。它创建并自动清理临时 Git 仓库与 SQLite 内存库，覆盖真实派发、领取、心跳、覆盖校验、落库及模板回放。启动脚本不能直接运行该临时文件，实际从 `backend-python/` 使用 `.venv/Scripts/python.exe ../.tmp/review-binary-grouping/verify.py` 执行；本机虚拟环境缺少 tiktoken，设置 `PYTHONPATH` 指向已有 `.tmp/prompt-verify` 依赖目录，没有改动项目依赖。

最小人工复现：在测试项目的固定 Push 提交中同时修改文本代码和二进制图片，触发审查后查看 `AGENT_BINARY_PATHS_EXCLUDED` 及 `AGENT_QUEUED` 的纳入/排除计数；分组界面应只对文本文件生成组。再以一份可用文本 Diff 和一份缺失文本 Diff 发起手工审查，确认仅缺失文件未完成且总结果 PARTIAL。纯二进制提交应为 SKIPPED，不生成 Worker Job。上述步骤不应直接对生产任务执行。

未新增、修改或运行单元测试；未连接真实 GitLab、模型或钉钉，未在生产数据库写入或重审任务 2825。实际模型分组效果、生产发布及原任务复核留给部署验收。

## Push 2917 的固定提交取材修复

任务 2917 的 GitLab Compare 返回 271 条记录，前 100 条有正文，其中 9 个文件为二进制。旧 Push 首审在 Backend 逐文件补取时，1 MiB 内联总额度只剩 512 字节，45 个文件无法放入。命令设置的同值 `core.bigFileThreshold` 还使 Git 对 `project.pbxproj` 只返回二进制提示，最终覆盖 216/262。

Chat Completions 和 Responses 的 Push 首审、原地重跑和 AI 重试在具备有效非零 before/after SHA 时使用 [本地 Git 协议](03-api-contract.md)。Backend 核对固定区间的文件清单与重命名，无法对齐时返回 `REVIEW_VERSION_UNAVAILABLE`。Worker 从冻结工作树按每批 32 个路径读取，沿用单文件 8 MiB、累计 32 MiB 的材料上限。缺少有效提交范围的 Push 继续使用原派发方式。发布时先更新 Worker，再更新 Backend，使 Push 组失败时两端均按派发记录保留成功组。

隔离复验使用原事件摘要和提交区间 `659e37cc..a92be419`，以 SQLite 保存结果，模型和通知使用替身。自动入口与 AI 重试均应在 `AGENT_QUEUED` 看到 `LOCAL_GIT` 和零内联字节。两次回放均读取 262 个文件，缺失 0 个，`project.pbxproj` 文本进入审查请求。模拟一个 10 文件组超时后，结果为 `PARTIAL`，已审 252 个文件。另核对了敏感旧路径、纯重命名、清单不一致、全零 before SHA 和 MR 回传校验。
