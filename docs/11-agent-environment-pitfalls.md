# Agent 环境与工具避坑

> 状态：当前有效。本文只记录非业务性质的本地环境、部署、脚本、Codex、检索和工具链踩坑。业务规则、接口语义、AI Review 行为和历史修复记录不要继续追加到本文；需要追溯时再看 `docs/10-local-dev-pitfalls.md` 历史归档。

## 使用原则

1. 新对话默认只读 `AGENTS.md`；遇到环境、脚本、部署、Codex、检索或工具链问题时，先用 `rg` 在本文搜索症状或关键词，只读取命中章节。启动、配置、部署和验证步骤按需检索 `docs/42-development-deployment-and-validation-guide.md`。
2. 启动、测试、构建、迁移优先使用 `scripts/` 目录下脚本。
3. 搜索默认使用 `rg`，并遵守仓库 `.rgignore`，不要扫依赖、构建产物、虚拟环境和停止维护的 Java 后端。
4. 新增踩坑时，只有环境、工具、部署、Codex、检索类问题追加到本文；业务缺陷写入 `docs/24-bug-log.md` 或对应设计 / 路线文档。

## PowerShell 与编码

- 仓库 Windows 自动化脚本统一使用 `.ps1`，不再维护 `.cmd` 转发层。执行策略禁止直接运行时，使用
  `powershell.exe -NoProfile -ExecutionPolicy Bypass -File <脚本路径> <参数>`，不要永久放宽系统级策略。

- 阅读中文 Markdown 时使用：

```powershell
Get-Content -Raw -Encoding UTF8 <path>
```

- 如果第一次读取出现乱码，立即用 `-Encoding UTF8` 重新读取，不要基于乱码内容总结或修改。
- 小范围源码和文档修改优先用 `apply_patch`。Windows PowerShell 5 的 `Set-Content -Encoding UTF8` 可能写入 BOM，Java / SQL 等文件可能因此出现 `\ufeff` 编译或解析错误。
- Windows PowerShell 5.1 从 `.cmd` 启动时，向原生命令的标准输入传递 JSON 可能把中文路径替换成 `?`。`deploy-remote.ps1` 会将 JSON 中的非 ASCII 字符转义为 `\uXXXX`，由 Node.js 解析还原。若 PowerShell 的 `Test-Path` 通过，但 Node.js 对同一路径报 `ENOENT`，先检查传输编码。
- 需要批量写 UTF-8 无 BOM 时，显式使用 `.NET UTF8Encoding($false)`，并在结论中说明原因。

## 脚本入口

- 后端默认入口：

```powershell
.\scripts\run-backend.ps1 dev
.\scripts\run-backend.ps1 test
.\scripts\run-backend.ps1 lint
.\scripts\run-backend.ps1 migrate
```

- `run-backend.ps1 lint` 会将后续参数透传给 Ruff，同时固定传入 `check .`。`lint --no-cache` 可用，追加文件路径仍会检查整个 Python 后端。仅检查指定文件或目录时，可使用同一虚拟环境：

```powershell
.\backend-python\.venv\Scripts\ruff.exe check <本次文件或目录>
```

- Windows 上并行执行 pytest 与 Ruff 时，Ruff 可能因 `.ruff_cache/.../.tmp*` 被占用而报 `Failed to create temporary file / Access is denied`。先不要改源码或删除整个缓存；改为串行执行聚焦检查，并加 `--no-cache` 避免缓存竞争：

```powershell
.\backend-python\.venv\Scripts\ruff.exe check --no-cache <本次文件或目录>
```

- Windows 上执行 `python -m py_compile` 时，既有 `__pycache__` 也可能因临时 `.pyc.*` 文件权限报 `Permission denied`。不要删除整个缓存目录；若目标只是语法复核，可读取 UTF-8 源文件后使用内存 `compile(source, path, "exec")`，避免写入仓库缓存。相关模块已经被 pytest 正常导入执行时，也应明确区分“缓存写入失败”和“源码编译失败”。

- 前端入口：

```powershell
.\scripts\run-frontend.ps1
.\scripts\run-frontend.ps1 build
```

