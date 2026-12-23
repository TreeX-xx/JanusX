---
id: workbench-browser-tabs
role: decision
state: confirmed
inputs:
  - src/main/browser/devtools-runtime.ts
  - src/main/browser/control-broker.ts
  - tests/e2e/desktop-smoke.spec.ts
---
# 隔离浏览器标签与调试连接

每个标签使用独立视图，持久分区保存浏览器状态。工作台维护标签与可见区域，主进程管理原生视图的挂载、遮挡和销毁。

## 工具连接
<!-- weave: architecture id=bridge -->

主进程以 InMemoryTransport 连接内置 Chrome DevTools MCP。工具作用于选定的浏览器目标，无需另装 Chrome。关闭目标后清理对应会话。
