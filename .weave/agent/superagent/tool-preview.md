---
progress:
  stage: done
  summary: "工作卡自动显示单份设计入口、匹配截图或多份设计列表，保留执行记录和工作详情，点击后复用 Design 面板。"
id: agent-superagent-tool-preview
role: requirement
state: confirmed
rules:
  - agent-superagent-entry
  - workbench-sidebar
  - workbench-splits
inputs:
  - src/main/janus/superagent/worker-access.ts
  - src/main/janus/superagent/worker-settings.ts
  - src/main/janus/superagent/claude-worker.ts
  - tests/unit/superagent-worker-settings.test.ts
  - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
  - src/renderer/src/components/janus/PreviewAction.tsx
  - src/renderer/src/components/janus/PreviewAction.module.css
  - src/renderer/src/design/launcher.tsx
  - src/renderer/src/components/janus/WorkerPreviewActions.tsx
  - src/renderer/src/components/janus/WorkerTile.tsx
  - src/renderer/src/design/worker-previews.ts
  - src/renderer/src/design/open-preview.ts
  - src/renderer/src/design/session-state.ts
  - src/renderer/src/lib/superagent-navigation.ts
  - src/renderer/src/lib/superagent-preview-split.ts
  - src/renderer/src/stores/global-tools.ts
  - src/main/janus/superagent/worker-preview.ts
  - tests/unit/conversation-topics-ui.test.ts
  - tests/unit/global-tools.test.ts
  - src/renderer/src/components/useToolboxEntries.tsx
  - src/shared/conversation-capabilities.ts
  - src/shared/ipc/design.ts
  - tests/unit/superagent-worker-preview.test.ts
checks:
  feedback:
    proof:
      basis: 7e4e211bf6537ec8e3ec6a0e31b6d568fdc3f1598eacc6f7f8e071f760f8311c
      method: "Windows 运行 superagent-worker-preview 和 conversation-topics-ui 相关用例，核对过期执行与讨论文字、双卡异步预览与匹配缩略图、草稿保持和指定工作补充。补充预览图选定分割线后，另一个模型提示话题未收到消息。"
      result: pass
    expect: Worker 在运行中自主使用 Design 并回传可预览结果时，原卡出现查看入口，有匹配截图时显示缩略图。另一张卡继续更新，当前工具、输入焦点和草稿保持。只有讨论工具的文字时不生成预览。
  open:
    proof:
      basis: 81345b613ec10ada22f812a7f40299c45bfde1ae4b6098f24ee7bffc3b8933ee
      method: "conversation-topics-ui 用模拟的 JanusX 和 AICAM 验证跨项目 Design 归属、同请求编号的异项目结果被拒和侧栏保持。另验完成后只展开一次、单个报告多份设计可分别打开、按名称查看已有设计不派工。"
      result: pass
    expect: 点击工作卡的预览入口或缩略图，打开对应工作树和设计来源。用户明确要求完成后展示时，匹配的结果就绪后可自动展开一次。纯查看已有设计不新派 Worker。
  focus:
    proof:
      basis: 7039387821d9475e87d265fc569f1ec808eca64e81c396926f1453eb6d7d7322
      method: "运行 conversation-topics-ui.test.ts 的预览与设计用例以及 global-tools.test.ts。验证切走会话、选择其他工具和收起预览后的迟到结果不会抢占当前视图，手动打开仍能定位原卡。"
      result: pass
    expect: 用户正在操作其他工具、切走会话或主动收起预览后，即使收到迟到的结果、重复报告或热更新，也不自动切换或重新展开。用户可主动从原卡打开最新结果。
  isolation:
    proof:
      basis: 4a23e45a69acd5d2e5d24bb93702881a74af936588b9aa7e905c537eef83a6b0
      method: "conversation-topics-ui 交错上报两个 Worker 的当前与过期结果，核对缩略图、草稿、补充目标及面板复用。用相同请求编号分别模拟 AICAM 和 JanusX 回传，只有目标工作树的预览被打开。"
      result: pass
    expect: 两个 Worker 分别产出设计且结果乱序返回，每张卡只显示本工作本轮对应的预览。交替点击时复用一个 Design 面板，各自保留选区和草稿，不改变消息投递对象。
  responsive:
    proof:
      basis: 7640223ea37333bd26df9085323af6d75462b8879465129ef88f8244c5173507
      method: "运行 global-tools.spec.ts 与 conversation-topics-ui.test.ts 中的预览用例。验证宽屏主区和 Design 并排、窄窗切换与返回、分屏拖动和关闭预览，检查输入草稿与原工作卡。"
      result: pass
    expect: 宽屏左侧继续显示 SuperAgent，工作卡按剩余宽度排列，右侧可操作 Design。窄屏可在全宽预览与 SuperAgent 间往返，关闭后恢复工作区阅读位置和草稿。
---
# Worker 成果与工具箱联动

2026-12-22 确认工作卡展示成果和入口，完整操作复用工作台工具面板。沿用[独立 Worker 同屏布局](parallel-view.md)和[设计预览](../../plugins/design/design-preview.md)的会话隔离。右上角工具箱仍可手动打开，查看成果不改变补充目标。

## 工作卡中的设计成果

普通卡与工作详情按匹配到的成果自动排版。单份设计用 Design 图标、名称和打开箭头组成可点击的入口，有对应截图时把截图放在名称上方。同一份报告的多个设计按来源去重后逐行展示，无需在每张卡上切换样式。已完成的普通卡先显示摘要和可展开的执行记录。放大后保留工作详情与原生会话的切换。

右侧设计面板直接显示插件工具栏，窄屏通过分栏提供的返回入口回到 SuperAgent。

## 设计预览的打开时机

Worker 调用工具时可以更新原卡。只有用户主动点开，或明确要求展示且仍在当前对话等待该结果时，才展开完整面板。用户后续的切换或关闭优先。多个结果分别归属原卡，后台更新不替换正在查看的另一份设计。预览要核对项目、对话、工作、执行、工作树、请求和设计来源。没有匹配截图时保留可用的查看入口。

同一原则可用于浏览器页面预览、Git 文件变更摘要和文档封面。卡片只展示实际可用的成果，点击后进入相应工具。

## 只读分析与预览

只读 Worker 不使用实时 Design 客户端。若有明确请求前缀，可在报告的成果中引用现有工作树文件，由桌面核对请求后提供入口。不能生成截图时须明确说明。Codex 只读模式同时关闭原生图片生成，避免工具自行保存文件。可写 Worker 的 Design 客户端只接收一个预览目标或完整引用，不支持普通终端里的 list、screenshot 等命令。打开请求被接受不代表已成功渲染。

2026-12-28 已验证只读续接不带预览令牌和客户端，保留禁网设置。浏览器用例覆盖预览补充的归属选择和匹配结果展示。未通过外部模型实测截图交付。

## 待处理问题 · 主对话左下角的同名设计预览

2026-12-28 用户截图中，三个并行话题已有两个结束，主对话左下角仍纵向排列两个「SuperAgent · Janus 新会话 ↗」。它们占用对话高度，位置脱离来源话题，点击前无法辨认分别打开哪份设计。截图只能确认同名，尚未核实两个入口是否指向相同目标。

SuperAgentWorkspace 在话题区之后集中渲染 conversationPreviews，普通 PreviewAction 仅显示 label。排查时对照项目、工作树和设计来源核实实际目标，并追溯所属话题。建议同一目标仅显示一次，不同目标同名时直接显示可区分的来源。考虑把入口放回对应回复，另提供会话内的设计列表。具体布局待定，打开预览仍需保留草稿、阅读位置和补充对象。
