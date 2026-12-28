---
id: agent-superagent-engines
role: requirement
state: confirmed
progress:
  stage: done
  summary: "SuperAgent 设置页集中管理主引擎与 Worker，主智能体和当前会话可按 Codex 型号选择推理强度，输入框对齐渠道、型号和强度，保留会话覆盖、订阅用量、隔离连接与流式工具。"
inputs:
  - src/shared/superagent-engine.ts
  - src/shared/conversation-topics.ts
  - src/renderer/src/design/resolve-preview.ts
  - src/main/janus/superagent/codex-engine.ts
  - src/main/llm/chat-orchestrator.ts
  - src/main/ipc/janus-chat-handlers.ts
  - src/main/janus/superagent/workspace-directory.ts
  - src/renderer/src/components/janus/useJanusChat.ts
  - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
  - src/main/ipc/superagent-handlers.ts
  - src/main/ipc/llm-handlers.ts
  - src/shared/ipc/superagent.ts
  - src/preload/index.ts
  - tests/unit/superagent-codex-engine.test.ts
  - tests/unit/conversation-topic-routing.test.ts
  - tests/unit/superagent-workspace-directory.test.ts
  - tests/unit/conversation-topics-ui.test.ts
  - tests/unit/llm/chat-turn-guard.test.ts
  - tests/unit/superagent-ipc.test.ts
  - src/main/llm/ConfigStore.ts
  - src/main/llm/config-document.ts
  - src/shared/llm-configuration.ts
  - src/shared/ipc/llm.ts
  - src/renderer/src/components/CliSyncSection.tsx
  - src/renderer/src/components/SuperAgentEngineSettings.tsx
  - src/renderer/src/components/AppSettingsModal.tsx
  - src/renderer/src/components/AppSettingsModal.module.css
  - src/renderer/src/components/Titlebar.tsx
  - src/renderer/src/stores/workbench-navigation.ts
  - src/renderer/src/components/LlmConfigModal.tsx
  - tests/unit/llm/terminal-providers.test.ts
  - tests/e2e/llm-configuration.spec.ts
  - src/main/janus/superagent/codex-connection.ts
  - src/main/janus/superagent/routing-prompt.ts
  - src/main/llm/chat-event-batch.ts
  - src/renderer/src/services/llm.ts
  - src/renderer/src/lib/electron-api-fallback.ts
  - src/renderer/src/components/janus/JanusChat.tsx
  - src/renderer/src/components/LlmConfiguration.module.css
  - src/renderer/src/i18n/locales/en/llm.json
  - src/renderer/src/i18n/locales/zh-CN/llm.json
  - src/shared/chat-context.ts
  - src/shared/ipc/janus-chat.ts
  - tests/unit/superagent-codex-connection.test.ts
  - tests/unit/superagent-codex-compaction.test.ts
  - tests/unit/llm/janus-agent-ports.test.ts
  - tests/unit/llm/superagent-settings-ipc.test.ts
  - tests/e2e/desktop-superagent-live.spec.ts
  - tests/e2e/island-harness/settings.tsx
  - tests/e2e/island-harness/plugin-settings-fixture.ts
