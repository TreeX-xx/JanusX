---
{
  "schema": "harness-note/2",
  "id": "17bbe20e-f05c-470c-aee1-3f92a86369ab",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-08",
  "updated": "2026-12-12T05:29:14.586Z",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "moduleState": "implemented",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/renderer/src/lib/workspace-pane.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/main/notes/note-to-blueprint.ts",
      "role": "entry"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/ui/graph/architecture-view.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/ui/graph/module-browsing.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/ui/Graph.tsx",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/ui/BlueprintAdaptiveEdge.tsx",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/ui/graph/edge-label-position.ts",
      "role": "implementation"
    }
  ]
}
---

# 模块投影与导航

## Responsibility

把项目文档投影为可逐层浏览的职责树。管理画布、阅读区、搜索、关注、视口和返回位置。

## Design

[模块视图](../../../../plugins/blueprint/src/ui/graph/module-browsing.ts)从项目入口开始，按 parent 展示直接子模块，按 module 收集直属文件。普通分组目录不创建节点，需求、决策和 Task 也不会自动升为模块。模块状态与审核结果分别展示。

[画布](../../../../plugins/blueprint/src/ui/Graph.tsx)单击预览，双击进入，保留当前父节点与返回路径。搜索和关注可以定位到所属模块与正文。文件内容变化时，按[阅读版本](note-updates-and-suggestion-navigation.md)刷新，旧视图不能确认新版本已读。

项目行和工具箱共用蓝图工具入口。切换工作树时按[工作区规则](../workspaces/module.md)重载来源。布局和视口仅影响本机显示，结构调整必须修改原始 Note。
