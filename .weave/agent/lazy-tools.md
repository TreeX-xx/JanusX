---
id: agent-lazy-tools
state: confirmed
inputs:
  - src/main/llm/chat-orchestrator.ts
  - src/main/llm/on-demand-tools.ts
  - tests/unit/llm/janus-agent-ports.test.ts
---
# 工具定义和 MCP 按需加载

Janus 先按权限确定本轮可用工具，只为当前请求加载需要的参数定义。普通对话、Island 和 SuperAgent 协调会话共用该策略。统计上下文时只计真正发送的定义。外部 CLI 有独立的工具加载机制。
