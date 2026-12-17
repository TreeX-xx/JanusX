---
id: workbench-new-session
role: requirement
state: confirmed
progress:
  stage: done
  summary: 从启动入口新建会话时，按当前布局选择默认位置。
rules:
  - workbench-splits
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 新会话的默认位置 · 旧版勾选 3/3
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - tests/e2e/session-launcher.spec.ts
  - src/renderer/src/lib/session-launcher.ts
checks:
  ac-1:
    expect: 当前工作区没有会话，另一个工作区有会话。打开全局工具后点击「新建会话」，表单只出现在终端区域，仍能操作原工具。
  ac-2:
    expect: 当前工作区已有会话。侧栏与快捷键打开同一个紧凑面板。取消后原会话的输入和滚动位置保留。
  ac-3:
    expect: 从任一形态启动会话，归属与表单选择一致。工具区宽度和选中标签保持。
---
# 新会话的默认位置

从当前工作区创建会话后，用户能立即定位新会话和输入区，其他分屏的上下文保持。
