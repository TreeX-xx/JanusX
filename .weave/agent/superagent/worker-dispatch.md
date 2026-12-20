---
id: agent-superagent-worker-dispatch
role: decision
state: confirmed
inputs:
  - src/main/janus/superagent/scheduler.ts
  - src/main/janus/superagent/removal.ts
  - tests/unit/superagent-workers.test.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/main/janus/superagent/desktop-chat-turn.ts
  - src/shared/superagent-worker-settings.ts
  - tests/unit/superagent-desktop-dispatch.test.ts
---
# 受管 Worker 的投递和审批

受管 Codex 与 Claude Code 使用各自的模型和推理设置。派发固定工作目录、引擎与执行身份，原生审批和问题返回给用户。MCP 报告只作为本轮输入之一，中途断连需查实际执行状态。

协调者优先延续相关执行，按独立交付、写入范围、依赖和用户指定的角色或引擎划分任务。兼容的只读检查可由同一个验收节点完成。明确的并行分工和已选工作流优先。一次计划读取一次策略，每种实际选中的后端只预检一次，启动每个执行时仍校验当前设置与可用性。
