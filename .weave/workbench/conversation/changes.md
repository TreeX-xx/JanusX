---
id: workbench-conversation-changes
role: decision
state: confirmed
inputs:
  - src/main/ipc/terminal-handlers.ts
  - src/main/notifications/agent-hook-config.ts
  - tests/e2e/editor-window-tabs.spec.ts
---
# 按终端回合查看文件差异

TerminalTurnChangeTracker 为每个终端独立维护内存基线，首次捕获在 CLI 创建前进行。回合结束后比较文件状态，从变化卡片或窗格入口打开同一差异。并发编辑可能来自其他进程，差异只表明文件在区间内变化。
