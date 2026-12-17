---
id: agent-superagent-worker-dispatch
role: decision
state: confirmed
inputs:
  - src/main/janus/superagent/scheduler.ts
  - src/main/janus/superagent/removal.ts
  - tests/unit/superagent-workers.test.ts
---
# 受管 Worker 的投递和审批

受管 Codex 与 Claude Code 使用各自的模型和推理设置。派发固定工作目录、引擎与执行身份，原生审批和问题返回给用户。MCP 报告只作为本轮输入之一，中途断连需查实际执行状态。
