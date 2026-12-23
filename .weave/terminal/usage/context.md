---
id: terminal-usage-context
role: decision
state: confirmed
inputs:
  - src/main/runtime-telemetry/history.ts
  - tests/unit/runtime-telemetry-history.test.ts
---
# 模型与上下文读数的生命周期

按引擎解析 Claude、OpenCode、Janus 和 Pi 的模型、窗口上限与占用。切换模型或更换原生会话时重新确认归属，缺失上限时保留未知，避免沿用前一会话的百分比。
