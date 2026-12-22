# 性能检测与功能守恒

检测脚本只操作合成数据和独立 profile，不复用运行中用户数据，也不发送通知或调用模型。首批产物写入 `artifacts/performance-current/`，Chat/编辑器保留内存基准写入 `artifacts/performance-retention/`。各层分别报告，不能把某一层的收益当作整个应用收益。

Windows 文件首开、终端输出卡顿、批量切换与保存完整性见[桌面编辑器对测](editor-prototype/README.md)。该组直接运行生产构建，在临时工作区使用合成数据或指定 JSON 的只读副本，结果位于 `artifacts/editor-migration/`。

## 1. 历史扫描隔离基准

优化前运行 `node scripts/performance/corpus-benchmark.mjs baseline`，优化后运行 `node scripts/performance/corpus-benchmark.mjs candidate`。先将当时的扫描实现打包快照，再分别启动五个新 Node 进程处理同一个约 55 MiB JSONL。再次测冻结基线使用 `node scripts/performance/corpus-benchmark.mjs baseline --reuse`，不要重新生成 baseline bundle。

固定元数据、模型切换与 token_count，夹杂较大但不参与记账的合成消息正文。输出文件包含 fixture/bundle SHA-256、五次原始结果、中位数、完整观测摘要。candidate 与 baseline 的观测摘要不一致就失败；同一语料与同一统计结果是性能比较的前提。这里的 ledger 是只计算摘要的替身，未计量 SQLite 提交，也未模拟真实用户全部历史分布。

指标：总耗时、1 ms 分辨率的事件循环延迟直方图最大值、2 ms 采样的堆/RSS 峰值、OS 进程高水位 RSS。采样可能漏掉同步期间的瞬时峰值，故同时报告进程高水位。数字包括进程基线，不能当作净分配量。最大延迟不是用户输入 p99；超长单行仍可能占用一次不可中断 JSON.parse。

## 2. 工具区浏览器基准

PowerShell 示例：

```powershell
$env:NO_PROXY='127.0.0.1,localhost'
$env:HTTP_PROXY=''
$env:HTTPS_PROXY=''
$env:JANUS_E2E_PORT='41847'
$env:JANUSX_PERF_LABEL='baseline'
npx playwright test tests/e2e/workbench-performance.spec.ts --project=island --workers=1
```

优化后将标签改为 `candidate`。这些环境设置只用于当前测试 shell；本地代理可能把未监听端口返回为 HTTP 成功，导致 Playwright 误判端口已占用。

使用真实工具菜单、TerminalArea 和布局组件，Electron/PTY 边界采用现有 fixture。30 次点击测 click handler 到两次 rAF 的显示机会代理值，验证菜单已打开；40 次工具比例变化用 React Profiler 记录提交次数与 actualDuration 总和，同时记录 Long Tasks。它不是硬件输入到屏幕的延迟，不模拟持续终端输出，不直接证明现场菜单卡顿消失。普通测试默认跳过测量，避免硬件差异导致功能 CI 失败。

功能回归另外执行 `tests/e2e/global-tools.spec.ts`，覆盖窗口变窄、快速反转、项目切换、嵌套分屏、浏览器身份和 Markdown 内容归属。

### 多会话与多工具同时打开

在工程根目录分别构建两版。比较较早版本时，两边保留相同的 `tests/e2e/island-harness/onboarding.tsx` 和 `workbench-load.tsx` 测试入口。每次构建和采样都指定新目录，父目录需已存在。

```sh
node scripts/performance/workbench-load.mjs build artifacts/workbench-before
node scripts/performance/workbench-load.mjs build artifacts/workbench-after
node scripts/performance/workbench-load.mjs sample artifacts/workbench-before artifacts/workbench-before-1
node scripts/performance/workbench-load.mjs sample artifacts/workbench-after artifacts/workbench-after-1
```

在同一台机器交替采样至少三轮，按场景取中位数。可在 `sample` 末尾加场景名，单独复测一组。

下表为 2026 年 12 月 19 日的同机实测，按改动前 → 改动后列出三轮中位数。基线包含当时工作树已有的改动，优化版只叠加本次性能改动。环境为 Apple M6、24 GiB、macOS 27.0、Electron 45.3.3。这些数值用于同机对照，不作为跨设备的通过门槛。

