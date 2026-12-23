---
id: sessions-records-opencode
role: decision
state: confirmed
inputs:
  - src/main/sessions/external-session-scanner.ts
  - src/main/sessions/transcript-reader.ts
---
# OpenCode 读取与原生续接

从本机 SQLite 读取会话与消息，复用统一截断规则。相同引擎且具备原生会话 ID 时，继续和显式恢复都通过 opencode --session 启动。无法定位原记录时明确提示，防止误接到新会话。