checks:
  settings:
    proof:
      basis: 8cc6a8724e94ef04905a4e1bb02d199d3345437e243e3786f81424cd77688ebb
      method: "Playwright llm-configuration 全部 24 项通过，覆盖主智能体与 Worker 切换、渠道占用、配置读取重试、登录失败、订阅用量和推理强度。terminal-providers、superagent-settings-ipc 通过绑定重载和保存前复核。conversation-topics-ui 选跑验证会话单独指定模型、强度和恢复跟随。模拟登录，未重跑真实订阅。"
      result: pass
    expect: "在 SuperAgent 设置内直接配置主引擎并切换到 Worker 管理。LLM 引擎的 Agent 列表移除 SuperAgent，渠道管理保留占用提示和删除保护。跟随 Janus、独立 API 和 Codex 均可保存并在重启后保留。会话可覆盖和恢复跟随；登录异常不改写现有选择。"
  latency:
    proof:
      basis: bd2539a4724a0d2e23e5c4f6488d0130e6505491242b00b98be6b612a9c1077e
      method: "真实 Electron 临时档案追问收到首个事件约 196 毫秒、首段文本约 6.55 秒。本地 CLI 模拟模型 12 次独立请求仅用 2 个进程。验证取消、目录缓存、12000 条消息复查和连续 1000 个增量顺序。"
      result: pass
    expect: "用可重复的合成输入测量目录探测、首次流式输出和工具往返，验证取消清理、隔离和跨多次检索的响应。记录实测范围及未覆盖项。"
  reasoning-effort:
    proof:
      basis: 153695fbc4cb9416037ad84462eea03f95e1c04163ea437d8e84b20f7864e557
      method: "Playwright 设置页验证按型号过滤、保存和恢复跟随 CLI。会话与 Worker 界面选跑 8 项通过，覆盖持久档、窄屏、键盘、换型、草稿与话题上下文。Codex CLI 0.180.0 连接本机模拟服务，5 项通过。线程确认 high、max、ultra、persistent，后两种模式的底层请求分别为 xhigh 和 disabled。未调用真实订阅。"
      result: pass
    expect: "主智能体设置和对话输入框按 Codex 型号显示可用强度，支持跟随 CLI、保存和会话覆盖。换型号不沿用不兼容的档位。仅显式强度随请求发送，单改强度不重置上下文。输入框的渠道、型号和强度对齐，窄屏保持可操作。"
  model-display:
    proof:
      basis: 68f227366357d33ab0269bce6de0ca71241feb5ab88738529d1c83f2da1887ae
      method: "conversation-topics-ui 选跑 5 项通过，覆盖 CLI 默认、固定同名型号、登录失败和延迟回包、会话覆盖及恢复。检查 920 和 390 像素截图，浅色输入框背景为 #f3f4f6，控件中心线误差不超过 1 像素。使用模拟目录。本轮未重打安装包。此前从 0.9.14 本地覆盖安装包提取应用，用上次构建创建独立测试档案，保留原签名的 SuperAgent 0.1.5 和 Design 0.1.1。新应用加载两插件和会话后，输入框的 CLI 默认型号与强度同 Codex 目录一致。重复两次，未发送模型消息或改动实际安装。"
      result: pass
    expect: "SuperAgent 对话中，CLI 默认选项和当前选择显示可解析的模型名称及默认标记，推理强度可见。区别于固定同名型号。切换或查询失败时不显示过时的默认值，显示不改变发送选择。"
    inputs:
      - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
      - src/renderer/src/components/janus/SuperAgentWorkspace.module.css
      - src/renderer/src/components/janus/JanusChat.tsx
      - src/renderer/src/components/janus/useJanusChat.ts
      - src/shared/superagent-engine.ts
      - src/main/janus/superagent/codex-connection.ts
      - tests/unit/conversation-topics-ui.test.ts
  selection:
    proof:
      basis: 65418273718e5fffb00549634db86594148524b97060665d58ab343ecb6fd809
      method: "conversation-topics-ui 全部 100 项通过，覆盖无默认 API、主引擎和会话覆盖、切回跟随、保留话题。项目与话题路由、IPC 和主循环覆盖额度错误不回退、独立 Worker 设置。"
      result: pass
    expect: "主协调引擎按会话选择并可切回 API，Worker 设置独立，路由和辅助模型调用沿用选择，不回退到其他付费通道。"
  native:
    proof:
      basis: db58dd065dc503b8f9f8797ae31be52dfeca8230ff8b9873db25ae843c54987e
      method: "Codex CLI 0.180.0 签入测试含明确和自然追问。真实 Electron 无 API 重启后读回更正，另测认证、路由、线程隔离、工具权限和参数、事件归属错误。三个 Codex 测试文件共 19 项通过。"
      result: pass
    expect: "Codex 经独立受管进程运行。验证登录、路由和工具隔离，流式接入历史、工具请求和回执；不兼容时明确失败。"
  recovery:
    proof:
      basis: 39c6de0d23b915bc746375960bbd8d799c3a1c9d1da1d36eaf1942ea7a48b9dc
      method: "JANUS_CODEX_LOCAL_SMOKE 运行 superagent-codex-compaction。真实 CLI 配本地模拟响应，工具后原生压缩成功与故意失败各一次，均只执行工具一次。另测中止、未完成压缩、重复调用号与工具变化。"
      result: pass
    expect: "处理中止、原生压缩和工具执行后失败；不得因失败重放已执行工具。"
