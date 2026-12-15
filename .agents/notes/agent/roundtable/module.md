---
{
  "schema": "harness-note/2",
  "id": "86bae710-b089-47eb-a188-69098bcdf038",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:26.364Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/95ec5f71-33e3-4f71-aa05-d3e725c33b10",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"plugins/roundtable/manifest.json","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/roundtable/src/workflow.json",
      "role": "implementation"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/roundtable/service.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/roundtable/scheduler.ts","role":"implementation"}
  ]
}
---

# 圆桌讨论与会议纪要

## Responsibility

由 Janus 主持多席位讨论。用户选择议题与可供只读取证的工作区，按轮次查看提案、质疑、采纳依据和会议纪要。

## Design

[插件清单](../../../../plugins/roundtable/manifest.json)声明圆桌能力和工作区读取权限，[工作流](../../../../plugins/roundtable/src/workflow.json)定义席位与阶段。宿主的[会议服务](../../../../src/main/roundtable/service.ts)和[调度器](../../../../src/main/roundtable/scheduler.ts)管理执行、发言顺序和历史。界面从 [Island](../../workbench/island/module.md)进入，可回到已有会议。

同一份纪要随讨论修订，读者可回到采纳依据。会议记录和纪要不授予仓库写入或 Task 执行权限。[插件边界](roundtable-plugin.md)说明现行职责，[界面设计](ideas/roundtable-discussion-mode.md)说明阅读和导出流程。