- 从文件管理器右键「使用 PowerShell 运行」时，脚本默认使用脚本文件所在的工作树。启动日志会显示 `Worktree`、`Branch` 和 `Source`。如果需要从同一个入口启动另一工作树，在 PowerShell 执行下列命令，或把相同参数写入 Windows 快捷方式，快捷方式中的 `-File` 使用脚本绝对路径。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-backend.ps1 dev -WorktreeBranch feat/unified-agent-review -Port 8091
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-frontend.ps1 -WorktreeBranch feat/unified-agent-review -Port 5174 -ApiProxyTarget http://localhost:8091
```

- `-WorktreeBranch` 接受 `git worktree list` 中已经检出的本地分支名。选定工作树后，从该目录加载源码和 `.local` 配置。未传端口时，开发前端默认 5173，预览前端通常为 4173，后端使用 `SERVER_PORT` 或默认 8090。前端显式指定 `-Port` 时，端口占用会直接报错。后端改端口后，通过 `-ApiProxyTarget` 让前端代理指向对应端口。Windows Worker 自动启动沿用后端 8090 的限制。

- 仓库 Windows 自动化入口统一使用 `.ps1`；Agent 直接从 PowerShell 调用并读取退出码，不再新增 `.cmd` 转发层。

## Python 环境

- Codex / Windows 沙箱中，PATH 上的 `python.exe` 可能是 WindowsApps 占位别名，或依赖沙箱不可用的登录会话，报错类似：

```text
A specified logon session does not exist.
```

- 日常启动和测试优先走 `.\scripts\run-backend.ps1`。
- 一次性 Python 命令优先使用仓库虚拟环境：

```powershell
backend-python\.venv\Scripts\python.exe
```

- 不要因为 PATH Python 启动失败就改项目依赖或重建虚拟环境；先确认 `.venv` 解释器是否可用。

## 验证范围

- 前端样式或交互改动：优先跑 `.\scripts\run-frontend.ps1 build`。
- Python 局部改动优先做聚焦静态检查、人工核验或适用的契约验证。新增、修改或运行单元测试，须由用户在当前任务明确要求。
- 下列全量命令包含单元测试。获得对应授权后，按风险和影响范围决定是否使用：

```powershell
.\scripts\run-backend.ps1 test
```

- 不要为了“保险”默认全量验证。先按影响范围选择最小可复现验证，再在需要时扩大。
- Windows/Codex 环境若 pytest 在用户临时目录 `pytest-of-*` 或仓库 `.pytest_cache` 报 `PermissionError [WinError 5]`，可为本次验证使用工作区内唯一 `--basetemp=../.local/pytest-<唯一值>`，并加 `-p no:cacheprovider`。这属于临时目录 ACL，不要因此修改业务测试或降低断言。

## Codex 沙箱

- 普通沙箱内 `git push` 可能因为 Git Credential Manager 需要启动 Git Bash / 凭据提示而失败。已有推送授权时可按权限规则重试；仍失败时报告阻塞。任务已有本地提交时附提交 hash。
- `Start-Process` 在 Codex / PowerShell 环境里可能因 `Path` / `PATH` 环境键冲突失败。
  `.NET System.Diagnostics.ProcessStartInfo` 配合 `UseShellExecute = $false`、`CreateNoWindow = $true`
  可以绕过部分启动或窗口问题，但不能据此认定长驻服务已经脱离 Codex 的进程树、Job Object 或继承句柄。
- 启动本地服务前先检查目标端口是否已被监听，避免误停用户已有进程；烟测结束只停止本次启动的进程。
- Codex 沙箱映射路径可能导致 Vite / Rolldown 误判 HTML 输出路径，报错中出现真实工作区和 `.codex/.sandbox/cwd/...` 混用时，先在用户批准后用真实工作区路径重跑同一 build。只有沙箱外仍失败，才排查前端源码或 Vite 配置。

### Windows 沙箱启动失败导致无法连接 Chrome

- `cua.getState()` 或普通沙箱命令启动时出现 `helper_unknown_error: setup refresh had errors`，先看 `%USERPROFILE%\.codex\.sandbox\` 下最新的 `sandbox.YYYY-MM-DD.log`。本次日志显示 `deny ACE failed on <工作区>\.codex`，更新权限时请求 `READ_CONTROL | WRITE_DAC` 被 Windows 拒绝（`os error 5`）。
- 用 `Get-Acl` 核对项目根目录和项目内 `.codex` 的 `Owner`。本次项目根目录归日常运行 Codex 的 Windows 用户，项目内 `.codex` 归 `CodexSandboxOffline`。只有日志和所有者均符合上述现象时，才用管理员 PowerShell 将 `.codex` 目录本身的所有者恢复为日常运行 Codex 的 Windows 账号。

```powershell
icacls.exe '<工作区>\.codex' /setowner '<计算机名或域>\<日常 Windows 用户名>'
(Get-Acl -LiteralPath '<工作区>\.codex').Owner
```

- 读回所有者后重试。日志出现 `applied deny ACE` 且本次 `setup refresh` 的 `errors=[]`，可以确认 `.codex` 权限设置已通过。
- 本次随后遇到 `CreateProcessWithLogonW failed: 32`（`ERROR_SHARING_VIOLATION`），浏览器控制、Windows 桌面操作和普通沙箱命令都在进程启动时失败。日志只给出文件共享冲突，具体文件和占用进程待查。重启 Windows 后，`cua.getState()` 成功列出 Chrome 标签页，普通沙箱命令也恢复。若错误复发，按新一轮日志区分沙箱权限设置失败和进程启动失败。

### 长驻 dev / mock 服务被误当作一次性命令

症状：

- 运行 Vite dev server、HTTP mock server、uvicorn、watcher 或 Worker 启动命令后，工具长期显示 Running，
  Agent 一直等待命令完成，无法进入端口检查或浏览器验收。
- 日志可能已经出现 ready，页面也可能可以访问，但启动工具仍不返回。

原因：

- 一次性命令以“进程退出并返回 exit code”为完成条件；dev server 和 mock server 依靠事件循环持续监听端口，
  正常运行时本来就不会退出。
- 直接调用 `scripts/run-frontend.ps1` 的 dev 模式或 `node mock-server.mjs` 会把服务作为前台子进程附着在
  当前 shell。仅做日志重定向并不会自动分离进程，shell / Codex 工具仍会等待子进程退出。
- 如果看到工具仍为 Running 就再次执行启动命令，可能产生端口冲突或多个服务实例；如果直接按进程名结束，
  又可能误伤用户原有服务。

正确处理：

1. 启动前先检查目标端口和 HTTP endpoint；已经 ready 时直接复用。
2. 未 ready 时用能够有界返回的启动方式，记录 PID 与工作区临时日志。Windows/Codex 启动器未能有界返回时，按下一节使用独立 owner。
3. 使用有界循环分别核对进程、端口和 HTTP 响应；三者形成 ready 证据后立即进入下一步，不等待服务退出。
4. 若误以前台方式启动，先终止当前工具的等待，再重新检查端口与 HTTP。服务已经 ready 时不要重启；
   没有 ready 才按后台方式重启。
5. 浏览器验收前优先确认前端和依赖的 mock / Backend 都已 ready。验收结束只停止本次记录的 PID，或明确
   保留服务供用户继续人工检查。

这类命令的状态模型应固定理解为：

```text
一次性命令：STARTING -> EXITED(success/failure)
长驻服务：STARTING -> READY -> SERVING -> STOPPED
```

长驻服务进入 `READY / SERVING` 就可以继续 Agent 流程；`STOPPED` 不是启动步骤需要等待的成功状态。

### 长驻服务 detached 启动器 ready 后仍显示 Running

问题记录：

- 页面验收需要自动启动 Vite 和本地安全 mock。实际运行中，frontend 与 mock 已取得 PID，
  目标端口已经监听且 health 正常，但调用启动器的 Codex tool 仍长时间显示 Running。
- 直接前台运行 Vite 或 mock 不退出属于长驻服务的正常行为。异常点不在服务没有 ready，而在启动器的
  command lifecycle 没有与 service lifecycle 可靠分离。
- 本次先后尝试过 `Start-Process`、`.NET ProcessStartInfo`、隐藏窗口、stdout / stderr 文件重定向，
  以及 Node `child_process.spawn()` 的 `detached + unref`。最小 Node helper 可以快速返回，但完整
  launcher 在 Codex 执行链中仍可能不返回。

根因边界：

- `unref()` 只把子进程从 Node 父进程的事件循环引用计数中移除；`windowsHide` 和 `CreateNoWindow`
  只控制窗口；日志重定向只解决标准流管道。这些机制都不保证进程逃离外部宿主的 Job Object 或后代进程跟踪。
- Windows 中，进程处于 Job Object 时，其通过普通 `CreateProcess` 创建的后代默认仍进入同一 Job。
  即使中间的 `cmd`、PowerShell 或 Node helper 已经退出，Codex 执行器仍可能因为后代进程或继承句柄而
  继续把整次 tool 调用视为 Running。
- 当前证据不能确认 Codex 内部具体使用的是 Job Object、句柄 EOF 等待还是额外的后代进程跟踪，因此
  “Job Object”属于符合 Windows 行为的高可信解释，而不是已经通过宿主源码或句柄审计证明的唯一原因。
- 原有最小测试在 helper 返回后、测试进程退出前主动终止了子进程。它只证明 helper 可以返回，没有证明
  “最外层 Codex command 已退出，同时长驻服务继续存活”，因此不能作为完整 launcher 验收。
- 多加一层 `cmd -> PowerShell -> Node -> PowerShell -> npm`、重复调用 `Start-Process` 或继续调整
  `unref`，都不能消除外部宿主仍持有整棵进程树的可能性。

固定状态模型：

```text
service lifecycle: STARTING -> READY -> SERVING -> STOPPED
command lifecycle: STARTED -> RETURNED(success/failure)
```

- `READY` 不代表 command 已返回；command 返回也不代表服务 ready。
- 自动启动器需要两个独立断言：最外层命令在有界时间内返回 exit code 0；命令返回后服务仍通过
  PID / port owner / HTTP identity 检查。

推荐解决架构：

1. 启动器只做有限生命周期的 `start / status / stop` 请求、状态记录和有界 ready 检查，不直接持有
   Vite 或 mock 的长期生命周期。
2. 长驻服务由独立于当前 Codex 命令进程树的 owner 持有。Windows 可选择用户终端、预先运行的 supervisor、
   `Win32_Process.Create` / Task Scheduler，或已经存在的 Docker 等外部守护进程。
3. stdout / stderr 写入工作区 `.local/` 日志，stdin 与 Codex tool 断开；状态文件记录 owner、launcher PID、
   实际端口 owner、端口、health identity 和日志路径。
4. 状态文件只是所有权记录，不是 ready 事实来源。每次复用和停止前仍须重新检查 PID、端口 owner 与 HTTP。
5. 对真实自动启动链做集成验证：最外层 command 返回后至少继续观察一段有界时间，确认服务仍存活且 health
   正常；随后只按状态文件精确清理由本次启动的 PID。

推荐规避方案：

- 若当前 Codex 环境无法可靠建立外部 owner，不再继续叠加 detached wrapper。由用户或独立 runner 启动
  Vite 与安全 mock，Agent 仅核对端口、页面、直连 health 和代理 health，ready 后继续浏览器验收。
- 工具仍显示 Running 时，不以此判断服务失败，也不重复启动；先终止当前等待包装命令，再检查实际服务状态。
- 端口已被占用时，只有页面和专用 health identity 都符合预期才允许复用。未知服务或真实 Backend 不得用于
  安全合成验收，也不得由 Agent 擅自停止。
- 浏览器验收与环境生命周期分开管理：环境任务负责 `START -> READY -> SERVING -> STOP`，验收任务只负责
  `CHECK_READY -> ACCEPTANCE -> REPORT`。

## 搜索与 CodeGraph

- 已知接口路径、字段名、错误文案、日志内容或前端请求路径时，优先使用 `rg`。
- 从业务现象排查 Python 后端时先用 `rg` 和局部源码定位关键符号；需要展开调用关系或跨模块影响时再按 `AGENTS.md` 使用 CodeGraph。
- CodeGraph 是静态索引，不是唯一事实来源；动态调用、异步任务、框架 hook、前端语义召回都可能漏报或误报。
- 旧 Java 后端同名符号容易干扰检索。索引应聚焦 `backend-python/` 和 `frontend/`。仅在明确的索引维护任务中，修改忽略规则后按需重建：

```powershell
codegraph.cmd index --force
```

- 日常任务中 CodeGraph 不可用时直接使用 `rg`。若任务是排查 MCP，核对 Codex 的 `.codex/config.toml` 或 Cursor 的 `.cursor/mcp.json`，以及应用是否已重载。搜索策略见 `docs/25-codegraph-search-guide.md`。

## Docker 与部署

- Codex / Windows 沙箱中执行 `npm install` 可能因为 npm 默认 cache 位于用户目录而失败，例如：

```text
EPERM: operation not permitted, open 'C:\Users\<user>\AppData\Local\npm-cache\_cacache\tmp\...'
```

  这通常不是 `package.json` 或 lockfile 本身损坏，而是命令需要写入沙箱外 npm cache 或访问 registry。若本次任务确实需要新增依赖，应按权限规则请求用户授权后重跑同一条 `npm.cmd install ...`；不要手工改 lockfile 伪造安装结果。

- Windows 沙箱中通过 Vite JavaScript API 构建时，若加载 `vite.config.js` 报
  `EPERM ... node_modules/.vite-temp/vite.config.*.mjs`，通常是 Vite 的临时配置 bundle 目录继承了不可写权限，并非 JSX
  或配置语法错误。无需读取构建期 dev-server 代理时，可让受控构建脚本使用 `configFile: false` 并显式传入 React plugin，
  避免生成 `.vite-temp`；开发服务器仍继续使用原 `vite.config.js`。不要删除或重建整个 `node_modules` 来绕过。

- `scripts/package-docker-deploy.ps1` 依赖 Docker CLI 和 Docker Engine。执行前先启动 Docker Desktop，并确认：

```powershell
docker version
```

- 打包脚本会把完整输出保存到 `.local/docker-deploy/logs/`。Docker build 默认直接连接当前终端，
  以保留 BuildKit 的蓝色 TTY 动态进度；不要为了同时打印和收集输出而把 build 命令接入
  PowerShell 管道，否则 BuildKit 会退化成逐行 plain 输出。优先双击或执行
  `scripts/package-docker-deploy.ps1`，失败时窗口会暂停；若直接运行 `.ps1`，从资源管理器启动时会
  自动暂停，也可显式传入 `-PauseOnError`。自动化调用可设置 `NO_PAUSE=1` 避免等待输入。
- Docker Engine 未启动、CLI 不在 PATH 或 Windows 终端未刷新 PATH 时，先修本机 Docker 环境，不要改项目打包脚本。
- Codex Windows 沙箱内执行 `docker build` 若出现 `open C:\Users\<user>\.docker\buildx\.lock: Access is denied`，说明 buildx 需要写用户目录；在任务确实要求构建镜像时按权限规则授权重跑，不要改 Dockerfile 绕过。
- `failed to fetch oauth token`、`auth.docker.io/token: EOF`、TLS timeout、DNS temporary failure 和
  `ECONNRESET` 属于 Docker Hub / 构建依赖网络错误，不是 Dockerfile 语法错误。为保留 BuildKit 动态进度，
  打包脚本不捕获构建输出，也不自动重试；失败详情从完整日志确认后手动重跑。PowerShell 或
  `.local/gitlab.env` 中的 Agent/Provider 代理不能代理 BuildKit 拉取 `FROM`，应在 Docker Desktop 中配置代理。
- Backend 构建在 `RUN` 步骤长时间显示 pip 的 `Downloading ...whl` 时，可在仓库根目录执行
  `docker build --progress=plain -f deploy/backend.Dockerfile .`，查看逐行输出和已完成下载的速率。
  如果下载超时，检查 Docker 构建环境到包索引和文件下载端点的连接。PyPI 默认使用 `pypi.org` 和
  `files.pythonhosted.org`，与拉取基础镜像使用的 Docker Hub 属于不同服务。默认 PyPI 下载较慢时，可按
  [开发、部署与验收指南](42-development-deployment-and-validation-guide.md#仅打包或手动部署)为本机打包设置 `PIP_INDEX_URL`。
- 只修改 Agent Worker 时可使用
  `scripts/package-docker-deploy.ps1 -AgentWorkerOnly -ReuseVersion <上一个完整版本>`。增量模式仍输出四个
  应用镜像的完整离线包，但 Backend、Frontend 和出站代理复用指定旧版本；不得用它掩盖这些组件本身的改动。
- Stage 3 升级停在 `Waiting for Backend Agent Settings and Stage 3 metrics...`，且静态页面正常、`/api/health`
  返回 502 时，先在 `runtime` 执行 `docker compose ps`、`docker compose top backend` 和
  `docker compose logs --tail=80 backend`。Backend 在启动 Gunicorn 前先执行数据库迁移，长时间执行的迁移会延后 API 监听。
  如果容器仍在运行迁移，从实际数据库连接只读查看会话状态和迁移账本；本次 MySQL 5.7.31 的 V62 耗时约 201 秒。
  迁移完成后，核对脚本输出 `Stage 3 deployment completed.`，并复查公网健康检查及 Agent Settings 接口。
- 若 `Stage 3 deployment completed.` 之后报 `service "agent-worker" is not running container #2`，
  先在运行目录用 `docker compose ps -a agent-worker` 核对实际副本编号。曾有两个健康副本编号为 1 和 4，
  旧版部署控制台按 `--index 1`、`--index 2` 检查挂载时误报失败。当前控制台通过 `docker compose ps -q agent-worker`
  核对运行数量，再对每个实际容器执行 `docker exec <容器ID> sh -c 'test -r /workspaces && test -x /workspaces'`。
  同时核对各服务镜像版本、前端 `/api/health`、Agent 开关和在线容量，避免仅凭编号缺口重复升级。