---
# Janus 与 Codex 两种主引擎的接入方案

用户确认在[长会话回忆](long-context.md)验证后实施双引擎。本文保留原始调研、接入范围和验收条件。目标是使用本人 ChatGPT 订阅提供的 Codex 模型能力，同时保留 Janus 的协调、知识、审批和任务恢复。

## 调研时的现状与选择

- 普通 Janus 与 SuperAgent 主协调者通过 `ports.model.resolve`、`runChatTurn`、`runJanusAgentLoop`、`streamTextFn` 使用已配置通道。配置服务要求 Janus 绑定 API 通道。Codex Worker 已有原生登录和独立受管进程，选择它不会改变协调者模型。
- 本次检查时本机 CLI 的 `account/read` 报告 ChatGPT Pro，Janus 绑定 Vertex AI，Codex 使用原生配置。模型基址还经过 Magpie 本地网关。原生登录与实际流量归属须分别验证。桌面终端与对话间的本地 WebSocket 转发、Magpie 的模型请求转发是两层不同的通信。不要记录令牌、账号标识或把订阅凭据当作通用 API Key。
- 规划保留 Janus 引擎的完整自有循环，另设 Codex 主引擎。显式选择后显示登录类型、模型、推理强度与路由。官方直连不需要模型反代。检测到网关时标明归属未知，不承诺扣减哪一份额度。不改用户全局配置，额度用尽或不兼容时暂停并给出选择，不自动切换到付费 API。

## 共用职责与调用点

Janus 保存逻辑会话、工作区和话题、原始输入、版本、任务卡、工作组、需求变更、审批、回执与上下文检查点。Worker 调度、去重、并发、工作树、验收条件、恢复与界面事件始终由宿主维护。主引擎和 Worker 后端独立选择。

- 在一轮执行的边界选择引擎。Codex App Server 自带推理和工具循环，直接把一整轮套进逐次模型调用会重复管理工具、重试和压缩。订阅也不等同于通用推理 API。
- 共用授权、记忆召回、项目指令、工具筛选、只读限制、消息记录及事件映射。协调者只获得已准入的读取与编排工具。工作卡、Weave、蓝图、浏览器与电脑控制、自动化、备忘录按现有角色与授权提供，不能由引擎自行扩大能力。工具按需加载变化时重新核对清单和预算。
- 逐项处理主对话、任务规划与路由、工作区和话题分类、Worker 求助、轻量交付验收与独立复核、摘要、侧问。当前部分调用直接使用 `generateText` 或 `streamTextFn`，需单独接入、隔离证据和资源预算。对后台运行另核实认证、权限与费用。普通 Janus 后续可复用。
- 复用受管 `CodexManagedTransport` 通过标准输入输出通信。启动后验证能力，读取账号类型和可用模型。使用 `thread/start`、`turn/start`、`turn/steer`、`turn/interrupt`，把增量文本、工具、审批和完成事件映射回 Janus。执行任何写操作时核对当前输入及审批，不能从历史推导授权。

## 长会话与两层压缩

