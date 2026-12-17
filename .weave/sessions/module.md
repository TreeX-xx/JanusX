---
id: sessions
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - src/main/sessions/session-registry.ts
  - src/main/ipc/session-handlers.ts
---
# 会话历史与续接

维护工作区中的会话身份、终端绑定、对话记录与历史恢复。

## 会话身份
<!-- weave: architecture id=structure -->

注册表把终端实例和稳定会话关联。原生线程 ID 与转录位置用于识别历史，同一目录允许多个独立会话。关闭终端后仍可读历史。续接会话不会恢复文件检查点。
