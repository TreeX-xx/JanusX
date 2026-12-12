---
{
  "schema": "harness-note/2",
  "id": "bc9c2ca8-e036-48ec-a35e-667d694460ca",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-08",
  "updated": "2026-12-12T05:29:14.586Z",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "moduleState": "implemented",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"plugins/blueprint/src/main/service.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/main/notes/workspace-blueprint.ts",
      "role": "implementation"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"plugins/blueprint/src/ui/App.tsx","role":"implementation"}
  ]
}
---

# 蓝图工作区与初始化

## Responsibility

识别当前项目和实际工作树的 Note 接入状态。区分未接入、空工作区、读取失败与已有可浏览文档。

## Design

[工作区适配器](../../../../plugins/blueprint/src/main/notes/workspace-blueprint.ts)复用共享工作区服务。打开时先读状态，具备有效来源后再启用监听和加载。缺少接入时可预览初始化，用户确认后才写入。无效文档和扫描失败要展示诊断，不能当成空目录覆盖。

画布只投影当前实际根目录。切换项目或工作树后取消旧等待，重新读取该根的来源、分支和审核状态。跨仓声明可以留在原文中，不据此自动加载别的项目。工作区内的协作关系见[架构师工作区](architect-workspace-model.md)，空态与恢复见[初始化需求](requirements/blueprint-empty-init.md)。
