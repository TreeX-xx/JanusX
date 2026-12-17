---
id: terminal
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - src/main/terminal/manager.ts
  - src/main/ipc/terminal-handlers.ts
---
# 终端运行与外部 CLI

在已选运行环境中创建和管理 PTY，传递输入、输出、尺寸和退出状态。

## 进程和传输
<!-- weave: architecture id=structure -->

TerminalManager 管理启动参数、尺寸与输入输出。本地驱动使用 node-pty 或 ConPTY，WSL 和 SSH 通过目标侧 PTY 运行。断开传输、停止进程、关闭视图分别处理。
