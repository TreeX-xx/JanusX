---
{
  "schema": "harness-note/2",
  "id": "dc1aca7c-408f-406d-add4-ba78d556b662",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-09-26",
  "class": "architecture",
  "tags": ["session","workspace","worktree"],
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/sessions/session-registry.ts",
      "symbol": "AgentSessionRegistry",
      "role": "entry"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/ipc/session-handlers.ts","role":"implementation"}
  ],
  "interfaces": [{"name":"AgentSessionRegistry","direction":"provides"}],
  "relations": [],
  "updated": "2026-12-12T05:27:54.851Z",
  "moduleState": "partial"
}
---

# 会话历史与续接

## Responsibility

维护工作区中的会话身份、终端绑定、对话记录与历史恢复。工作区和工作树提供目录，终端负责运行进程。

## Design

[会话注册表](../../../src/main/sessions/session-registry.ts)把终端实例与稳定会话关联，原生线程 ID 和转录位置用于识别提供方的历史。同目录下可以同时有多个会话，不能据此互换记录。关闭终端后，历史仍可独立浏览。

[会话记录](records/module.md)负责外部发现、正文、最近会话、归档和续接。[项目与 Task 线程](threads/module.md)管理 Janus 对话绑定和既有运行历史。切换[工作树](../workspace/worktrees/module.md)只改变当前操作范围。

续接原生会话、把上下文交给新会话、还原文件是不同操作。[文件检查点已退役](checkpoints/module.md)。查看回合改动不会创建可恢复的快照。

## Acceptance criteria

以下保留 2026-09-26 文档整理的验收原文与勾选状态，供旧 Task 引用；其中篇数是当时快照，不是当前模块大小，新增工作也不强制改写历史 parent。

- [x] AC-1: 本域 38 篇直接子全部携带有效 parent，会话十八连发可按四组检索。
- [ ] AC-2: 中文旧根 a361448b 仅作前身附录，真源以 c23ebb35 为准，不三足分立。
- [ ] AC-3: hover-reveal 与 actions-menu 保留一显一隐决策对立，不合并。
