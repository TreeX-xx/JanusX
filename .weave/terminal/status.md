---
id: terminal-status
role: decision
state: confirmed
inputs:
  - src/shared/ipc/terminal.ts
  - src/renderer/src/lib/terminal-sidebar-visual.ts
  - tests/unit/agent-hook-coordinator.test.ts
---
# 运行状态与待处理提示

共享状态保留引擎事件路由和排序需要的粒度。界面统一提示等待用户输入或审批，进度环和空闲提示绑定同一终端。切换焦点不清除其他终端的待办。
