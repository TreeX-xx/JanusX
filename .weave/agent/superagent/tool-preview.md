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
      basis: 4bc24d56fc870c244cae2799458f4630863ce4d8fb4c5f518dd080449cf05f8b
      method: "预览桥和双卡浏览器用例核对被动回传、当前及过期执行、匹配截图、独立草稿和焦点，检查设计讨论不会直接派发预览。"
      result: pass
    expect: Worker 在运行中自主使用 Design 并回传可预览结果时，原卡出现查看入口，有匹配截图时显示缩略图。另一张卡继续更新，当前工具、输入焦点和草稿保持。只有讨论工具的文字时不生成预览。
  open:
    proof:
      basis: 94415e7c82f3cd1b391ab2210821a1f05ca177dd161babffa2b80c5aa3c7c755
      method: "浏览器验证显式预览只自动打开一次，按名称查看不派工，含重复来源的报告只展示两个独立入口，键盘和鼠标分别打开对应文件。"
      result: pass
    expect: 点击工作卡的预览入口或缩略图，打开对应工作树和设计来源。用户明确要求完成后展示时，匹配的结果就绪后可自动展开一次。纯查看已有设计不新派 Worker。
  focus:
    proof:
      basis: ceb0933a03559a57a6d7b8d47a3a7118a826061310c9bd802bea9399bfeed4c6
      method: "浏览器验证不同对话的结果、切到其他工具后的回传和关闭后的重复通知不会抢回预览。"
      result: pass
    expect: 用户正在操作其他工具、切走会话或主动收起预览后，即使收到迟到的结果、重复报告或热更新，也不自动切换或重新展开。用户可主动从原卡打开最新结果。
  isolation:
    proof:
      basis: c4cc90d3735ba68710da8f182623f2872c8035472fb3b61ee1ea03bd2822320b
      method: "预览桥校验工作树和请求，浏览器交错回传两个 Worker 的预览与旧执行，交替点击后仍复用一个 Design 面板，关闭后保留原卡截图和另一张卡的补充草稿。"
      result: pass
    expect: 两个 Worker 分别产出设计且结果乱序返回，每张卡只显示本工作本轮对应的预览。交替点击时复用一个 Design 面板，各自保留选区和草稿，不改变消息投递对象。
  responsive:
    proof:
      basis: e732a5389c3e28ccebe0cdcf05e8af33eb1d0cdd21caedaa957d8897666a99a9
      method: "浏览器验证单卡、双卡、三卡在宽窄及矮窗口下的正文和预览，global-tools 分栏测试检查窄屏返回、窗口拉宽及关闭后的布局、焦点和草稿。"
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
