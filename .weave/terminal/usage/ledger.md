---
id: terminal-usage-ledger
role: decision
state: confirmed
inputs:
  - src/main/ipc/terminal-handlers.ts
  - tests/unit/codex-context-cli.test.ts
---
# 用量账本只采集原生会话

扫描器读取原生记录并归并增量。身份绑定与数值采集分开，只有能够归属当前会话的读数才进入终端。Hook 继续承担状态与通知，重放 Hook 不得增加账本用量。
