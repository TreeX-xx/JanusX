---
id: workbench-appearance-wallpaper
role: requirement
state: draft
progress:
  stage: done
  summary: 已支持终端与对话共用背景图，关闭后恢复主题背景。
rules:
  - workbench-appearance-theme
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 终端和对话背景图 · 旧版勾选 3/3
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/renderer/src/stores/conversation-wallpaper.ts
  - src/renderer/src/components/WorkspaceBackgroundSettings.tsx
checks:
  ac-6:
    expect: With default appearance settings, a Classic Black terminal paints opaque black across its viewport and pane.
  ac-7:
    expect: With a shared image or native transparency, an empty part of the terminal reveals the same background as the conversation at the same window coordinates.
  ac-8:
    expect: Background adjustments preserve explicitly colored ANSI cells and the active theme's OSC 10/11 replies.
---
# 终端和对话背景图

用户可设置背景图，并在终端与对话中保持正文可读。图片失效或关闭时回到当前主题背景。
