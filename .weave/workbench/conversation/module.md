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
  - tests/e2e/blueprint-local.spec.ts
---
# 终端对话与消息交互

让同一个原生会话在终端和结构化对话之间切换。

## 同一会话的两种视图
<!-- weave: architecture id=structure -->

界面按引擎能力提供输入、审批和原生命令。主进程适配器把操作发往对应会话。跨工作区分屏时保留各自的草稿和待答问题，工具进度与文件差异按回合展示。

输入框的推理强度、模型、响应速度和斜杠命令菜单只在当前窗格内展开。菜单打开期间，相邻窗格的蓝图 Plus 等原生视图保持可见。焦点移到原生视图时，宿主收起菜单并保留草稿。

需要从过去的回复另试方案时，可直接[分叉会话](fork.md)，也可以将已完成的侧聊转为分叉。在分叉审查中对照结论、查看文件差异，分别决定是否带回文字或合并代码。

在支持的原生对话中，[同轮子智能体](agent-monitor.md)与「执行计划」共用一张卡片。点开任务行可在原对话区域查看记录，并在引擎允许时直接发送消息。切换和返回保留各自的草稿与阅读位置，主会话的审批仍在原处处理。