- Stage 3 升级时，Worker 容器显示 `Started` 但 `onlineCapacity` 持续为 0，可先用
  `docker compose logs --tail=80 agent-worker` 检查启动异常。若日志报 `No module named 'app.agent_review.schemas'`，
  检查 Worker 和独立 Agent CLI 镜像是否一并打包共享 schema、提示词元数据、标准提示词模块和 Pydantic 2。
  两个镜像按清单复制 Python 模块，并在构建时用运行用户导入入口模块。新增顶层共享模块时同步更新两份 Dockerfile
  的复制清单，例如缺少分级提示词会触发 `No module named 'app.review_severity'`。若打包日志只记录构建退出码，
  可用 `docker buildx history ls` 找到失败的 Worker 构建，再用 `docker buildx history logs <构建 ID>` 读取原始回溯。
  例如组前计划曾为调用脱敏函数而导入 `app.code_quality.repository`，导致 Worker 构建失败。后端与 Worker
  共用的脱敏函数位于 `app.code_quality.redaction`，两个轻量镜像都按文件复制它。修复后从仓库根目录执行
  `docker build --progress=plain -f deploy/agent-review-worker.Dockerfile .` 复验导入步骤。
- 误报评估连续出现「已领取 → 领取超时」，连「等待模型响应」都没有时，检查领取时刻的 Worker 日志。
  曾因领取后才导入 `app.review_memory.assessment`，轻量镜像启动和心跳正常，处理评估时却报
  `ModuleNotFoundError: No module named 'app.review_memory'`。结果校验类型放在已打包的 `app.agent_review.schemas`，
  评估依赖在 Worker 入口导入，让镜像构建时的导入检查覆盖该路径。更新所有 Worker 后再对失败记录点「立即评估」。