| 场景 | 会话 | 工具 | 文件 | 载入 ms | 渲染工作集 MiB | 输入主线程 ms / 次 | 交互长任务数 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| small | 1 | 0 | 0 | 83.3 → 63.4 | 235.0 → 232.8 | 6.78 → 5.91 | 0 → 0 |
| sessions | 24 | 0 | 0 | 1,192.2 → 311.4 | 329.8 → 302.7 | 15.86 → 7.82 | 3 → 0 |
| tools | 1 | 12 | 500 | 223.9 → 115.4 | 258.8 → 252.9 | 15.91 → 6.61 | 0 → 0 |
| mixed | 24 | 12 | 500 | 2,211.9 → 436.1 | 362.5 → 329.0 | 28.83 → 8.78 | 8 → 0 |
| heavy | 40 | 16 | 1,000 | 6,083.0 → 866.5 | 450.5 → 370.1 | 74.89 → 10.00 | 46 → 1 |

长任务数统计本组所有交互中浏览器报告的至少 50 ms 的任务。仅在同一行内比较，两版都核对了实际加载的会话、终端、工具与文件数量。最重场景的会话切换主线程时间从每次 112.8 ms 降至 31.5 ms，工具切换从 50.1 ms 降至 25.6 ms。单会话场景输入的两帧 P95 基本不变。

每组使用独立的隐藏 Electron 窗口，内容区为 1440 × 900。实际渲染工作台、对话、终端、文件树、Git 和用量面板。每个会话提供 40 条合成消息。文件树和 Git 以外的工具是带输入框的测试扩展。IPC、模型和文件内容由测试数据提供。另在 `tools` 组搜索 1,000 个已加载的目录，核对所有匹配项与收起行为。

`mixed` 组另外将全部会话切换到等待、运行中和需要输入三种状态。每次等待 450 ms 后连续观察 3.5 秒。`activity` 记录主线程任务时间和系统可提供的各进程 CPU 毫秒数。GPU 进程的 CPU 时间不代表显卡利用率。对照时保持系统动画偏好和屏幕刷新率一致。

每组输出原始 JSON 和工作台、用量面板截图。`loadMs` 从批量添加会话和工具开始，到当前对话末条和末个文件出现为止。启动应用和外部 CLI 不计入该时段。`averageMs.TaskDuration` 是同一组操作期间渲染主线程的总任务时间除以操作数。`p50`、`p95` 用两次动画帧估计显示机会，包含等待帧的时间。用量面板每轮只打开一次，比较多轮结果。

内存采样前请求垃圾回收，分别记录渲染进程工作集、JS 堆、Blink 堆和节点数。各口径存在重叠，不能相加。`idle` 在关闭用量面板并空闲 5.5 秒后采集，`closed` 在关闭测试工具和会话 1 秒后采集。工作集可能保留已分配的页，单次采样不能证明泄漏。普通回归运行 `tests/e2e/workbench-performance.spec.ts`，直接检查草稿、工具状态、后台渲染次数和用量明细。

## 3. 隔离 Electron 启动

优化前后分别构建，不覆盖正在使用的 `.cache` 或 `out`：

```powershell
npx electron-vite build --outDir artifacts/performance-current/baseline-app
npx electron-vite build --outDir artifacts/performance-current/candidate-app
node scripts/performance/desktop-sample.mjs baseline
node scripts/performance/desktop-sample.mjs candidate --check-editor
```

必须在优化前保存 baseline-app；两条构建命令不是在优化后连续运行来制造“基线”。每次启动生成独立空白 profile，与本机开发依赖共用 Electron，保留测量文件便于检查。记录首个 root 内容出现时间、启动后目标 5/30 秒各进程的 Private Bytes/Working Set、JS heap 和 main 10 ms 定时器滞后；如果首屏晚于 5 秒，实际采样以 `actualElapsedMs` 为准。首个内容可能是 loading，不称为可交互完成；JS heap API 可能量化，优先结合进程指标。

`--check-editor` 在采样后进入项目高级 JSON 编辑，用键盘替换实际 CodeMirror 文档，经过 onChange、校验与审批保存配置；随后打开独立文件编辑器，用键盘验证查找、编辑和真实磁盘保存。这些操作不混入空白启动内存。`--checks-only` 跳过内存采样，仅执行功能检查并单独写文件。`--check-terminal` 创建独立 cmd PTY，测 20 个未提交字符的 IPC→PTY 回显，保留首个输入与后续输入的区别；不执行命令，结束后销毁该测试终端。该值不含 xterm 绘制，不等于按键到屏幕时间。

首次加载编辑器可能稍慢，是避免提前常驻的代价。运行前后顺序交错并避免同时构建/压测，区分 OS 文件缓存和应用改动影响。运行中的真实会话、后台外部进程仍可能干扰本机绝对耗时，不能据单次运行承诺比例。每次成功采样追加到 `desktop-*-runs.json`，避免只保留最有利的一次。

