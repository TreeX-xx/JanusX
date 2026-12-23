---
progress:
  stage: done
  summary: "Worker 自主回传时仅更新原卡。点击或明确要求展示时复用 Design 面板。检查过两份预览错序、切换工具、关闭面板和输入草稿保留。"
id: agent-superagent-tool-preview
role: requirement
state: confirmed
rules:
  - agent-superagent-entry
  - workbench-sidebar
  - workbench-splits
inputs:
  - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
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
      basis: ea1cf761213c9e2c06b15411511e8cc3d2139a385bee0cb4e6a0a821e3698913
      method: "通过本地预览桥实测无请求前缀的工作树来源。双卡浏览器测试核对被动查看入口、匹配截图、草稿和焦点保持，讨论类文本不触发展示请求。"
      result: pass
    expect: Worker 在运行中自主使用 Design 并回传可预览结果时，原卡出现查看入口，有匹配截图时显示缩略图。另一张卡继续更新，当前工具、输入焦点和草稿保持。只有讨论工具的文字时不生成预览。
  open:
    proof:
      basis: bc1bcbbd093315c83eae6703be82e61f3fb3eb21320728a05481f52ab56ad319
      method: "浏览器验证点击缩略图和按钮分别打开对应工作树与来源，明确要求改完展示时自动打开一次，按名称查看已有设计不启动新工作。"
      result: pass
    expect: 点击工作卡的预览入口或缩略图，打开对应工作树和设计来源。用户明确要求完成后展示时，匹配的结果就绪后可自动展开一次。纯查看已有设计不新派 Worker。
  focus:
    proof:
      basis: 7bd7ed0fcc6a5f838f41584e1aa1e19cd700fb1af57088a404235e0f77c6e4d8
      method: "浏览器测试切到其他工具后回传、不同对话回传、关闭后再次回传，均不自动打开或覆盖当前来源，允许用户主动切换预览。"
      result: pass
    expect: 用户正在操作其他工具、切走会话或主动收起预览后，即使收到迟到的结果、重复报告或热更新，也不自动切换或重新展开。用户可主动从原卡打开最新结果。
  isolation:
    proof:
      basis: 9f1d4bf383f35e0ee869018a0c7c484cdfbe8052e45efc9b938a2e5d2256fed9
      method: "预览桥测试拒绝无效令牌、跨目录和错配请求。浏览器交错发送两份结果及失效执行，检查原卡截图、来源、单个设计面板复用、定向草稿和关闭后缩略图保留。"
      result: pass
    expect: 两个 Worker 分别产出设计且结果乱序返回，每张卡只显示本工作本轮对应的预览。交替点击时复用一个 Design 面板，各自保留选区和草稿，不改变消息投递对象。
  responsive:
    proof:
      basis: 3efdff8baf7c1046117c277351bb6a68fe3bb677055bd1fc8088c40e2799c949
      method: "global-tools 测试宽窄面板切换、关闭和原布局恢复。浏览器验证宽屏并排、窄屏卡片堆叠与手动打开关闭预览后的草稿保留。"
      result: pass
    expect: 宽屏左侧继续显示 SuperAgent，工作卡按剩余宽度排列，右侧可操作 Design。窄屏可在全宽预览与 SuperAgent 间往返，关闭后恢复工作区阅读位置和草稿。
---
# Worker 成果与工具箱联动

2026-12-22 确认工作卡展示成果和入口，完整操作复用工作台工具面板。沿用[独立 Worker 同屏布局](parallel-view.md)和[设计预览](../../plugins/design/design-preview.md)的会话隔离。右上角工具箱仍可手动打开，查看成果不改变补充目标。

## 设计预览的打开时机

Worker 调用工具时可以更新原卡。只有用户主动点开，或明确要求展示且仍在当前对话等待该结果时，才展开完整面板。用户后续的切换或关闭优先。多个结果分别归属原卡，后台更新不替换正在查看的另一份设计。预览要核对项目、对话、工作、执行、工作树、请求和设计来源。没有匹配截图时保留可用的查看入口。

同一原则可用于浏览器页面预览、Git 文件变更摘要和文档封面。卡片只展示实际可用的成果，点击后进入相应工具。
