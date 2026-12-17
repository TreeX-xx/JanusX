---
id: workbench-appearance-wallpaper
role: requirement
state: draft
rules:
  - workbench-appearance-theme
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
