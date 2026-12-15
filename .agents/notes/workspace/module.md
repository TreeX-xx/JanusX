---
{
  "schema": "harness-note/2",
  "id": "6a56c301-3126-4dcc-80b6-cef918641f90",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:26.364Z",
  "moduleState": "partial",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/workspace/runtime.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/workspace/backend-entry.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/storage/workspace-state.ts",
      "role": "implementation"
    }
  ]
}
---

# 工作区、运行环境与项目

## Responsibility

管理已登记的项目目录、Local／WSL／SSH 目标和当前工作树，给终端、文件、Git、会话与 Note 提供一致的操作范围。

## Design

[运行时](../../../src/main/workspace/runtime.ts)按工作区来源解析目标，远端通过[后端入口](../../../src/main/workspace/backend-entry.ts)在目标环境执行文件、进程和会话操作。导入、连接和恢复的限制见[工作区接入](workspace-runtime-import.md)。远端凭据、CLI 安装和历史记录要分别核对。

[工作树](worktrees/module.md)决定当前操作目录。[项目运行](projects/module.md)在选定目录解析并启动配置。切换目录时，已启动的终端仍绑定原目标，恢复会话由[会话记录](../sessions/records/module.md)校验身份和可用性。

[私有状态](workspace-state-storage.md)由[存储服务](../../../src/main/storage/workspace-state.ts)按工作区身份管理，独立于项目中可随 Git 协作的原始 Note。移除关联、迁移旧数据和清理过期副本有不同的条件。
