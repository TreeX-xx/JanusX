---
id: workbench-session-tools
role: requirement
state: confirmed
progress:
  stage: done
  summary: "已支持 SuperAgent 和普通会话同屏，双向拖入、焦点切换、草稿保留、窄屏和原有窗格还原均已验证。"
rules:
  - workbench-sidebar
  - workbench-splits
  - agent-superagent-entry
inputs:
  - src/renderer/src/App.tsx
  - src/renderer/src/components/Sidebar.tsx
  - src/renderer/src/components/Sidebar.module.css
  - src/renderer/src/components/Titlebar.tsx
  - src/renderer/src/components/QuickSplit.tsx
  - src/renderer/src/components/GlobalToolsLayout.tsx
  - src/renderer/src/components/GitPanel.tsx
  - src/renderer/src/components/git/view-state.ts
  - src/renderer/src/components/viewers/MarkdownViewer.tsx
  - src/renderer/src/components/janus/useSuperAgentNotices.ts
  - src/renderer/src/components/janus/SuperAgentWorkersTool.tsx
  - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
  - src/renderer/src/components/TerminalArea.tsx
  - src/renderer/src/components/TerminalArea.module.css
  - src/renderer/src/components/SuperAgentPanes.tsx
  - src/renderer/src/components/PaneDivider.tsx
  - src/renderer/src/components/SidebarRecentSessions.tsx
  - src/renderer/src/lib/session-launcher.ts
  - src/renderer/src/components/useToolboxEntries.tsx
  - src/renderer/src/components/ui/JanusIcon.tsx
  - src/renderer/src/lib/superagent-navigation.ts
  - src/renderer/src/lib/superagent-plugin.ts
  - src/renderer/src/lib/editor-tool-pane.ts
  - src/renderer/src/stores/global-tools.ts
  - src/renderer/src/stores/workspace.ts
  - src/renderer/src/stores/workbench-navigation.ts
  - tests/unit/global-tools.test.ts
  - tests/e2e/global-tools.spec.ts
  - tests/e2e/git-workbench.spec.ts
  - tests/e2e/quick-split.spec.ts
  - tests/e2e/island-harness/global-tools.tsx
checks:
  pair:
    proof:
      basis: bcdcb9b9d4b62274b6acafdd63785856b1586735d25d478c1cdf80c9ec73c145
      method: "运行 global-tools 和 resize-dividers 中 9 项 SuperAgent 和 Mac 鼠标用例，覆盖双向拖入、焦点和草稿保留、长按与取消、横纵分屏。macOS 安装版实测 Codex 与 SuperAgent 分屏，左拖至 38%，右拖至 61%，双击回到 50%。独立配置重放缺少 pointerdown、移动丢失左键标志的事件并验证松手位置和方向键。"
      result: pass
    expect: 可从侧栏把 SuperAgent 和打开的普通会话相互拖到对方边缘分屏，也能从 SuperAgent 直接与当前会话并排。切换焦点恢复各自工具，调整比例、退出分屏或重新打开后两侧草稿和原会话布局保留。单独显示和分屏时，关闭按钮始终紧跟 SuperAgent 标签名。悬停反馈和长按进度与普通会话一致，按住 1 秒后只收起该视图，提前松开或移出按钮会取消。
  navigation:
    proof:
      basis: 74f99e91a990d6344148083b4d35c427b220543570631e3bb091513385c89996
      method: "运行 global-tools.spec.ts 验证左栏三项顺序、双眼图标、工具箱和右侧标签。另用独立 Electron 验证 SuperAgent 单独收起和重新打开后草稿保留。"
      result: pass
    expect: 插件启用时，侧栏依次显示新建会话、会话历史和使用 Janus 双眼图标的 SuperAgent。工具箱不列出 SuperAgent。点击第三项进入主工作区，右侧没有 SuperAgent 标签。
  sessions:
    proof:
      basis: 1285c314009608ace8ed9cb6a0011df26393692538b5a29fba9b7c4e8c388fe1
      method: "运行 global-tools.test.ts、global-tools.spec.ts、quick-split.spec.ts 和 git-workbench.spec.ts，核对分屏焦点、同项目和跨项目工具与分栏还原、文档位置、Git 筛选和共享提交草稿，关闭后检查工具布局释放。"
      result: pass
    expect: 同一项目的两个会话、不同项目和 SuperAgent 可以保留各自的标签、分屏、选中工具与收起状态。往返切换后恢复各自布局、草稿与文档阅读位置。同工作树的 Git 筛选独立，提交草稿共享。外层宽度保持。关闭会话释放布局。
  pin:
    proof:
      basis: a49d5920a1b402602b31e2de9b3298595090c37be1fa4aed72dd39c029317d47
      method: "执行 global-tools.spec.ts 中跨项目固定浏览器用例与 global-tools.test.ts，验证空项目、无项目、取消固定、布局恢复和销毁。"
      result: pass
    expect: 主动跨会话固定浏览器后，切换会话仍可使用同一浏览器。取消固定后恢复按会话显示，浏览器销毁后回到其他会话也不会复活旧标签。
---
# 会话工具区与 SuperAgent 主工作区

左栏选择本次工作。普通会话和 SuperAgent 各有自己的[右侧工具区](sidebar.md)。切换只更换展示内容，不结束后台工作。全局工具入口、分栏宽度和窗口级资源由工作台维护。

## 与普通会话分屏

单击左栏 SuperAgent 仍单独显示它。打开普通会话后，按住 Shift 点击 SuperAgent 可在右侧并排打开。也可把 SuperAgent 拖到会话边缘，或将工作树和「最近会话」中仍打开的会话拖到 SuperAgent 边缘。拖到中央或取消不改变布局。在 SuperAgent 工具栏选择「与当前会话并排」时，SuperAgent 在左侧。

两个窗格分别保留草稿。聚焦哪边，右侧工具就切到哪边。分隔线支持拖动、方向键和双击平分。左右布局的可用宽度不足 640 像素时，两个窗格改为上下排列。点击 SuperAgent 窗格标题可以单独查看。单独显示时标签位于窗口左上，分屏时移至对应窗格左上。与普通会话一样，按住标签名旁的 × 满 1 秒，或聚焦按钮后按住 Enter 或空格键即可确认。按住时按钮底部显示进度条，提前松开、移出按钮或窗口失焦都会取消。确认后只收起 SuperAgent，保留输入和后台工作。SuperAgent 可见时，[新建会话](./new-session.md)直接在旁边显示启动面板。原会话的标签和内部分屏保持原样。切换项目退出分屏，关闭最后一个普通窗格时保留 SuperAgent。
