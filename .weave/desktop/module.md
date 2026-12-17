---
id: desktop
role: module
state: confirmed
inputs:
  - src/main/index.ts
  - src/main/ipc/register.ts
---
# 桌面宿主与发布

负责应用启动、用户数据目录、窗口、跨进程通信、平台差异与退出清理。

## 窗口和服务
<!-- weave: architecture id=structure -->

Electron 主进程准备用户数据和诊断，装配服务并注册 IPC。预加载脚本给沙箱页面提供限定接口。窗口重建只更新窗口级监听，应用退出还要清理进程和持久状态。
