---
{
  "schema": "harness-note/2",
  "id": "35d88be6-50e5-466b-9514-9ecd7ac8ba7e",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-08",
  "updated": "2026-12-12T05:27:54.851Z",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/6a56c301-3126-4dcc-80b6-cef918641f90",
  "moduleState": "implemented",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/91dac1f7-1814-400f-802e-5229ff6b0228"}
  ],
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/git/worktrees.ts","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/ipc/worktree-handlers.ts","role":"implementation"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/features/workspace/actions.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/stores/worktree.ts",
      "role": "implementation"
    }
  ]
}
---

# Git 工作树与作用目录

## Responsibility

在同一个已登记项目下发现、创建、选择、合并和删除工作树，使并行任务可以使用各自的目录与分支。

## Design

[Git 工作树服务](../../../../src/main/git/worktrees.ts)读取 Git 登记信息，按目标平台归一化目录。[选择状态](../../../../src/renderer/src/stores/worktree.ts)决定文件树、终端启动和运行配置使用的目录。选择变化不重写已启动终端的工作目录。

手动创建、删除、Ship 合并和推送分别触发。SuperAgent 隔离环境显式指定提交、路径与分支，删除工作树时可保留分支。受控操作由[Git 检查](../../../../src/main/git/controlled-worktree.ts)和[工作环境审批](../../agent/superagent/superagent-environments.md)共同约束。

## Related documents

[创建、删除与合并](worktree-create-delete.md) · [侧栏和文件树范围](worktree-sidebar-scoping.md) · [路径归一化](worktree-path-avatar.md)