一个 Janus 逻辑会话可对应多个 Codex 线程。重建时从同作用域有效检查点取约束、未完成任务、最近原文与少量可检索索引，按需 `thread/inject_items`。历史是证据。不能恢复已撤销的权限和过时指令。分支合并、模型更换、项目切换、原文改写后重新验证作用域和版本。

1. 隔离线程试验使用 `experimentalApi`、`ephemeral`、`isolatedDynamicTools`、空 environments、显式 base/developer instructions 与独立动态函数。必须验证响应确认隔离再注入证据。本地 AGENTS、默认 MCP 和工具不会自动带入，需按授权显式提供。隔离线程不能依赖 resume。接口为实验性，旧版本可能忽略参数，不满足隔离条件时拒绝启动。动态调用 `item/tool/call` 经宿主校验参数、审批、执行、分页、记录，再返回结果。
2. Codex 管理活动推理窗口，可能在工具之间或答复之后压缩。关注 `thread/tokenUsage/updated` 和 `contextCompaction` 的 started/completed，按线程、回合和事件 ID 关联。手动 `thread/compact/start` 的返回只说明已受理。阈值看模型、`model_auto_compact_token_limit`、计数范围及回合后阈值，不能套用统一百分比。缺失用量视为未知。
3. Janus 管理持久历史和检查点。模型可请求整理，宿主合并同一轮请求，原生已压缩时跳过重复窗口压缩，仍保存任务状态。压缩后重新计算余量，核对当前要求、工具回执和原文是否仍可见。未看到关键证据必须重新取回。不能将引擎摘要本身视作已读证明。
4. 工具可能先成功，随后压缩失败。先核对持久回执、任务 ID、输入归属和实际执行状态。不可重放派工、写入、提交或审批。结果未知时提示确认。重连用最后有效检查点和原始材料，不覆盖完整历史。

## 接入前的试验与上线条件

2026-12-27 使用本机 Codex CLI 0.180.0、真实受管通道和本地模拟模型。验证了独立工具、历史注入、允许和拒绝回调、工具结果驱动后续推理、两个临时线程接续。模拟工具调用后累计用量越过阈值，观察到原生压缩开始与完成，随后请求中有摘要但无原始工具输出。独立试验还观察到回答后压缩。故意让压缩请求失败，已执行工具仍然成功而回合失败。另一次宿主模拟合并窗口请求并保留检查点。没有验证真实 Pro 扣费、长程语义质量或全部桌面功能。

