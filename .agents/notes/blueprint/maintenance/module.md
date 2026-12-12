---
{
  "schema": "harness-note/2",
  "id": "a09981f4-1a94-42ce-9255-2e1127cfa37b",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-08",
  "updated": "2026-12-12T05:29:14.586Z",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "moduleState": "implemented",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"plugins/blueprint/src/ui/Maintenance.tsx","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/main/janus/maintenance/service.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/main/notes/maintenance-apply.ts",
      "role": "implementation"
    }
  ]
}
---

# 蓝图讨论与文件修改

## Responsibility

提供针对所选工作树的只读讨论、文件修改预览和确认写入。阅读、选中节点或聚焦范围都不会自动授予写入权限。

## Design

[维护界面](../../../../plugins/blueprint/src/ui/Maintenance.tsx)将选定范围交给[原生维护服务](../../../../plugins/blueprint/src/main/janus/maintenance/service.ts)。每次请求绑定项目和实际工作树。切换标签页或分支不能把旧请求重定向到新目录。

修改提案以文件差异呈现。继续讨论、替换提案或来源变化会使旧预览失效。[确认写入](../../../../plugins/blueprint/src/main/notes/maintenance-apply.ts)重新核对版本，通过共享事务提交。提交结果和后续画布刷新分别处理。普通维护没有通用撤销面板，详见[文件审批](blueprint-maintenance-approval-gap.md)。

从[审核](../review/module.md)发起的修复独立绑定报告、问题与原文版本，修复后的复核和可用的撤回遵循[建议处理规则](../review/suggestions/module.md)。
