---
id: workbench-conversation
role: module
state: confirmed
dependsOn:
  - terminal
  - sessions
inputs:
  - src/renderer/src/components/AgentSessionPane.tsx
  - src/renderer/src/components/AgentComposer.tsx
---
# 终端对话与消息交互

让同一个原生会话在终端和结构化对话之间切换。

## 同一会话的两种视图
<!-- weave: architecture id=structure -->

界面按引擎能力提供输入、审批和原生命令。主进程适配器把操作发往对应会话。跨工作区分屏时保留各自的草稿和待答问题，工具进度与文件差异按回合展示。