## 4. Chat 恢复与编辑器缓存

优化前运行 `node scripts/performance/retention-benchmark.mjs baseline` 冻结 Chat store 和 editor store 的独立 bundle，优化后运行 `node scripts/performance/retention-benchmark.mjs candidate`。复跑已冻结实现使用 `baseline --reuse` / `candidate --reuse`。不要在修改后重建 baseline。Electron 路径使用隔离替身，文件读取由合成数据提供，不访问真实 profile。每场景五个新 Node 进程，记录源码 bundle 和语料摘要，候选完整恢复结果/文件内容摘要必须与基线一致。

Chat 语料为 128 个相互链接的全量修订，44,634,409 字节；每份包含 40 条正文。测恢复耗时、事件循环最大延迟、采样堆峰值、进程高水位 RSS 及恢复后 GC 的堆。该优化减少旧修订同时存活造成的峰值，最新会话正文仍需加载，恢复后的保留堆不应被表述为同比下降。

编辑器通过真实 store 连续开关三批各 80 个文件，其中四分之一是图片 base64；每个内容是独立的 512 KiB 字符串。每 8 次操作让出事件循环，每批使用受控 GC 测保留堆，另外测 200 次最近文件重开的 p95 和读取次数。字符串按 UTF-16 估算，因此缓存的 16 MiB 预算不等于观测堆大小。总耗时包括生成数据、内容哈希、采样和 GC，不等于实际磁盘、CodeMirror 或用户点击耗时；不能用这一层的 p95 宣称界面延迟达标。受控 GC 只用于测试，不在产品运行中强制 GC。

当前功能命令：

```powershell
npx vitest run tests/unit/janus-chat-store.test.ts tests/unit/janus-chat-conversations.test.ts tests/unit/janus-chat-engineering.test.ts tests/unit/editor-cache.test.ts tests/unit/editor-tabs.test.ts tests/unit/editor-find.test.ts tests/unit/editor-window-manager.test.ts tests/unit/editor-viewed-ipc.test.ts tests/unit/terminal-editor-scope.test.ts tests/unit/file-tree-move.test.ts tests/unit/workspace-ipc-contract.test.ts
npm run typecheck
npx eslint src/main/janus/chat-store.ts src/renderer/src/stores/editor.ts
npx electron-vite build --outDir artifacts/performance-current/retention-app
node scripts/performance/desktop-sample.mjs retention --check-editor --checks-only
```

功能边界包括修订重复/分支/孤立关系、坏行与断尾、跨块 UTF-8/CRLF、完整无换行尾行、旧 JSON 回退、未先 load 的连续 save；编辑器包括字节/条目预算、LRU 命中、大文本/图片跳过、未保存编辑、保存中继续编辑、关闭/删除/重命名/工作区失效和在途读取竞争。实际 Electron 检查验证编辑与落盘，不做本轮空白启动内存比较；此阶段收益依赖历史与文件规模。

## 功能门槛与本轮边界

先运行 history/coordinator/accounting/corpus/projection 的单测，再跑工具区和编辑器功能，再审查数据语义，最后采样比较。Codex event 模式按块校验全部 JSONL，但只保留记账记录；旧 cumulative 模式及哈希检测保持原路。完整尾行无换行、半写尾行、CRLF、多字节、坏行、分叉继承、重复事件、模型变化及取消都有兼容性约束。

本轮不是跨重启增量解析，也没有迁移数据库到 worker；Claude/Pi、活动终端 cumulative 读取、SQLite 主线程事务、多终端总输出预算仍需后续工作。蓝图、知识库与历史统计继续启用。长会话现场需要补采 CPU profile、真实输入延迟和保留堆，当前基准只回答指定场景。

## Terminal pre-launch baseline

Run `node scripts/performance/terminal-baseline.mjs [workspace] [baseline-revision]` from the checkout. Defaults are the repository workspace and `HEAD`; pass the original revision again after committing the optimization. The probe bundles the production tracker and scanner from that revision and the working tree, alternates three samples each, and records registration time followed by a real PTY ready marker. Windows uses bundled ConPTY, as the application does. It reads the workspace without changing its files; keep other writers idle so snapshot digests can be compared.

Results, source copies and bundles are written under `artifacts/terminal-startup-performance/`. All six complete snapshot digests must match. Measurements exclude Electron startup, hook installation, CLI initialization, renderer paint and interactive readiness; the OS cache is not flushed. This is a component comparison, not an end-to-end desktop speed claim.

The legacy marker does not answer terminal capability requests. Bundled ConPTY can therefore wait approximately three seconds in that probe; do not interpret that interval as normal xterm startup cost.

