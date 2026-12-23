---
id: remote-mobile
role: module
state: confirmed
dependsOn:
  - remote
inputs:
  - src/renderer/src/components/MobileRemoteControl.tsx
  - src/main/remote/mobile-host.ts
---
# 移动工作台与配对

电脑持有工作区、终端进程和授权。

## 连接和续传
<!-- weave: architecture id=structure -->

电脑发出限时邀请并审批设备。信令用于连接协商，WebRTC DataChannel 传递输入与输出。断线时电脑上的进程可继续运行，重连按会话身份和序号补齐输出。
