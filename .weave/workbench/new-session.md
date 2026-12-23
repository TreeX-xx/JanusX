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
    proof:
      basis: a08bc0068a1ee5c7eee50689bd939f2c1c44ea85ed530f6f2ee330242c86f99e
      method: "在 session-launcher.spec.ts 保留其他项目会话和已选全局工具，从空项目 Sandbox 打开新会话，检查表单边界只覆盖启动区。点回工具后表单仍可用，启动后核对原工具标签未被重建。"
      result: pass
    expect: 当前工作区没有会话，另一个工作区有会话。打开全局工具后点击「新建会话」，表单只出现在终端区域，仍能操作原工具。
  ac-2:
    proof:
      basis: e0d519bd645b15c05c869a3d802dda2df13f2a16ddfb5a5a9c89738fa1019b3f
      method: "在 session-launcher.spec.ts 用侧栏和 Control+n 打开已有会话的紧凑启动面板，取消后检查终端节点和输入焦点。对话中输入草稿，滚至历史中部，切换分支后按 Escape，核对原文和滚动位置。"
      result: pass
    expect: 当前工作区已有会话。侧栏与快捷键打开同一个紧凑面板。取消后原会话的输入和滚动位置保留。
  ac-3:
    proof:
      basis: c0bffd52ba96002692fd4f34eb54923e1c49f6ac9efc84383cb41e0d774d774a
      method: "在 session-launcher.spec.ts 分别从空项目表单和紧凑面板启动，核对工作区 Sandbox、feature 分支路径和活动会话。模拟启动失败再重试，确认仅成功后切换，两种情况下原工具标签可见且工具区宽度保持。"
      result: pass
    expect: 从任一形态启动会话，归属与表单选择一致。工具区宽度和选中标签保持。
---
# 新会话的默认位置

从当前工作区创建会话后，用户能立即定位新会话和输入区，其他分屏的上下文保持。
