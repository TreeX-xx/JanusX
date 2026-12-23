---
id: agent-turn-lock
role: decision
state: confirmed
inputs:
  - src/main/llm/chat-orchestrator.ts
  - tests/unit/llm/chat-turn-guard.test.ts
---
# 同一对话的并发与项目隔离

同一个 conversationId 只允许一轮活动执行。补充输入交给当前轮，其他并发请求按占用状态处理。取消与释放要核对当前轮身份，迟到的清理事件不能结束下一轮。工作区上下文随请求绑定。