- 非 root Squid 容器若启动后立即退出，先检查是否仍尝试写默认 PID 文件；只读代理镜像可配置 `pid_filename none`，并关闭 cache/access log，再用 `squid -k parse -f /etc/squid/squid.conf` 验证。仅设置 `read_only` 不能限制外网，必须结合 internal network 与域名白名单代理或等效防火墙。
- Docker 前端镜像构建使用 `npm ci`，要求 `frontend/package.json` 和 `frontend/package-lock.json` 同步。不要使用 `latest` 或浮动顶层依赖；更新依赖后同步 lock。
- 如果本机 npm 与 Dockerfile 的 Node / npm 版本差异导致 lock 不一致，用与 Dockerfile 一致的 Node 镜像更新 lock。
- 离线部署升级时，`runtime/.env` 会保留。修改新包里的 `.env.example` 不会自动影响线上配置，需要同步修改运行目录的 `.env`。
- 离线升级会累积旧镜像和旧版本目录；清理前先确认当前 `APP_VERSION`、容器状态和回滚需求。
- `deploy-stage3.sh upgrade/scale` 只在最终健康检查通过后清理当前 Compose 项目的
  `created / exited / dead` 容器，使用运行中 Backend 的 `com.docker.compose.project` 标签限定范围且
  不强制删除。不同版本目录或不同 `COMPOSE_PROJECT_NAME` 留下的容器不会自动跨项目清理；先用
  `docker ps -a` 核对 Compose project/service 标签，再人工处理，禁止直接使用无项目过滤的
  `docker system prune`。
