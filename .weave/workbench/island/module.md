---
id: workbench-island
role: module
state: confirmed
inputs:
  - src/renderer/src/components/janus/JanusIsland.tsx
  - src/renderer/src/components/janus/IslandNotificationCenter.tsx
---
# Island、桌宠与通知

维护标题栏 Island、快捷提问、完整聊天、角色外观与桌宠。

## 事件如何呈现
<!-- weave: architecture id=structure -->

Island 协调紧凑和展开状态，通知中心保留待处理事件。主进程决定桌面提示的投递。收起界面或关闭通知不终止会话，业务记录由所属模块维护。
