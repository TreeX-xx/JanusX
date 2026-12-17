---
id: workbench-island-notifications
role: decision
state: confirmed
inputs:
  - src/main/remote-notifications/dispatcher.ts
  - src/main/companion/plugin-channel.ts
---
# 从运行事件到桌面通知

完成、失败和待批准事件进入主进程通知服务。按平台选择系统或独立通知窗口，保留来源终端和动作。点击通知时核验目标仍存在，再定位到原工作区。
