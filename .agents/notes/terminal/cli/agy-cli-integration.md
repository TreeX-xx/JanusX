---
{
  "schema": "harness-note/2",
  "id": "ddfe6105-0f40-4661-b2ed-abf2d0002dbd",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-11-26",
  "updated": "2026-12-12T05:24:58.734Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/ebf84c0f-b850-49d0-8d20-856779393161",
  "tags": ["antigravity","terminal","conversation","usage"],
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/terminal/agy-conversation.ts",
      "symbol": "AgyConversation",
      "role": "entry"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/runtime-telemetry/agy-usage.ts",
      "symbol": "readAgyUsage",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/sessions/agy-sessions.ts",
      "symbol": "listAgySessions",
      "role": "implementation"
    }
  ],
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/0cb67585-99d2-49a1-975e-e88fe85e7ed6"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/50551227-aa00-4022-8b2e-53e222045bcb"}
  ]
}
---

# Antigravity CLI 接入、运行状态与验收

## Problem

已确认以 xdo 实施普通本地 agy 会话，包括原生终端、对话、运行状态反馈、历史恢复、用量、后台任务及工作台集成。运行状态表和发布场景作为验收依据。SuperAgent 不在本次交付范围。

让 Google Antigravity CLI（`agy`）在 JanusX 中拥有项目终端、结构化对话、会话历史、用量面板和后台执行能力。建议以原生 conversation ID 贯穿产品。交互终端由 PTY 承载，对话面板使用 `agy acp`，一次性后台任务使用 `agy -p` 的事件流，历史与用量读取原生持久记录。现有 CPA 插件的 Antigravity 项是代理账号授权，工作台仍需独立的 CLI 接入。[Google CLI 参考](https://antigravity.google/docs/cli/reference/)。

## Decision

JanusX 通过工作区入口启动本地 Antigravity。原生终端使用 PTY，对话使用常驻 ACP，普通后台任务使用 Headless 事件流。三条路径通过原生 conversation ID 与会话、用量和通知绑定。设置页检测并安装 Google 原生发行版，校验清单与 SHA-512，更新复用已探测程序的 `agy update`。启动 hook 和 Office MCP 配置写入 JanusX 专属附加目录，由当前会话加载。浏览器 MCP、Skills 和 Blueprint 笔记 MCP 复用工作台的显式配置入口。公共引擎的三个声明或运行文件通过现有固定摘要补丁安装，打包前核验归档和安装文件。

| 桌面能力 | 实现与实测边界 |
|---|---|
| 会话和对话 | 新建、流式呈现、原生模型及执行模式、图片附件、工具进度、文件差异、计划、审批和历史分页接入现有面板。用原生摘要库发现会话，用标准 transcript 回放正文，续聊时核验原生会话库身份。自定义导入目录供浏览。JanusX 归档沿用工作台语义。 |
| 控制权和运行反馈 | 空闲时先确认旧执行方退出，再以相同 ID 启动另一视图。生成、审批、取消确认和未结束的后台任务期间保留原执行方。活动、待处理、完成、中断及失败由侧栏和通知共用。原生 Stop 报告后台未空闲时保持运行，等后续 Stop 或摘要库确认。 |
| 待答问题 | 1.5.18 的 ACP 在 `ask_question` 等待回答时先返回 `end_turn`。单题显示原生选项，选中的文本随下一条 ACP prompt 交回同一会话，以工具确认解除等待。真实样本选 B 后，模型收到 `A1: B`。对于两道独立问题，ACP 把同一文本同时写入 A1 和 A2，因此提示切换原生终端填写。TUI 通过匹配该工具的 PreToolUse 和 PostToolUse 反馈待处理与恢复。 |
| 用量、上下文和套餐 | 账本按标准 transcript 的完成模型步骤归集，排除 full/chunks 副本。已核实的 fork 前缀只计在父会话。缺失、冲突或截断的来源标记缺口。ACP 使用会话的 used/size；TUI 按原生窗口比例显示推算值。原生状态行提供套餐、配额桶、重置时间及费用时，显示采样时间、美元单位和估算属性。子代理费用是总额中的一部分。[原生状态行](https://antigravity.google/docs/cli/statusline/) |
| 本次验收 | macOS arm64、官方 CLI 1.5.18、临时 HOME 和本地 Gemini 响应夹具。两轮各 112 token，重扫仍合计 224，分支另产生 3 后合计 227。真实 CLI 验证单题回答、执行模式读回、应用侧重建后的历史回放和原生 hook。Electron 中从工作区新建、发中文消息、查看流式回复、在表单中答题并正常退出。侧栏依次显示运行、待处理及空闲，连续两次通过。审批去重、过期控制权、取消、断线、后台未完成及双向交接顺序以协议夹具覆盖。[CLI 验收](../../../../tests/unit/agy-conversation-cli.test.ts)、[状态验收](../../../../tests/unit/agy-control.test.ts)、[桌面验收](../../../../tests/e2e/desktop-agy-conversation.spec.ts) |

## Alternatives considered

会话恢复可以通过 ACP 或原生磁盘索引实现。当前做法在需要交互时用 ACP，离线发现和详情用只读数据。两个 ACP 客户端都能打开同一 ID，上游没有提供对在途执行和审批的共同所有权，桌面据此采用空闲交接。套餐与费用按状态行原值展示，token 账本使用逐步记录，以免恢复或扫描时重复入账。

## Consequences

首次安装分为查询版本、连接下载服务器、传输、校验、解包和版本检测。清单请求和响应头有单独的时限；收到响应头后，传输不再受 180 秒总时限限制。终端管理页和首次启动时的安装弹窗按下载字节和近期速度展示进度与预计剩余时间，暂停收包时保留进度并显示等待状态。首次启动确认安装后关闭弹窗，同一终端入口显示沙漏，重新进入可继续查看并取消同一下载任务。取消由发起安装的窗口提交，终止下载并清理临时目录。安装后沿用当前检测流程核对版本。

本期能力面向本地桌面。WSL / SSH、移动控制和 SuperAgent 托管不在本次能力矩阵。对话启动收到 ACP `-32000` 后显示登录面板。个人和企业 OAuth 入口取自当前 agy 声明的能力，按用户选择调用 ACP `authenticate`，由 agy 打开浏览器。授权成功后在当前对话创建或恢复会话。用户可取消、重新连接，或切换原生终端完成登录。生产账号的套餐重置、Windows / Linux 实机、打包发布和原生 TUI 的真实审批或多题交接仍待验收。侧聊需要独立只读会话，当前入口保留在已有受支持引擎。

## 初始评估与原生协议实测

2026-11-26 在 macOS arm64 下载官方发行的 1.5.18，校验发行清单的 SHA-512，在临时用户目录、空工作区内运行。推理测试只允许回环网络，由本地模拟 Gemini 服务提供固定回复和用量。以下数字来自真实 CLI 的协议与落盘转换，不能用于估算 Google 账单。没有使用真实账号。[官方安装入口](https://antigravity.google/docs/getting-started?tab=cli)。

| 入口 | 观察结果 |
|---|---|
| ACP 对话 | `initialize` 协商协议版本 1，声明支持图片、嵌入上下文、会话 list/load/resume/close。未登录的 list/new 返回 -32000。使用隔离的本地模型测试环境后，实际完成 new/prompt，收到命令目录、回复文本、`usage_update` 和本轮结束原因。模型、执行模式和配置选项随 session 返回。 |
| 会话互通 | Headless 首轮创建 ID，再用 `--conversation <id>` 发送第二轮，ID 相同。用 ACP 列出由 Headless 创建的会话，返回工作目录、标题和更新时间。对已有测试 ID，load 回放消息，resume 返回同一 ID 且本次未回放消息。 |
| 控制权 | 两个并存的 ACP 进程均成功 load 同一 ID。原生 TUI 在 PTY 中显示了首次启动界面，测试止于原生条款与数据选择页。尚未取得原生 TUI 与 ACP 在运行中同一轮交接输入、取消和审批的证据。 |
| 本地存储 | 隔离目录的 `~/.gemini/antigravity-cli/conversation_summaries.db` 含标题、预览、工作区 URI、更新时间、父 ID 和步骤数。实际样本的 `brain/<id>/.system_generated/logs/transcript.jsonl` 有带时间的用户与模型步骤，另有 full 和 chunks 副本。还有 `conversations/<id>.db`。盘上结构属于该版本的实现细节。 |

## 会话管理与对话界面

**发现与恢复。** 在会话页接入活动会话和外部历史，支持按工作区或 worktree 浏览、详情分页、原生续聊、跨引擎交接以及 JanusX 归档。建议在线用 ACP list 获取索引、load 回放，离线用只读摘要库发现会话，再读正文。SQLite 的 step count 包含系统与工具步骤；轮数应从用户输入及回合边界计算。样本用户文本带有额外运行时元数据，读取器应提取用户实际输入。展示副本与活动原生存储分别标识，只有目标运行环境能识别的 ID 才提供原生恢复。日志路径从实际配置、元数据或本地证据解析，避免把 IDE 与 CLI 目录混用。[ACP 会话语义](https://antigravity.google/docs/ide/extensions/acp)、[原生续聊](https://antigravity.google/docs/cli/commands/resume/)。

**会话归属。** 以运行目标、原生存储命名空间和 conversation ID 关联 JanusX 会话。terminal ID 和 workspace ID 负责当前展示。恢复接回已有记录，fork 建立新记录并保留可验证的父子关系。对同目录多窗口、原生 `/new`、`/fork`、`/resume` 及工作区迁移，先确认原生 ID 再更新 UI。应用归档沿用现有语义，保留原始记录。若要同步原生改名、归档、删除，另验管理接口及权限。1.5.18 自带的 conversations 指南描述了语言服务的管理方法，其连接信息提供给 agent 运行的命令；ACP 握手没有声明这些管理动作。[原生操作说明](https://antigravity.google/docs/cli/conversations/)。

**交互面板。** 在主进程实现 ACP 客户端和 agy 对话控制器，将文本、工具进度、文件 diff、审批选项、模型与推理强度投影到现有对话面板。绑定会话、turn 和请求 ID，处理取消、迟到消息与应用重启。握手已声明图片输入；文件引用、图片、计划、提问、编辑重发和侧聊分别验证。侧聊需要独立分支和只读权限，避免将侧聊输入写入主会话。原生命令目录动态加载，设置修改以原生读回值为准。[Google 编辑器接入指南](https://antigravity.google/docs/ide/extensions/acp)。

**终端／对话切换。** 保留一个可提交输入的控制方。用同一 ID 恢复两个客户端只能证明能打开历史。优先验证是否能订阅现有执行、观察原生工具请求并完成一次答复。如果运行中切换缺少上游接口，候选方案是保持原执行方到本轮结束，空闲时交接并重新加载；这种方案只达到空闲切换。任一方案均需验证切换后的历史一致、迟到审批失效以及关闭时终止所属进程。[JanusX 双视图设计](../../workbench/conversation/terminal-dialog-dual-mode.md)。

## 运行状态反馈

用户在其他标签工作或收起侧栏时，仍应能看出哪个 agy 会话在运行、哪个需要本人处理。复用侧栏终端的六种内部状态和工作区汇总。对话页展示具体步骤、请求和本轮结果；按现有通知偏好点击提醒可返回对应终端。终端是否可用、本轮结果、仍在运行的后台任务分别记录。[终端状态契约](../../../../src/shared/ipc/terminal.ts)、[侧栏显示规则](../terminal-status-display.md)。

| 场景 | 用户看到的反馈 | 判定依据 |
|---|---|---|
| 启动、登录与目录信任 | 启动页显示当前步骤；出现需要本人操作的原生页面时，引导进入该终端。尚未开始推理时不启动回合计时。 | 进程启动、ACP 握手和认证结果、TUI 的 initializing/authenticating；区分正在认证与已确认需要用户输入。 |
| 正在生成或调用工具 | 侧栏 `running`，对话中展示耗时，以及原生已报告的生成、工具名或文件操作。多次模型调用延续同一轮。 | 活动 ACP prompt 和实时消息／工具事件；TUI 的 working/tool_use 或已绑定的执行开始事件。长工具静默期间保持运行。历史回放只填历史。 |
| 等待批准或回答 | 侧栏两者都显示「待处理」；详情分别显示审批选项或待答问题。请求归原生 TUI 时直接定位该终端。批准后返回当前轮次，拒绝后以原生后续结果更新。 | ACP 权限请求，或 TUI 的 `tool_confirmation_pending`；等待回答须有未解决的问题或明确的人机交互证据。`pending_input_count` 是已排队消息数，单独出现不能触发待处理。 |
| 正常结束、主动取消、后台继续 | 前台可继续输入时恢复空闲，本轮保留完成或已中断。前台回复已结束但仍有后台任务时，保留后台活动提示；收到后台结束证据后清除。 | ACP 的 prompt 终态、Headless 的 result 或 TUI Stop 的 `terminationReason` 与 `fullyIdle`。Stop 报 `fullyIdle:false` 时不能提示「全部完成」；等待取消确认期间显示正在停止。 |
| 本轮失败、连接中断或进程退出 | 会话仍可重试时显示「受限」及原因；连接丢失时显示失联并重查；确认 PTY 异常退出时显示「异常」。用户主动关闭按现有关闭流程处理。 | 终态、连接与进程退出各自有独立证据。Headless 工具被拒可伴随退出码 0，应保留具体工具结果；连接断开或信号静默均不足以宣告成功。 |

实现上由主进程按当前执行方归并事件，沿用 `agent-hook-lifecycle`、`agent-hook-coordinator` 与 `terminal:status` 的语义，对话快照和侧栏消费同一结果。优先使用原生会话、请求与执行标识；缺少原生回合 ID 时，以本地关联的活动轮次绑定。切视图、重连或收到重复 Stop 时，旧请求不能解除新的待审批，同轮结果及同一待处理请求各提醒一次。确认状态时优先处理进程退出和回合终态，未解决的请求优先于一般运行事件。状态行由 agy 在状态变化时调用，安装会话级采集器需兼容用户已配命令；信号不可用时显示状态来源受限并保留原生终端入口。状态判定独立于 token 账本。[主进程状态入口](../../../../src/main/ipc/terminal-handlers.ts)、[Google 状态行](https://antigravity.google/docs/cli/statusline/)、[Google Stop 事件](https://antigravity.google/docs/hooks)、[ACP 交互](https://antigravity.google/docs/ide/extensions/acp)。

首轮调查覆盖 ACP 握手、流式回复和正常结束。上表描述状态契约，本地桌面与协议夹具的验收结果见 Decision。真实 TUI 的审批、静默后台收尾和系统通知点击定位仍待真机验收。

## 用量统计、上下文与配额

本地模拟服务每次返回 100 个输入 token（含 40 个缓存命中）、5 个回答 token 和 7 个推理 token。下表是同一测试条件下各入口在一轮完成后的实际值。

| 原生来源 | 新输入 | 缓存读 | 输出 | 其中推理 | 来源报告合计 |
|---|---:|---:|---:|---:|---:|
| Headless `result.usage` | 60 | 40 | 12 | 7 | 72 |
| ACP `session/prompt` 结果 | 60 | 40 | 12 | 7 | 112 |
| 标准 transcript 的已完成模型步骤 | 60 | 40 | 12 | 样本无独立字段 | 样本无独立字段 |

按 JanusX 现有互斥分类，该轮账本记 **112**。推理已包含在输出。Headless 用同一 ID 再跑一轮，结果汇总变成输入 120、缓存读 80、输出 24、推理 14、合计 144；标准 transcript 含两个各自独立的完成步骤。两轮在 JanusX 合计应为 **224**。需要进一步验证其他模型、工具重试及压缩产生的计数语义。[JanusX 账本不变量](../../../../src/main/runtime-telemetry/usage-ledger.ts)、[Google Headless 字段](https://antigravity.google/docs/cli/headless/)。

- **历史账本和图表。** 给现有 corpus scanner 增加 agy 读取器，选定一份标准 transcript 按稳定步骤身份和原生时间入账。按模型与日期查询，同工作区多终端归属到对应 ID。支持应用关闭期间的历史导入、自定义历史位置、重复扫描、半行、轮转和路径冲突。full、chunks、ACP 与 Headless 汇总仅用于互证。分支继承、子代理和重复步骤必须验证去重边界。缺失日期、模型或字段应按来源标记覆盖范围。BYOM 的 Headless 样本记录原生内部模型标识，可读名称需有额外的同会话证据。[统计与 Hook 解耦约定](../usage/usage-telemetry-hook-decoupling.md)。
- **当前上下文。** ACP 实测发出 `used/size`，测试会话从 0 更新到 112，窗口是 1,048,576。官方 TUI 状态行也有当前窗口、模型和配额。现有全局统计与终端上下文以原生会话存储为数值来源；先核对落盘的当前上下文与压缩边界。ACP 的会话内显示可以直接校验原生读数；若要为终端新增实时来源，需要明确其适用范围并验证已有自定义状态行能保留。历史累计输入无法还原当前上下文。[Google 状态行字段](https://antigravity.google/docs/cli/statusline/)。
- **账号配额和费用。** 配额以原生 bucket、剩余量和重置时间展示。可从单独的 `agy -p /usage` 或原生状态取得，记录账号与观察时间。官方状态行的费用带估算属性，总额可包含子代理；订阅余量、估算金额、已消费 token 采用各自的展示单位。无原生数据时标未知。真实账号配额、刷新和不同订阅方案尚待验证。[模型配额](https://antigravity.google/docs/cli/commands/usage)、[状态行费用](https://antigravity.google/docs/cli/statusline/)。

## 初始改动评估

| 交付面 | 主要改动位置与职责 |
|---|---|
| 工具发现、安装与启动 | `shared/terminalLaunch`、`shared/ipc/external-cli`、`main/external-cli`、`main/ipc/terminal-handlers`，以及终端选择、设置、图标和翻译。支持原生二进制、官方安装/更新策略、安装后重探和启动同一路径。Windows 补官方用户目录；支持首次登录、目录信任、离线、升级失败和版本能力探测。[安装说明](https://antigravity.google/docs/getting-started?tab=cli) |
| 账号、模型与权限 | `shared/native-login`、`main/llm/native-login`、对话模型菜单和 `main/external-cli/terminal-projectors`。沿用原生登录；区分个人、企业、Gemini Key 和 ADC。会话模型与 effort 使用 ACP 动态目录。设置页若提供模型渠道投影，仅写 agy 支持的认证与配置格式，沿用原子备份、回读和回滚。[原生设置](https://antigravity.google/docs/settings?tab=cli) |
| 公共契约与界面 | 固定依赖中的 `@janus-agent/agent-core` 拥有 CheckpointEngine，`@janus-agent/janus-agent` 拥有 ConversationEngine 和能力契约。更新上游源码及仓库固定包。桌面接入 `shared/runtime/capabilities`、`main/terminal/conversations`、`AgentSessionPane`、`ConversationHistoryBrowser` 和适配器注册。复用已有消息、审批、diff 与历史组件。[依赖入口](../../../../package.json) |
| 会话历史与检查点 | `main/sessions/{session-registry,external-session-scanner,transcript-kernel,session-recovery}`、`shared/ipc/session`、`shared/history-sources`、`SessionPanel`。补 agy 读取器、按 ID 恢复和交接；运行中按真实 turn 开关 JanusX 检查点。会话恢复、原生 rewind 与 Git 工作树回滚保留各自操作语义。 |
| 遥测与统计 | `shared/usage`、`main/runtime-telemetry/{corpus-scan,history-usage,coordinator,usage-ledger}`、`UsageStatsPanel` 和用量热图。新增原生步骤映射、来源标识、引擎筛选和缺失状态；保留现有 SQLite 账本。 |
| 后台执行与通知 | `main/janus-runner/{stream-manager,parsers}`、`main/ipc/janus-runner-handlers`、`main/notifications/agent-hook-*`。识别 init、步骤、最终结果与 stderr，处理取消和超时。工具审批在 headless 可能被拒绝但进程仍退出 0。原生 hooks 用于回合、通知及知识记录；模型调用可以一轮多次。预热、安装和清理显式选择 agy，避免进入现有 OpenCode 分支。[Headless 权限](https://antigravity.google/docs/cli/headless/)、[生命周期事件](https://antigravity.google/docs/hooks) |
| MCP、Skills 与工作台工具 | `main/local-integrations`、`main/browser/terminal-clients`、`main/office` 和知识工具适配。验证工作区与用户作用域、已有同名条目、启停与卸载归属。优先对受管会话注入获准工具；ACP 客户端配置的 HTTP MCP 在该 CLI 需要 process-per-session。[MCP 配置](https://antigravity.google/docs/cli/mcp/)、[ACP 参数](https://antigravity.google/docs/ide/extensions/acp) |
| WSL 与 SSH | `main/workspace/{remote-cli,backend-entry,remote-sessions}` 需在目标端检测原生程序、读取历史并传回事件。当前远端 CLI 探测要求 npm 包，远端对话另需实现 ACP 传输。[能力矩阵](../../../../src/shared/runtime/capabilities.ts) |

## 发布验收场景

| 发布前应复现的场景 | 合格表现 |
|---|---|
| 两个终端同时打开同一 worktree，其中一个 fork，重启 JanusX | 旧会话可查、新分支有独立身份，两边历史、输入和用量各自归属；外部 Shell 创建的会话也能导入。 |
| 终端发起工具调用，在待审批时切到对话，批准或拒绝，再切回 | 两边看到同一轮结果。仅消费一次审批；取消、切换及迟到事件不会重放写入。若原生协议只支持空闲交接，应据实标示产品能力。 |
| 同一 worktree 中 A 运行静默工具，B 等审批或回答；收起侧栏，点击 B 的通知，回答后重连 | 工作区能提示待处理，通知准确打开 B。A 持续运行，B 只提醒一次并回到正确轮次。回放及迟到事件不会重新点亮旧状态。 |
| 分别制造后台任务未结束、用户取消、可重试错误和 PTY 崩溃 | 前台结束时保留后台运行提示，后台结束后清除。取消有中断记录，可重试时终端可用，崩溃显示异常；均不会误发成功通知。 |
| 重扫两轮缓存测试，重新打开会话，再模拟截断、压缩、分支和子代理 | 两轮为 224。重复扫描不增加消耗；继承或来源不明的数字标出缺口。重启、跨日及不同模型仍保留原归属。 |
| 模型切换、附件、文件编辑、拒绝工具、进程崩溃和重新登录 | 控件随真实能力启用，拒绝或失败可见；原生配置和用户已有集成可恢复，断开前未确认的请求不被自动重发。 |
| 真机平台、账号及打包 | Windows 和 macOS 发布包验证发现、启动、中文路径、登录、退出；远端案例另测 Linux/WSL/SSH。官方账号补一次有缓存、有工具、有额度重置时间的样本，核对真实套餐显示。 |

本期聚焦普通 agy 会话，SuperAgent 托管 Worker 已移出范围。单人桌面完整交付粗估 **25–43 人日**，含协议与真机样本补验 2–3、安装与账号模型 3–5、对话及双视图 6–10、会话管理 4–7、统计 4–7、后台与工具集成 3–6、Windows/macOS 发布回归 3–5。运行状态的适配、通知与验收包含在对话、后台和回归三项内。估算假设能够建立上游支持的单一控制路径。若该假设失败，任意时刻切换的工期需要重新评定。若追加 WSL/SSH 终端与历史，另估 4–8 人日，合计 **29–51 人日**。远端双视图与移动控制需要独立评估。此工期为实施前估算。Decision 记录已交付的本地能力和实际验收范围。
