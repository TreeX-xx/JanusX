---
id: sessions
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - src/main/sessions/session-registry.ts
  - src/main/ipc/session-handlers.ts
  - src/renderer/src/components/SidebarRecentSessions.tsx
  - src/renderer/src/stores/recent-sessions.ts
  - tests/unit/agent-session-registry.test.ts
  - tests/e2e/recent-sessions.spec.ts
---
# 会话历史与续接

维护工作区中的会话身份、终端绑定、对话记录与历史恢复。

## 会话身份
<!-- weave: architecture id=structure -->

注册表把终端实例和稳定会话关联。原生线程 ID 与转录位置用于识别历史，同一目录允许多个独立会话。关闭终端后仍可读历史。续接会话不会恢复文件检查点。

「最近会话」按恢复来源和原生线程身份合并同一对话的入口，优先打开运行中的终端，关闭后指向最后一次恢复的记录。固定与访问顺序随入口保留。独立会话、分支和转录路径冲突的记录分开展示。完整历史保留每次恢复的记录和各自的检查点。
