---
id: terminal
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - src/main/terminal/manager.ts
  - src/main/ipc/terminal-handlers.ts
  - src/shared/ipc/terminal.ts
  - src/preload/index.ts
  - src/renderer/src/components/CLITerminal.tsx
  - tests/unit/terminal-ipc-contract.test.ts
---
# 终端运行与外部 CLI

在已选运行环境中创建和管理 PTY，传递输入、输出、尺寸和退出状态。

## 进程和传输
<!-- weave: architecture id=structure -->

TerminalManager 管理启动参数、尺寸与输入输出。本地驱动使用 node-pty 或 ConPTY，WSL 和 SSH 通过目标侧 PTY 运行。断开传输、停止进程、关闭视图分别处理。

终端输出、对话快照和用量更新在预加载层按 `terminalId` 分发。各窗格只接收所属终端的事件，省去向其他窗格复制数据的开销。不指定终端的订阅仍接收全部事件，最后一个订阅取消时移除对应的 IPC 监听器。
