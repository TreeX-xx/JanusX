---
id: workbench-new-session
role: requirement
state: confirmed
progress:
  stage: done
  summary: 普通工作区按当前布局打开启动面板。SuperAgent 可见时直接在旁边打开启动面板。
rules:
  - workbench-splits
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 新会话的默认位置 · 旧版勾选 3/3
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - tests/e2e/session-launcher.spec.ts
  - src/renderer/src/lib/session-launcher.ts
  - src/renderer/src/hooks/useSessionLauncherFocus.ts
  - src/renderer/src/hooks/useWorkspaceSidebar.ts
  - src/renderer/src/components/TerminalSelector.tsx
  - src/renderer/src/components/Sidebar.tsx
  - src/renderer/src/components/Titlebar.tsx
  - src/renderer/src/components/TerminalArea.tsx
  - src/renderer/src/stores/workbench-navigation.ts
  - tests/e2e/global-tools.spec.ts
checks:
  ac-1:
    proof:
      basis: 6cec375bf5804d48f49658e8115fb4fb42fcc7efec0d5ddae96d8031330ed917
      method: "运行 session-launcher.spec.ts，验证其他项目已有会话时，空项目内嵌表单和已打开的工具可同时操作，首次启动后工具仍在。"
      result: pass
    expect: 普通工作区没有会话，另一个工作区有会话。打开全局工具后点击「新建会话」，表单只出现在终端区域，仍能操作原工具。
  ac-2:
    proof:
      basis: 8b20792a5d91792ed53608e0a4b9d4ff590568c51af439d0d899e7df5212e607
      method: "运行 session-launcher.spec.ts，验证普通会话的侧栏和快捷键打开紧凑面板，取消后检查焦点、输入、草稿及阅读位置。"
      result: pass
    expect: 普通工作区已有会话。侧栏与快捷键打开同一个紧凑面板。取消后原会话的输入和滚动位置保留。
  ac-3:
    proof:
      basis: 2223d7cd064eda243a19a6d40a0a7368273cc47cf95ec1f782f51b471b14ddff
      method: "在 session-launcher.spec.ts 和 global-tools.spec.ts 验证空项目、紧凑表单和并排启动时的目标项目、分支和首会话工具接续。切回已有会话时原有标签和分屏比例保持。"
      result: pass
    expect: 从任一形态启动会话，归属与表单选择一致，工具区宽度偏好保持。空项目的首个会话接续该项目已打开的工具。其他会话的工具不自动带入，切回时恢复原标签。
  pending:
    proof:
      basis: 4c99531676a4a2cc6ad1b93e0cd92ebd5f057d06662a0cb54b0e6da4d77db034
      method: "运行 global-tools.spec.ts 的直接新建、取消及首次启动用例，验证短按不收起、长按收起后启动面板仍可用。独立 Electron 验证新建会话、⌘N、窄窗口、折叠侧栏以及启动 Zsh 后保留两侧内容。"
      result: pass
    expect: SuperAgent 单独显示或已分屏时，点击「新建会话」或使用快捷键直接并排打开配置，无需再点击侧栏条目。取消恢复原布局，成功启动后保留 SuperAgent 和新会话。
---
# 新会话的默认位置

从当前工作区创建会话后，用户能立即定位新会话和输入区，其他分屏的上下文保持。

SuperAgent 可见时，点击「新建会话」或按 Cmd/Ctrl+N 直接在旁边打开启动面板。单独显示时面板在左侧，已有分屏时沿用普通会话所在的一侧。仅打开面板不会启动进程或写入会话历史。

选好项目、引擎和视图后点击「启动会话」，新会话进入项目列表，SuperAgent 保留在旁边。面板内按 Esc 或点击面板关闭按钮可返回原布局。按住 SuperAgent 标签上的 × 满 1 秒会收起 SuperAgent，启动面板继续可用。
