---
id: sessions-records-resume
role: decision
state: confirmed
inputs:
  - src/main/notifications/agent-engine-capabilities.ts
  - src/shared/ipc/session.ts
---
# 续接能力与任务交接

先核对引擎能力、原会话 ID、目标目录和转录可读性。优先回到仍在运行的终端，再尝试原生恢复。只能交接上下文时明确显示新会话，并单独标出引用的历史内容。
