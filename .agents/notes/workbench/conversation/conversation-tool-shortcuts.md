---
{
  "schema": "harness-note/2",
  "id": "593eea88-a44d-4d72-ae2d-fb1ca5a890f4",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-12-04",
  "updated": "2026-12-12T17:39:36.158Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/6ed59dc7-d4eb-4a6a-a46c-b08f2c086614",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/bf633171-c560-4352-bb19-85298d662537"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/57c74036-6700-47ea-abcc-1710c3962b5e"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/f818911a-9077-46c0-9117-8e1fc1298eb3"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/bd06538e-063f-4de8-a3da-11b0dccd41d5"}
  ]
}
---

# 会话工具快捷选择与 SuperAgent 设计预览

## Problem

让用户在写消息或等 Worker 开发时直接查看页面，选中元素后回到原草稿继续反馈。普通会话已有工具箱、常驻工具和按终端绑定的设计预览。SuperAgent 的 Worker 可以在各自的工作树里开发，设计面板当前从桌面的活动终端或工作树取目录。SuperAgent 与设计、Figma 共用全局工具区，同一窗格内打开另一个工具会切换当前标签。[设计预览](../../plugins/design/requirements/design-plugin-live-preview.md) · [全局工具布局](../global-tool-layout.md) · [SuperAgent 界面](../../agent/superagent/superagent-interface.md) · [当前预览目录选择](../../../../src/renderer/src/design/session.ts)

## Decision

普通终端和 SuperAgent 的会话界面共用 `#` 能力条目、搜索和确认方式。确认后在草稿中插入可移除的标签。发送时，普通终端按当前终端和工作树解析能力。SuperAgent 使用结构化标签区分查看与开发。纯查看由桌面定位并打开；开发要求随本轮指令交给实际执行的 Worker。SuperAgent 的「指定引擎」条目沿用现有编排。[普通终端输入框](../../../../src/renderer/src/components/AgentComposer.tsx) · [SuperAgent 输入框](../../../../src/renderer/src/components/janus/SuperAgentWorkspace.tsx) · [共享选择器](../../../../src/renderer/src/components/janus/useWorkerShortcuts.tsx)