上线前须覆盖真实模型可用性与费用提示、能力协商失败、原生压缩竞态、工具超时和幂等、上下文注入与重新召回、篡改或跨项目引用、切换和重启、权限撤销、辅助调用和插件兼容。核对 [App Server](https://learn.chatgpt.com/docs/app-server)、[官方配置](https://learn.chatgpt.com/docs/config-file/config-reference)、[认证](https://learn.chatgpt.com/docs/auth) 和 [隔离工具](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md#isolated-dynamic-tools-experimental)。

## 2026-12-27 实施结果

用户确认在上下文修复验证后实施引擎。桌面 SuperAgent 底部模型选择器增加 Codex · ChatGPT。第一次选中即使用 CLI 默认模型，后台加载官方模型目录，再次打开可指定模型。按根会话保存 superAgentModel，使用保留标识 janusx:codex-chatgpt。切回原有 API 模型同样从下轮生效。旧话题首次按新选择发送时递增上下文版本。经大小、原作用域和前缀原文校验后可复用 Janus 的文本检查点，不合格时由原消息重建。普通 Janus、灵动岛、独立 Worker 设置和后台自动任务不批量迁移。

### 认证、数据与费用

- 由本机已登录的 Codex CLI 运行 app-server。只对受管子进程选择 openai 和 chatgpt 登录方式，指定官方模型地址，移除继承的 API Key 和模型基址环境变量。检查 config/read、account/read、线程的供应方、隔离能力及显式指定的模型。目录、登录、配额或初始化失败均不自动回退到其他供应方。应用没有转发服务器，不持有订阅令牌。这条路线不会改写全局配置或其他终端的 Magpie 路由。未对操作系统网络代理作独立审计。
- 选中后，当前授权消息、项目上下文及所需工具结果会送交 Codex。话题与项目分类、摘要、求助和验收都可能额外消耗 Codex 用量。Worker 自身仍按其独立后端运行。无 API 默认配置也可以显式选择。模型目录在选择后才加载。默认沿用 Codex CLI 的推理强度，设置页可主动查阅官方用量窗口，不能据此推断每次费用。

### 主循环与上下文

- 每次用户交互使用隔离的临时线程。Janus 负责持久会话、检查点、可见工具、审批、参数、工作回执与事件。通过 thread/inject_items 注入受控历史，turn/start 启动当前输入。Codex 发出 item/tool/call 后等待，Janus 原有循环结束这一模型步骤，执行或拒绝工具，下步把配对结果送回同一原生请求。不会同时运行两套工具执行器。无宿主授权的请求、错误归属或重复调用号直接拒绝。工具变动、摘要变化或插入新输入时重建线程并带入现有证据。使用宿主插话和取消机制，取消时回收受管进程，不依赖恢复临时线程。
- 项目范围与话题分类、非流式预览选择、求助、摘要和交付验收使用所选引擎。独立评审的多步工具调用共享该评审自己的线程。无工具调用剔除标记为 commentary 的进度文本，避免污染 JSON。宿主按已知模型预算工作，未匹配时用估算 32768 窗口及 4096 输出。原生模型的输出长度按指令提示，宿主继续校验摘要、分类和验收结果。无原生硬输出参数保证。
- 在同一线程按回合和事件标识监听 contextCompaction。完成后抑制重复的主动整理请求，失败时停止并提醒核对回执。Janus 在模型边界仍检查自身输入容量，必要时更新独立检查点。界面显示宿主预算，不能推导原生窗口或订阅额度。两种摘要都可能遗漏内容，依靠[原文检索](long-context.md)补证。

### 实测和剩余边界

- 本机 Pro 登录，CLI 0.180.0。只提交合成问题，旧编号 A331 和更正后的 Q749 只在宿主工具里可见。真实模型经 runChatTurn 主动执行 context_search 和 context_read，返回 Q749。运行 JANUS_CODEX_SMOKE=1 node_modules/.bin/vitest run tests/unit/superagent-codex-engine.test.ts -t signed-in 可复测，会请求真实模型。常规回归默认不消耗订阅。
- 另用真实 CLI 与本地模拟模型，注入历史和隔离工具，第一次模型响应报告 13000 输入 token，配置压缩阈值 10000。工具成功后压缩一次，下一步含摘要且无原工具结果，最终正常回答。令压缩请求失败，回合报错且工作工具只执行一次。重复调用号会被拦截，换号的同义操作仍须依靠 Janus 的业务去重和审批。
- 桌面编排测试使用替身模型，130 轮历史中主动找回了摘要遗漏的早期代号。浏览器组件测试在没有默认 API 的情况下从菜单选择 Codex、加载指定模型、切回 API 并继续原话题。另测登录不符、隔离不支持、拒绝工具、无效参数、错误作用域、取消、超额与分类失败。真实订阅试验另有下文的桌面插件验证，不包含真实 Worker 写入、持久任务后台续跑或数百轮线上压测。实验性协议及官方路由随 CLI 版本变化需再验。

### 设置和响应体验的原始问题

用户要求适配设置界面，同时继续优化主智能体及引擎响应。现有设置只有 Janus 与外部 CLI 的通道选择，插件内是 Worker 管理，主协调者的选择只保存在当前会话。最初从插件设置跳转到「LLM 引擎」，后续按用户要求将表单移入 SuperAgent 设置。未指定时保留原先跟随 Janus 的行为。显式选择按会话覆盖、主引擎默认值、Janus 的顺序解析，切换只影响后续请求，失效的显式绑定必须可见且可修复。

目录探测不得发送聊天数据或显示账户标识。要区分 CLI 安装、ChatGPT 登录和路由校验，保存前重新确认。检查频繁的探测、进程启动、长历史处理及工具事件对响应的影响。性能以本机可重现实验记录，订阅端网络延迟单列，保持话题边界、审批和取消语义。


### 设置、恢复与用量

- 启用官方插件后，打开「设置 → SuperAgent → 主智能体 → 主引擎」。同页可切到「Worker 管理」，原有 Worker 快捷入口直接打开该分区。主引擎表单仍由宿主渲染，Worker 设置沿用隔离视图。「LLM 引擎」的 Agent 列表不再列出 SuperAgent，渠道管理继续展示占用并保护已绑定渠道。可跟随 Janus、选择启用的独立 API 渠道和模型，或选 Codex · ChatGPT 并使用 CLI 默认模型或目录中的指定型号。在设置页明确应用后写入配置的 bindings.superagent。跟随 Janus 时删除此字段。主引擎与终端、Worker、普通 Janus 独立。
- 选择「CLI 默认」后，输入框和模型菜单显示 Codex 目录解析出的型号及「CLI 默认」标记。推理强度有独立控件时显示在旁边，否则随当前型号显示已知强度。显示名称不参与存储、收藏或请求，固定同名型号和跟随 CLI 仍是两个选项。窗口重新获得焦点和应用设置时重新读取目录，沿用主进程缓存。未解析出默认型号时只显示「CLI 默认」，查询失败时清除旧的解析结果并提示原因。
- 主智能体设置和输入框都按 `model/list` 返回的档位选择推理强度。设置保存前复核当前目录。输入框用方向键和回车选择，Esc 返回。修改会话强度同时固定当前模型选择，点「跟随 SuperAgent 设置」一起恢复。换型号时保留兼容的强度，否则恢复「跟随 CLI」。缺少档位信息时不推测支持的选项。窄屏隐藏渠道名，优先保留型号与强度。
- `bindings.superagent` 和根会话的 `superAgentModel` 允许携带可选的 `reasoningEffort`。旧配置或「跟随 CLI」省略该字段。显式档位随主对话、项目与话题路由、摘要、建议、预览选择和验收的 `turn/start` 传递，不写 CLI 全局设置。单改强度不重置话题上下文，也不改变 Worker 或 API 渠道。
- 发送时按会话固定值、主引擎默认值、Janus 默认的顺序读取。设置改变不打断已开始的请求。在对话模型菜单点「跟随 SuperAgent 设置」撤销会话覆盖。损坏的默认值和停用的显式渠道会报错。被默认绑定的渠道需先解除再删除。切换时保留可见历史。模型菜单显示最近一次对应话题的宿主输入估算、压缩和原文状态，另标记本轮是否收到原生压缩完成通知。并行时没有唯一目标就不合并展示。
- 登录按钮仅在用户发起后调用 CLI。等待登录期间及重新应用设置时主动核验。模型目录只返回状态、可用型号、默认型号、套餐类别、各型号支持的推理强度与默认档位、CLI 当前强度。用量按钮单独请求 account/rateLimits/read，只展示 Codex 窗口时长、百分比和本地重置时间。用量读取失败不影响聊天。通道仅允许本应用窗口的主框架。模型调用另校验插件可用性和所属工作区。

### 响应、隔离和取消

- 目录探测合并并发请求，仅对成功结果缓存 30 秒。保存会要求刷新。API 菜单先列出已保存的模型，远程发现异步补全，过期结果不能覆盖新配置。发消息不等目录扫描。
- 引擎最多保留一个空闲 CLI 进程，每次独占借用，每次重查路由和账号，每轮新建隔离的临时线程。仅在凭据由文件管理、登录和配置文件元数据未改变、目录调用正常结束或 thread/unsubscribe 收到确认时可复用。只比较文件元数据。取消、异常、配置变更、缺少确认、未知凭据存储、累计 8 次借用或进程达到 180 秒即停止复用，空闲 45 秒回收。登录前清空闲置连接，应用退出时关闭所有连接。
- 每段首个增量立即向渲染端发送。后续连续正文最多聚合约 16 毫秒或 8192 字符，任何工具、状态、结束或错误事件先刷出正文。原生工具按配对回执恢复，正常往返不重复生成整份历史。原生线程异常时不自动重新投递已执行工具。只有同一回合的压缩完成事件才改变该回合提示。
- 本机一次实测，首次目录检查 1551 毫秒，已缓存读取不足 1 毫秒，强制刷新与进程复用约 4 至 5 毫秒。真实 CLI 配合本地模拟模型的 12 次工具调用使用 2 个进程、12 次模拟认证检查、12 个不同临时线程，最终全部关闭。首轮之后的热进程请求从开始到工具后的首段文本约 6 至 10 毫秒，每次新起进程对照约 45 至 52 毫秒。这组对照不含云端推理和网络。

### 桌面验收与复测

- 在一次性 Electron 配置中启用官方插件，未配置 API 渠道。在设置中应用 Codex，准备一份 500 轮合成会话和故意遗漏编号的有效检查点，关闭应用再打开。在实际输入框自然追问，模型先用 context_search，随后 context_read 读到用户的更正。返回 Q749，排除了初值 A331 和较晚的助手建议 M841。原话及新问答共 1002 条落盘，未派工，模型菜单显示检查点已保留原文。一次运行从提交附近到首个宿主事件约 196 毫秒，到首段回答约 6.55 秒。网络、CLI 冷启动、推理和工具轮数都会影响结果。这是合成存档上的一次真实提问，未逐轮在线发送 500 次。
- 离线可运行 JANUS_CODEX_LOCAL_SMOKE=1 node_modules/.bin/vitest run tests/unit/superagent-codex-compaction.test.ts，以临时目录和本机模拟响应服务验证原生自动压缩、失败和不重复执行。常规 Vitest 覆盖连接回收、流式顺序、授权、摘要与检索。Playwright 的 llm-configuration.spec.ts 覆盖 SuperAgent 页内切换、渠道保护、登录、禁用、用量、切换、窄屏和主题。
- 真实桌面复测使用 tests/playwright/desktop.config.ts 下的 desktop-superagent-live.spec.ts，按 applies the main engine 筛选。仅在明确设置 JANUS_CODEX_SMOKE=1 及指向已登录 CLI 目录的 JANUS_SUPERAGENT_LIVE_CODEX_HOME 时运行。使用独立桌面档案，关闭录屏、追踪和截图，可能消耗订阅用量。先确认 CLI 及隔离协议兼容。

### 2026-12-28 推理强度与输入框

- 主引擎和对话选择保留 max、ultra、persistent，按 CLI 公布的型号能力过滤。输入框复用普通会话的底色、边框、阴影和焦点样式。
- SuperAgent 换型号后由控件显示当前选择。切换推理强度时复用普通会话的档位颜色和输入框内反馈，重复选择不重播。两类操作成功后都不在输入框外另发提示，也不覆盖投递或压缩通知。
- Worker 设置通过 settings.read 的 modelEfforts 能力读取每个型号的档位。旧插件仍接收型号列表。CLI 指定的默认型号优先于目录推荐值。切换型号清除 Worker 强度覆盖，已有目录不支持的选项提示重新选择。未提供目录时保留手动输入。
- JanusX 传递的是 Codex 模式。CLI 0.180.0 在临时用户目录和本机模拟响应服务上确认了 high、max、ultra、persistent 四种线程设置。该环境的底层请求分别记录 high、max、xhigh、disabled。不能从单个请求字段推断委派、长期运行或线上推理深度。本次未调用真实订阅。
