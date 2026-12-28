---
id: workbench-conversation-agent-monitor
role: requirement
state: confirmed
inputs:
  - playwright.config.ts
  - src/main/ipc/terminal-handlers.ts
  - src/main/sessions/transcript-snapshot.ts
  - src/main/terminal/agy-conversation.ts
  - src/main/terminal/agy-subagents.ts
  - src/main/terminal/claude-conversation.ts
  - src/main/terminal/claude-mod.js
  - src/main/terminal/claude-subagents.ts
  - src/main/terminal/codex-conversation.ts
  - src/main/terminal/codex-subagents.ts
  - src/main/terminal/conversations.ts
  - src/main/terminal/dsh-extension.js
  - src/main/terminal/dsh-subagent-host.js
  - src/main/terminal/dsh-subagents.ts
  - src/main/terminal/extension-conversation.ts
  - src/main/terminal/native-bridge.js
  - src/main/terminal/native-subagents.ts
  - src/main/terminal/opencode-conversation.ts
  - src/main/terminal/opencode-subagents.ts
  - src/main/terminal/subagent-history.d.ts
  - src/main/terminal/subagent-history.js
  - src/preload/index.ts
  - src/renderer/src/components/AgentSessionPane.module.css
  - src/renderer/src/components/AgentSessionPane.tsx
  - src/renderer/src/components/ConversationHistoryBrowser.tsx
  - src/renderer/src/components/ConversationHistoryRow.tsx
  - src/renderer/src/components/ConversationPlanPanel.tsx
  - src/renderer/src/components/ConversationSubagents.tsx
  - src/renderer/src/components/chat/HistoryItemText.tsx
  - src/renderer/src/i18n/locales/en/terminal.json
  - src/renderer/src/i18n/locales/zh-CN/terminal.json
  - src/shared/conversation-display.ts
  - src/shared/conversation-history.ts
  - src/shared/conversation-subagents.ts
  - src/shared/ipc/terminal.ts
  - tests/e2e/conversation-subagents.spec.ts
  - tests/e2e/desktop-conversation-subagents.spec.ts
  - tests/e2e/island-harness/codex-conversation.tsx
  - tests/helpers/claude-conversation-fixture.ts
  - tests/helpers/hook-cli-fixture.ts
  - tests/helpers/native-conversation-fixture.ts
  - tests/helpers/native-subagent-fixture.ts
  - tests/helpers/test-suites.ts
  - tests/unit/codex-conversation-cli.test.ts
  - tests/unit/codex-subagents.test.ts
  - tests/unit/native-subagents-cli.test.ts
  - tests/unit/native-subagents.test.ts
progress:
  stage: done
  summary: "在原执行计划卡和会话阅读区接通五种 CLI 的子任务。按原生能力开放运行中补充、空闲追问或只读，Pi 保持原对话。六种 CLI 均通过 Electron 实机验收，使用隔离目录和本地模拟模型。"
rules:
  - workbench-conversation-native-chat
  - sessions-records-children
