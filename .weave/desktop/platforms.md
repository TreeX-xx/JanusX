---
id: desktop-platforms
state: confirmed
inputs:
  - src/main/index.ts
  - src/main/windows/register-window-ipc.ts
  - tests/unit/window-ipc-lifecycle.test.ts
---
# 跨平台运行边界

宿主负责窗口、平台资源和用户目录，进程及文件操作按目标环境解析。macOS 需在安装后的应用中复核 GUI 环境的命令查找、签名、原生模块、退出和权限。打包成功不能替代实机回归。