- 离线包上传后必须在版本目录执行 `./load-images.sh`，不能只执行 `chmod` 后直接进入 `runtime`。加载脚本会加载本版本全部镜像、自动更新 `runtime/docker-compose.yml` 和 `APP_VERSION`，无需手工复制 Compose。
- Windows 的 `bash.exe` 可能只是未安装 Linux 发行版的 WSL 启动器，执行 `bash -n` 会报
  `CreateProcessCommon ... /bin/bash: No such file or directory`，不能据此判断部署脚本语法错误。若本机已有
  `python:3.12-slim-bookworm` 等可信 Debian 镜像，可用禁网、只读挂载的临时容器执行
  `bash -n /workspace/deploy/deploy-stage3.sh`；不要为语法检查联网拉取未知镜像，也不要把真实 `.env` 挂入容器。
- 远程 Docker Compose 若提示 `services.backend.env_file.0 must be a string`，说明运行文件使用了当前 Compose 不支持的 `env_file.path/required` 长语法。当前 Compose 已逐项声明容器环境变量，并由运行目录 `.env` 完成插值，因此应移除该 `env_file` 块；不需要升级 Docker 或删除现有 `.env`。
- `deploy-remote.ps1` 的 SSH 指纹校验失败时，先核对 `ssh2` 协商的服务器主机密钥类型。同一台服务器可同时提供 RSA 和 ED25519 主机密钥，两者的指纹不同。若已有可信的 RSA 指纹，可用 `ssh2` 指定 `rsa-sha2-512` 或 `rsa-sha2-256` 建立连接，并在远端执行 `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub -E sha256`。核对该输出与默认握手协商的 ED25519 指纹一致后，再填写 `-HostKeyFingerprint`。
- Backend 容器日志出现 `Checksum mismatch for applied migration` 时，先比对最近成功部署和故障镜像中对应 SQL 文件的字节及换行。V58 起按 LF 交付，Backend 镜像构建会统一这些文件的 CRLF。更早版本的已发布文件包含历史换行差异，排查时保留已发布字节和迁移账本。