For a working-tree comparison, run `node scripts/performance/snapshot-startup-probe.mjs --freeze` **before editing**, then run `node scripts/performance/snapshot-startup-probe.mjs` after the change. It preserves the frozen scanner, alternates three foreground samples per version and checks complete snapshot digests. Keep workspace writers idle during sampling. Results and exact sources are in `artifacts/terminal-startup-investigation/`; it measures capture only, with no memory or full-desktop claim.

On Windows, `node scripts/performance/pty-startup-probe.mjs` independently runs twelve isolated cmd marker probes: bundled/system ConPTY, with/without capability replies, three samples each. It records spawn, first-byte and marker timings plus control sequences in `pty.json` in the same directory. The real xterm reply/replay behavior is checked by `npx playwright test tests/e2e/terminal-startup.spec.ts --project=island --workers=1`.

## Native Claude startup and overlapping preparation

`node scripts/performance/claude-startup-probe.mjs --freeze` bundles the current adapter before editing. `--baseline` then measures one original start; no flag compares three alternating before/after samples. The Windows probe uses `JANUSX_TEST_CLAUDE_BIN` or the standard npm native executable, creates a separate home/config/workspace with a localhost fixture, accepts trust only there, and requires zero model requests during startup. It stops only its own workers and isolated daemon. Reports and frozen sources are under `artifacts/claude-startup-performance/`. It does not measure app rendering or use the user's provider credentials.

`node scripts/performance/launch-preparation-probe.mjs` compares serial and overlapping native `--version` probing plus production foreground capture, three alternating samples each. Reports under `artifacts/terminal-startup-round2/` include full snapshot digests; keep workspace writers idle. This is a component comparison, not a measurement of the entire IPC/Agent startup. Production `preparationMs` and `baselineMs` now overlap, so their sum is not total startup time.

Set `JANUSX_PERF_DIRECTORY` to a separate artifact directory when freezing a new round with `snapshot-startup-probe.mjs`; retain earlier frozen baselines instead of overwriting them after edits.

## 隐藏终端的驻留内存

在 Windows 上用 `node scripts/performance/terminal-resident-memory.mjs baseline` 构建并测量优化前的终端页面。切换到待测改动后运行 `node scripts/performance/terminal-resident-memory.mjs candidate`。随后交替用 `baseline --reuse` 和 `candidate --reuse` 复测两份已冻结的页面。两版应使用相同的 Electron、依赖和窗口尺寸。

每轮启动一个独立的 Electron 渲染进程，挂载三个实际终端组件，前台终端空闲，两个后台终端各接收相同的 160 帧合成 PTY 输出。脚本核对后台光标查询的回复，并在切回每个终端后核对最后一屏。Windows 计数器记录输出前、输出结束及空闲五秒后的私有工作集和私有提交量，最后采集 Blink 原生堆。测量期间由运行时自行回收内存。

原始 `sample.json` 分轮写入 `artifacts/terminal-resident-memory/`。用 `JANUSX_PERF_DIRECTORY` 指定本轮目录，便于保留基线和多轮样本。该负载衡量终端渲染进程，整机和外部 CLI 的内存需分别采样。

## 工具箱蓝图首屏

先在旧代码上冻结签名插件和 Electron 构建，再在新代码上构建到另一个新目录。在各自版本的工程根目录执行构建。旧版本可用新版本探针的绝对路径。两次采样使用同一份 JanusX Notes 副本。构建目录的上级需已存在，`sample` 为每组试验创建独立项目副本和空 profile。

```sh
node scripts/performance/blueprint-open.mjs build artifacts/blueprint-before
node scripts/performance/blueprint-open.mjs build artifacts/blueprint-after
node scripts/performance/blueprint-open.mjs sample artifacts/blueprint-before --fixture 5
node scripts/performance/blueprint-open.mjs sample artifacts/blueprint-after --fixture 5
node scripts/performance/blueprint-open.mjs compare /path/to/before/timings.json /path/to/after/timings.json
```

原蓝图性能测试用 `--fixture` 在临时目录生成固定的兼容样例，也可指定已冻结的旧版项目路径。计时从工具箱「蓝图」菜单项收到点击开始，到首页全部节点可见、项目原文可读后再过两个动画帧。另记录完整图谱和审核数据到达的时间。每组先测新进程首次打开，再关闭插件页并重新打开。`compare` 核对 Git 内容树及首页节点标题相同，输出各项中位数。首次打开和重开的首屏提速均达到 10 倍时比较命令成功。[蓝图性能记录](../../.weave/blueprint/performance.md)
