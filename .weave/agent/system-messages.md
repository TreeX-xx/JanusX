---
id: agent-system-messages
role: decision
state: confirmed
inputs:
  - src/main/llm/loop-message-sanitize.ts
  - src/main/llm/chat-orchestrator.ts
---
# 对话中途的系统消息

部分供应商只接受消息开头的 system 指令。请求发出前保留开头连续的系统消息，将对话中途的补充上下文按适配器支持的角色传递。检查重试和工具返回后的请求，避免改写存储的原始记录。