## 端口与外链

- 本地 Python 后端默认端口与前端代理必须同步，常用后端端口为 `8090`，前端开发端口为 `5173`。
- Docker 部署中：

```text
PUBLIC_HTTP_PORT = 用户浏览器和 GitLab webhook 访问的宿主机端口
PLATFORM_BASE_URL = 后端生成外链时使用的公开地址
BACKEND_PORT = 容器内后端监听端口，只在 Docker 网络内使用
```

- `PUBLIC_HTTP_PORT` 和 `PLATFORM_BASE_URL` 通常应指向同一个用户可访问地址；`BACKEND_PORT` 不应暴露给用户配置 webhook。

## 浏览器控制台与扩展噪声

- 首页只剩指标卡时，先查看缺失区块的 DOM 和实际尺寸。已验证仪表盘旧类名 `.ad-title`、`.ad-panel` 与 EasyList 的元素隐藏规则重名，线上 Chrome 中标题和四个面板均为 0 × 0。仪表盘改用 `agent-runtime-` 样式前缀后，在同一 Chrome 的本地页面可见。 [EasyList](https://easylist.to/easylist/easylist.txt)
- 控制台出现 `Immersive Translate ERROR: sync dynamic-i18n error Error: dynamic-i18n version mismatch: expected 6, got 5`，表示沉浸式翻译扩展自身运行代码与已缓存或同步的动态国际化数据版本不一致，不是平台 React、接口或运行总览异常。
- 判断时先看错误来源：若 stack / source 为 `chrome-extension://`、`moz-extension://` 或明确包含 `Immersive Translate`，并且在禁用该站点的扩展或无扩展浏览器中不再出现，应作为浏览器环境噪声排除。不要通过修改 CSP、前端 bundle、i18n 资源或吞掉全局 console error 来掩盖扩展错误。
- 处理顺序：先更新沉浸式翻译扩展并重新加载页面；仍存在时重载扩展或重启浏览器；只有扩展自身功能持续异常时，才按其官方反馈渠道处理。清除扩展数据或重装可能丢失个人配置，不作为默认动作。
- 只有错误来源指向平台同源 `/assets/*.js`，或在无扩展浏览器中仍能复现页面白屏、接口失败、交互/动画异常时，才进入平台前端缺陷排查并登记对应专题。

## Agent Review 本地密钥

- 设置页填写 DeepSeek Key 后“保存”仍为禁用，且页面显示 `未配置 AGENT_REVIEW_CONFIG_ENCRYPTION_KEY`，说明缺少的是后端加密主密钥，不是输入框或保存接口失效。不得删除该门禁或降级为明文落库。
- 执行 `.\scripts\init-agent-review-secrets.ps1` 可安全补齐 `.local/gitlab.env` 中缺失或空白的加密主密钥与 Worker Token；脚本不覆盖非空值、不接触 DeepSeek Key，也不回显生成的秘密。
- `.local/gitlab.env` 只在后端进程启动时加载。生成后必须重启 `scripts/run-backend.ps1 dev`，浏览器刷新和 uvicorn 源码热重载都不能替代进程重启。
- 如果数据库里已有加密的 Agent Key，不要随意轮换或丢失 `AGENT_REVIEW_CONFIG_ENCRYPTION_KEY`；旧密文无法用新主密钥解密。需要轮换时应先设计显式迁移流程。
- Windows 本地后端不要直接执行生产完整 Compose 来“补一个 Worker”，否则可能额外启动连接同一数据库的 backend 并形成重复调度。使用 `.\scripts\run-agent-worker.ps1 start`，它只启动 Windows 专用 Worker 和代理。
- Docker internal 网络不能假设可直接解析或访问 `host.docker.internal`。Windows 专用方案通过双网卡代理严格放行 `host.docker.internal:8090`；不要把 Worker 直接加入普通网络来绕过连接问题。
- Docker Desktop 可能同时返回 IPv6/IPv4，而 Squid 5 已移除 `dns_v4_first`。Windows 一键脚本会查询实际 IPv4 host-gateway，并生成 `.local/agent-review-squid-hosts` 只读挂载给代理；不要硬编码 Docker Desktop 网段。
- 配置测试约 90 秒返回 `AGENT_TIMEOUT` 时，先确认运行时。Claude CLI 路径检查子进程是否正确继承代理变量，HTTP Runner 检查模型端点和出站链路。CLI 子进程只选择性继承代理变量。局域网上游代理配置在 Squid 的 `AGENT_REVIEW_UPSTREAM_PROXY`。
- `connect_error: [Errno -2] Name or service not known` 是发起请求一侧的 DNS / 出站链路错误，不是模型业务错误。Agent 可用但普通 DeepSeek 失败时，通常是只配置了 `AGENT_REVIEW_UPSTREAM_PROXY`；普通 Provider 应配置 `CODE_QUALITY_REVIEW_PROXY`，该变量只代理模型请求，不要用全局 `HTTP_PROXY` 误伤 GitLab、钉钉和内网请求。
- Linux 生产不使用 Windows 专用 Compose。生产 Worker 通过 internal 网络访问 Compose backend，并与 backend 只读挂载同一个 `LOCAL_REPO_WORKSPACE_HOST_DIR`。
- Backend 和 Worker 内的共享目录挂载路径可能不同。Git linked Worktree 的 `.git` 文件记录 Backend 绝对路径。在 Worker 补取历史 MR Diff 时，使用 Job 保存的相对 Git 元数据目录解析到 Worker 自己的挂载，再显式传给 Git。排查时同时检查 Worker 镜像包含 Git、相对目录在只读挂载内可读，以及 `HEAD` 与任务冻结提交一致。 [76 历史 MR 补取](76-agent-review-large-diff-production-validation-plan.md#4-阶段二--历史-mr-固定提交补取与覆盖诊断)
- Windows 的 `run-backend.ps1 dev` 会异步启动 Worker，不能在 uvicorn 启动前同步等待 Worker 心跳，否则会形成启动死锁。失败详情查看 `.local/agent-worker-startup.*.log`；设置 `AGENT_REVIEW_AUTO_START_WORKER=false` 可排除 Docker 启动因素。
- Worker 镜像存在时，`run-agent-worker.ps1 ensure` 会复用镜像；若宿主 Backend/Worker 心跳契约已更新，可能表现为容器
  长期 `health: starting` 且本地池无节点。先比较宿主与容器内 `worker.py` 摘要，确认过期后使用
  `run-agent-worker.ps1 start` 强制重建，不要把问题误判为远程 Worker 竞争。
- 只读 Squid 镜像的入口若要在 `/tmp` 生成运行期配置，Compose 必须提供受限 tmpfs；否则代理会因
  `cannot create /tmp/...: Read-only file system` 重启。Windows 专用代理还必须显式使用启动脚本生成并挂载的
  `/etc/squid/squid.conf`，否则通用代理配置不包含本地 Backend 的 HTTP 8090 例外，Worker 心跳表现为 Squid 403。
- Windows 工作区打包 Linux 镜像时，所有 `.sh` 必须保持 LF。若代理日志反复出现
  `exec /usr/local/bin/agent-egress-proxy-entrypoint: no such file or directory`，但镜像内文件实际存在且有执行权限，
  用 `od -An -t x1 -N 12` 检查 shebang；`#!/bin/sh` 后出现 `0d 0a` 表示 CRLF 导致内核查找不存在的
  `/bin/sh\r`。仓库通过 `.gitattributes` 强制 LF，代理 Dockerfile 构建时还会清理行尾作为二次保护；旧镜像必须
  使用新版本号重新构建和加载，单纯重启或重建旧镜像容器不能修复。
- 自动启动只作用于 Windows `dev`，不得影响 `test`、`lint`、`migrate` 或 Linux runtime。远程离线包继续使用 `docker-compose.runtime.yml`，不要把 `docker-compose.windows-agent.yml` 上传叠加到生产环境。
- 不要让 Windows 本地 Backend 与 Linux 生产 Backend 同时连接同一生产数据库。旧版本使用无时区 `DATETIME` 和
  `datetime.now()` 判断 Worker 心跳、租约，UTC 与东八区进程并存会把刚领取的任务误判为超时 8 小时。修复后
  Agent 租约统一存 UTC，Compose 也显式设置 `TZ=UTC`；页面统一转换为 `UTC+8` 展示。
- 容器 healthcheck 在 `workerPool.nodes` 按自身解析后的 Worker ID 查找节点，要求 `online=true`。池级 `workerStatus`
  只反映整体状态。Windows 启动脚本判断能否接单时还会排除 `DRAINING` 节点。

## 数据库与迁移

- Python 后端优先使用 `DATABASE_URL`：

```powershell
$env:DATABASE_URL="mysql+pymysql://root:root@localhost:3306/ai_code_review?charset=utf8mb4"
```

- 如果沿用旧 `MYSQL_URL`，不要把 JDBC 专属参数如 `serverTimezone`、`useSSL`、`allowPublicKeyRetrieval` 透传给 PyMySQL。
- `/api/health` 不访问数据库，不能仅凭 health 判断数据库链路可用；还应访问 `/api/review-tasks` 或 `/api/projects`。
- Python 后端以 `backend-python/migrations/bootstrap_sql/` 为 schema 基准，日常不要依赖 legacy Java Flyway 迁移。
- V62 遇到已由运行期补齐的 `review_snapshot_json` 时，MySQL 反射可能返回带 `COLLATE` 后缀的 `TEXT`。先核对实际列类型、可空性和默认值，迁移器按基本类型识别等价列并登记 V62。保留已有列和数据。
- V69–V72 同样可能遇到运行期已补齐的文本列。若 V72 提示 `severity_policy_json is incompatible`，先核对实际列是否为可空 TEXT；SQLAlchemy 在 MySQL 8 上可能将其显示为 `TEXT COLLATE "utf8mb4_unicode_ci"`。按基本类型核对，V71 的排除项列仍须为 MEDIUMTEXT。
- Windows 用 MySQL 8 客户端还原含中文的 UTF-8 备份时，若提示 `Unknown command '\n'`，在还原命令中显式指定 `--default-character-set=utf8mb4`。先在独立空库验证还原与数据行数。
- Agent Worker 上线后若出现 `1064 ... near 'SKIP LOCKED'`，通常是后端连接到了 MySQL 5.7。Agent Job claim 在 MySQL 5.7 下必须使用带行锁的普通 `FOR UPDATE` 串行领取，在 MySQL 8.0+ 才使用 `FOR UPDATE SKIP LOCKED`；不要通过移除行锁来规避语法错误。生产仍推荐 MySQL 8.0+。
- MySQL 5.7 不支持 `COUNT(*) OVER (...)`、`ROW_NUMBER() OVER (...)` 等窗口函数；列表接口出现 `1064 ... near '(PARTITION BY ...'` 时，先从后端实际数据库连接执行 `SELECT VERSION()`，不能用同机其它 MySQL 容器的镜像版本代替。关联摘要使用分组计数与有序、有限条数的标量子查询兼容，保留总数与预览上限，无需迁移数据库。
- 手动 SQL 使用 `@变量` 与 `utf8mb4_unicode_ci` 列比较时，只有 `SET NAMES utf8mb4` 可能让变量采用 `utf8mb4_general_ci`，在 MySQL 5.7 报 `1267 Illegal mix of collations ... for operation '='`。`SET NAMES ... COLLATE ...` 不会追溯修改已有变量的排序规则；客户端单独重跑语句或恢复连接设置时，仅设置会话规则仍可能报错。核对目标列规则后，在比较及混合文本拼接处显式使用 `CONVERT(@变量 USING utf8mb4) COLLATE utf8mb4_unicode_ci`，创建、查询、回滚均需覆盖，不需要修改表结构；事务中报错后先在同一会话 rollback，再完整重跑。
- Runtime 返回 500、迁移账本落后时，分别核对实际列和失败 SQL。已验证 MySQL 8.0.45 上 Worker 登记表的 `worker_id` 使用 `utf8mb4_0900_ai_ci`，调度表的 `lease_owner` 使用 `utf8mb4_unicode_ci`，两列关联时报 1267。查询在租约 owner 表达式上显式使用 MySQL 5.7 同样支持的 `utf8mb4_unicode_ci` 后恢复。
- MySQL 5.7 的只读事务会拒绝 `EXPLAIN INSERT/UPDATE`，报 `1792 Cannot execute statement in a READ ONLY transaction`；这不能直接证明原 SQL 有误。核对语法和执行计划时可在普通会话中仅执行 `EXPLAIN`，结束后 rollback；不要为了验证语法执行实际写语句。

## GitLab 本地仓库上下文

- `GITLAB_TOKEN` 能访问 REST API，不代表 Git HTTP clone / fetch 一定成功。部分 GitLab 实例需要 Basic Auth 语义，例如用户名 `oauth2`、密码为 token。
- Git 命令不要把 token 拼进 clone URL，避免日志、命令行和 progress 泄露凭据；应使用临时 Git env config 注入认证头，并保持 `GIT_TERMINAL_PROMPT=0`。
- `projects.repository_url` 必须归一化为运行环境可访问的 `GITLAB_BASE_URL` 地址。Webhook payload 中的容器内 hostname 可能导致 clone 失败。
- Windows 本地 worktree 会被仓库里的非法文件名阻断，例如路径包含 `?`。mirror fetch 可以成功，但 `git worktree add` checkout 会失败。此类仓库建议在 Linux / WSL / Linux Docker volume 上运行高准确模式，或先清理非法文件名。
- Push webhook 的事件 SHA 与分支当前 SHA 不一定相同，临时分支或 force-push 后尤其常见。普通 mirror fetch 后若事件 SHA 不可检出，应先按精确 SHA 定向 fetch 并重试；服务端仍不允许获取时必须明确降级，不能改用分支最新提交冒充事件版本。
- 本地引用搜索优先使用 `rg`；后端 Docker 镜像应包含 `ripgrep`，Windows 等环境找不到 `rg` 时可回退到仓库自带的 `git grep`，避免仅因搜索工具 PATH 不同而中断上下文准备。
- `LOCAL_REPO_PREPARED` 是历史 progress 状态，不代表当前 task worktree 仍存在。删除 `.local/review-workspaces` 后，需要重新触发 AI Review 才会重新准备 workspace。
- `review-workspaces` 为空不一定是清理任务导致。先检查 `LOCAL_REPO_CONTEXT_ENABLED`、GitLab token 权限、仓库 URL、commit / branch ref、Docker volume 映射和任务详情里的工作区诊断。

## 追加规则

- 环境、脚本、部署、Codex、检索、工具链的新坑追加到本文。
- 业务规则误判、接口语义、前端展示逻辑、AI Review 产品行为写入对应设计文档或 `docs/24-bug-log.md`。
- 如果一个问题同时包含业务和环境因素，只在本文记录可复用的环境判断方法，把业务结论放到业务文档。
