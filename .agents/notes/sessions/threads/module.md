---
{
  "schema": "harness-note/2",
  "id": "0fc34aee-911c-44f3-b873-a1272d93631a",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-08",
  "updated": "2026-12-08T16:49:24Z",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/dc1aca7c-408f-406d-add4-ba78d556b662",
  "moduleState": "partial",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/harness/task-thread.ts",
      "role": "entry"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/janus/janusChatConversations.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/janus/useJanusChat.ts",
      "role": "implementation"
    }
  ]
}
---

# 项目对话与任务线程

## Responsibility

维护项目对话的身份与激活，并读取已有 Task 运行的本地线程和实施记录。任务状态及验收证据来自 Task 和回执。

## Design

项目会话按工作区与 viewRef 绑定。普通节点选择保留对话身份，详见[蓝图项目对话](../../blueprint/maintenance/tasks/blueprint-workspace-dialog.md)。Task 线程列表由本地运行与 thread.json 派生，打开已有历史不会创建线程。

## Related documents

[项目对话激活](project-conversation-controller.md)与[历史线程读取](thread-registry-activation.md)分别说明两类入口。[线程持久化记录](persistent-task-threads.md)保留原格式的背景。
