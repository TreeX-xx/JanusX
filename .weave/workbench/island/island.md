---
id: workbench-island-island
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/janus/islandNotifications.ts
  - tests/unit/janus/island-notifications.test.ts
---
# Island 的运行状态与通知

胶囊汇总当前任务和通知。分屏时使用事件的终端身份定位所属窗格，交互展开详情后仍保留来源。折叠动画、提示和用户主动查看各自管理生命周期。
