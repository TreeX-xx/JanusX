---
id: workbench
role: module
state: confirmed
dependsOn:
  - sessions
  - terminal
inputs:
  - src/renderer/src/App.tsx
  - src/renderer/src/components/TerminalArea.tsx
---
# 工作台与交互

工作台在一个桌面窗口中组织项目导航、分屏、会话和全局工具。

## 布局中的状态归属
<!-- weave: architecture id=structure -->

侧栏选择当前项目，中部组织跨项目的会话和全局工具，右栏可固定或浮出。焦点只影响接下来的操作。会话草稿、问题、工具实例和文件修改留在原对象。
