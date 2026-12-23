---
id: agent
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - src/main/llm/chat-orchestrator.ts
  - src/main/llm/janus-agent-ports.ts
---
# Janus 对话与执行

让普通 Janus 对话使用模型、工程工具、会话上下文和审批。

## 一轮请求的边界
<!-- weave: architecture id=structure -->

宿主把当前工作区、模型和已授权工具交给共享引擎，将流式事件回传界面。项目对话、圆桌和 SuperAgent 的历史与权限分开。后两者按需安装，普通对话可独立运行。
