---
id: remote
role: module
state: confirmed
dependsOn:
  - terminal
inputs:
  - src/main/companion/gateway.ts
  - src/main/remote/mobile-host.ts
---
# 远程会话与设备授权

让获准的移动设备或飞书用户操作开发电脑上的会话。

## 桌面网关
<!-- weave: architecture id=structure -->

设备通过限时邀请和审批建立连接。网关核对设备、工作区和终端身份，电脑持有实际进程。飞书通知可以单向发送，启用私聊控制后才处理受限动作。
