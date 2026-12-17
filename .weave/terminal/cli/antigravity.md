---
id: terminal-cli-antigravity
role: decision
state: confirmed
inputs:
  - src/main/terminal/agy-conversation.ts
  - src/main/runtime-telemetry/agy-usage.ts
  - tests/unit/agy-conversation-cli.test.ts
---
# Antigravity 的三条执行路径

原生终端使用 PTY，对话使用常驻 ACP，后台任务读取 Headless 事件流。用原生 conversation ID 关联会话、通知和用量。安装前核验 Google 发行清单与 SHA-512。