checks:
  scope:
    proof:
      basis: ef4b260286ecf3dd00a4f59752b90224f3bedf83722e0f52072b6896794ef350
      method: "运行 codex-subagents.test.ts、native-subagents.test.ts 和 Electron 定向发送用例。覆盖不同根会话、过期控制权、父子凭据缺失、分叉和同一子任务续跑。验证并行任务各收各的消息，失去归属后拒绝投递。"
      result: pass
    expect: 只在所属终端、根会话和发起回合展示有原生父子证据的任务。重复事件不重复建行，切换线程或失去归属后拒绝旧请求。
  plan:
    proof:
      basis: 173f7998cb779fd9907e1b5c9a70ef8eca514d69b4152cb5c8fa9ba5a9721cb6
      method: "运行 conversation-native-plans.spec.ts、conversation-subagents.spec.ts 与桌面用例。核对原计划、纯子任务、同卡切换、进度计数、折叠和焦点。核对中英文、浅深主题、375 像素窄窗与 Electron 截图，右侧未增加面板。"
      result: pass
    expect: 执行计划和子智能体在原计划卡内切换，共用行样式、折叠和计数。只有子任务也能打开，无子任务保持原计划，右侧工具区不被占用。
  conversation:
    proof:
      basis: fca1b7d6015b758ca64809309e13db8bbdee22b981cde79e716ff2c0a7e8ec3d
      method: "运行 conversation-subagents.spec.ts、conversation-history.spec.ts、conversation-virtual-history.spec.ts 与 desktop-conversation-subagents.spec.ts。验证同一阅读区、兄弟任务及主会话的草稿、原文和分页、工具过程、返回原位、追问顺序。OpenCode 模拟 125 条跨页回复，Claude 和 DSH 实测可见正在输出的正文。"
      result: pass
    expect: 点开子智能体在同一会话区域查看原生消息、工具过程和可用历史。定向补充只发给目标线程，主会话和兄弟任务的草稿相互独立，返回保留原阅读状态。
  delivery:
    proof:
      basis: 6f36fd580625b15dc05935d711018bbdd532dbb439c5a5dc1911fe79095c29bf
      method: "真实 Codex 0.180.0、Claude Code 2.1.336、OpenCode 2.6.7、DSH 0.3.0-rc.5、Antigravity 1.6.4 接本地模拟模型。运行 codex-conversation-cli.test.ts、native-subagents-cli.test.ts 和六种桌面用例，验证定向补充、空闲追问、过期请求与回执。未知结果保留草稿，不自动重发。"
      result: pass
    expect: Codex、Claude Code、OpenCode 和 DSH 的可续接子任务支持运行中补充和空闲后追问。Antigravity 只在任务结束且主会话空闲、工作区一致时追问。不能发送时明确提示，不转投主会话，不自动重发。
  adapters:
    proof:
      basis: ec3d25af603804cb1b96b05971852700d9c0abd969c85a3009304ffbaadb3eb5
      method: "运行 native-subagents.test.ts、conversation-subagents.spec.ts、desktop-conversation-subagents.spec.ts。六种 CLI 实机验证，五种允许追问。覆盖 Claude 历史、DSH 一次性子任务、Antigravity 忙碌后恢复与不同工作区只读。Pi 1.12.0 实测主对话可用且没有空的子任务入口。"
      result: pass
    expect: 六种 CLI 共用同一界面。Claude 恢复出的历史和 DSH 一次性任务只读，Antigravity 正在执行时暂不可发送，Pi 正常对话且没有空入口。只读与临时不可发送应能区分。
---
# 单会话并行进度与子智能体对话

2026-12-26 用户确认将 [Kettu 调研](../../planning/kettu.md) 中的单会话并行可视化内置到 JanusX，允许直接与子智能体对话。沿用[子会话识别规则](../../sessions/records/children.md)，按当前 CLI 实际提供的能力开放。

## 看进度与对话

「执行计划」与「子智能体」在原卡片内切换，复用标题、行高、进度图标、状态和折叠行为。只有子任务时可以直接打开。没有可信子任务时保留原界面。右侧工具区不增加入口。

点任务行在原会话区域查看引擎提供的公开消息、工具过程和可用文件差异。支持分页、长消息原文和同轮任务切换。主会话和每个子任务各自保留草稿与阅读位置。返回不停止后台执行，单纯查看不会唤醒已结束的任务。输入区标明接收者。只读历史隐藏发送操作，暂时不可投递时说明原因。

## 各 CLI 的处理方式

| CLI | 如何定位子任务 | 何时能发消息 |
| --- | --- | --- |
| Codex | 根线程派发或启动事件和子线程来源 | 运行中用 `turn/steer`，已加载且空闲时用 `turn/start`。恢复后按当前线程状态判断。 |
| Claude Code | 同一会话的 Agent 或 Task 调用与 `agent.spawn` 结果。读取对应的子代理记录 | 当前本地子代理通过 `session.send` 定向补充或追问。重开后仅有历史凭据的子任务只读。 |
| OpenCode | v2 派发元数据和同项目的直接子会话，排除分叉 | 有效回合可补充，空闲可继续。发送前复核派发记录、最新用户回合和待处理的表单或权限。 |
| DSH | 当前运行期的原生子任务目录，核对子会话头和描述。仅展示子任务自己的事件 | 可续接任务使用原生定向输入。一次性任务只读。 |
| Antigravity | `invoke_subagent` 与原生会话摘要及首条委派记录交叉核对 | 执行中只看进度。任务结束、主会话空闲、工作目录匹配且控制权可用时，才在发送时加载子会话并通过 ACP 追问。 |
| Pi | 当前原生对话没有对应的可核验父子关系与投递接口 | 保持原有对话，不用分叉、侧聊或普通工具输出模拟子任务。 |

## 投递与隔离

主进程按终端、根线程、控制权版本、发起回合和子任务标识复核归属。同一任务不会随续跑换行。等待审批、回合变更或失去控制权时停止投递。只在收到原生回执后清空草稿，结果不明时保留草稿，不自动重发或转投主会话。

JanusX 不额外把追问同步给主智能体。CLI 自身仍可能将任务结果回报给主会话。沿用各引擎的原生权限和审批路径。此能力不增加 JanusX 插件、调度器、独立时间线或文件冲突提示。