| 输入 | 发送后的动作 |
| --- | --- |
| `#预览`、`#设计` | 让本轮使用设计预览。「给我看登录页」在目标已知时由宿主直接打开。「把登录按钮往上移，改完给我看」由 Agent 或 Worker 完成修改并上报预览目标，宿主再打开对应页面。普通终端使用当前工作树，SuperAgent 使用实际执行工作的工作树。 |
| `#figma` | 让本轮把用户指定或项目已关联的设计稿作为任务输入。执行方具备 Figma 读取能力时，优先读取相关画框。需要链接或连接时，提示用户补齐，再按现有授权流程继续。[Figma 集成](../../plugins/integrations/service-integrations.md#figma-direction) |
| `#自动化`、`#Automations` | 单独发送打开自动化面板。附带需求时，SuperAgent 和 Island 可起草 Git 分支与普通文件夹的混合审查、文件变动汇总或提醒。普通终端转到 Island 并预填要求，用户可编辑后发送，附件留在原终端。草稿须在[自动化面板](../../plugins/automations/automation-platform.md#对话创建和产品流程)确认后保存或启用。 |
| `#codex`、`#claude` | 按 SuperAgent 草稿中的标签选择执行引擎。 |

输入 `#` 或继续键入名称时只筛选候选。点击或按 Enter 确认后将触发片段换成标签，其余草稿保留。Esc 收起菜单并保留文字。Markdown 标题、Issue 编号、链接锚点和粘贴内容照常编辑，中文输入法组合期间的按键交给输入法。只想打开界面时，可以从输入框的 `+` 菜单或工作卡的「查看预览」直接打开。

工具与引擎选择、Worker 选择和文件引用采用[会话候选菜单](../../../../src/renderer/src/components/ComposerSuggestions.tsx)的同一尺寸、主题和键盘提示。菜单标题说明当前候选的类型，条目第二行显示工具用途或 Worker 状态。

### 发送与能力调用

可由宿主确定目标和动作时，发送后直接调用现有能力。需要 Agent 判断页面、读取画框或修改文件时，把结构化能力意图、适用目标及可用的工具交给当前 Agent 或被分派的 Worker，并明确提示在哪一步使用。项目有多个可能的页面或画框时，提示用户选择。缺少授权或当前引擎缺少所需工具时，明确说明原因并给出可用的下一步。状态区根据实际回执显示已调用、待选择或待连接。

在 SuperAgent 中发送「#设计预览 打开 高保真手机前端图」时，桌面先按名称、路径和工作项标题匹配当前会话的预览及工作树设计库。历史报告保留产物所属执行的检出目录。名称未命中时，再检索工作树中的 React、Vue 和 HTML 文件。自然语言定位最多将 160 个候选的名称和路径交给当前模型，模型只能从候选中选择。唯一匹配直接打开，多项匹配显示名称、路径和工作树供选择。没有匹配时保留草稿并提示补充目标。这条查看路径不创建 Worker。[候选解析](../../../../src/renderer/src/design/resolve-preview.ts) · [项目入口检索](../../../../src/main/design/preview-sources.ts)

普通受管会话可使用桌面注入的 `JANUSX_DESIGN_CLIENT` 从其他仓库请求预览。Figma 优先使用消息里的链接，其次读取已授权的项目关联。托管 Codex 保留当前线程的检查和交互授权。其他终端引擎和 SuperAgent 可使用官方 Figma 插件返回的图层摘要，无法读取时提示缺少访问或把链接交给执行方使用已有能力。摘要以引用数据发送，令牌留在原授权边界。[受管设计接口](../../plugins/design/requirements/design-plugin-live-preview.md#agent-从会话中打开设计) · [Codex 连接检查](../../../../src/renderer/src/components/useCodexFigma.tsx) · [项目 Figma 解析](../../../../src/main/ipc/design-handlers.ts)

## Worker 开发中的预览

Worker 可在开发中用桌面预览客户端提交组件入口或本机页面路由，并在结构化报告中留下相同目标。实时入口绑定当前执行及其检出目录。报告入口用报告所属执行记录恢复工作树。会话中以独立一行显示产物名称和带颜色的「查看预览」操作，展开工作卡也能从单独一行回看。报告抵达后使用产物标签，候选和长标题在窄栏内换行。后台结果保留在所属工作；当前会话只自动打开仍匹配本轮请求的结果。[Worker 预览桥](../../../../src/main/janus/superagent/worker-preview.ts) · [预览回流](../../../../src/renderer/src/design/worker-previews.ts)

预览中点「引用到会话」时，把元素定位和工作归属带回发起操作的草稿。开发服务的错误和状态沿用设计面板。Worker 自检可使用执行环境里的浏览器和截图工具，实际检查结果归现有结构化报告。[Worker 报告](../../agent/superagent/superagent-workers.md)

## SuperAgent 与工具并排

从会话内的直接打开入口、工作卡或本轮能力调用发起预览时，以会话所在窗格为起点。用户仍在查看该会话且目标仍匹配时，可以自动打开。用户已切换会话或收起该预览时，晚到的结果留在原工作的卡片中供打开。工具箱继续按现有方式打开或定位全局工具。

- 工具在原 SuperAgent 窗格旁共用一个预览窗格。打开时优先定位已有的独立窗格。由应用创建的自动分栏按这一对窗格的实际宽度响应。宽于或等于 760 px 时两边并排，窄于 760 px 时只显示当前一侧，达到 784 px 后恢复并排。自动调整保留左右窗格和分隔比例。
- 窄窗顶部提供「查看预览」或「返回 SuperAgent」。切换仅改变显示，预览实例、会话草稿和滚动位置继续保留，返回会话时恢复输入焦点。「引用到会话」可带着元素直接返回原草稿。
- 关闭最后一个预览时，自动创建的窗格回收。用户自己分出的窗格沿用手动布局。项目区和终端布局保持原位。[布局状态](../../../../src/renderer/src/stores/global-tools.ts) · [窗格呈现](../../../../src/renderer/src/components/TerminalArea.tsx)

## Alternatives considered

继续用工具箱即可手动浏览页面。输入框旁的 `+` 保留直接打开的路径。用能力标签随轮次提交后，执行方能在修改前读取 Figma，或在修改后打开对应工作树的预览。额外的提交和结果关联由两种会话共用的能力约定承担。

## Consequences

实时发布依赖执行环境可运行桌面客户端并访问本机桥。结构化报告提供同一目标的回看入口。Figma 读取受当前线程或插件已授权范围约束，标签作用于提交该标签的轮次。进出单栏的阈值留出 24 px 余量，避免在分隔线附近频繁切换。

## Verification

定向单元测试覆盖结构化能力、原有发送和引擎交互，以及实时 Worker 预览的凭据、工作树边界和执行退出。浏览器夹具覆盖普通终端的能力标签、Figma 项目上下文和授权续发，以及 SuperAgent 的标签提交和按来源接收预览。Electron 主进程、preload 和 renderer 构建通过。真实私有 Figma 账号及封装发行版中的双引擎运行留待实机验收。

自动分栏的浏览器回归在实际工作台布局中核对窄窗打开、宽窗恢复、临界宽度的余量、会话焦点及两种预览的输入状态。单元测试覆盖已有手动窗格的复用和关闭最后一个预览后恢复原工具布局。

[Island 快捷指令](../../../../tests/e2e/automation-chat-routing.spec.ts)验证单独发送时直接打开面板且不请求模型。[终端快捷指令](../../../../tests/e2e/codex-conversation.spec.ts)验证携带需求时预填 Island，终端不会收到该提示词。
