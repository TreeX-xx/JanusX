---
{
  "schema": "harness-note/2",
  "id": "768c96a0-e69a-483d-a908-9d701ceaf66c",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:28.721Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/main/blueprint/review/git-scheduler.ts",
      "role": "entry"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/main/blueprint/review/service.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/main/blueprint/review/note-repair.ts",
      "role": "implementation"
    }
  ]
}
---

# Note 审核与复核

## Responsibility

按工作树、分支及原文版本审核 Note。审核服务生成有依据的发现，建议服务维护当前结果。讨论、审核和写入各自有独立触发条件。

## Design

[Git 调度](../../../../plugins/blueprint/src/main/blueprint/review/git-scheduler.ts)选择审核时机，[审核服务](../../../../plugins/blueprint/src/main/blueprint/review/service.ts)组织文档、代码依据和模型调用。[建议管理](suggestions/module.md)核对来源、发布结果并处理失效。模型失败、覆盖不足和完整审核零项结果必须区分。

用户选定问题后，[定向修复](../../../../plugins/blueprint/src/main/blueprint/review/note-repair.ts)绑定目标和版本。确认写入后等待复审，旧建议不能直接视为新版本结论。通用文件修改见[维护对话](../maintenance/module.md)，审核设计与证据条件见[内容审核](note-content-review.md)。
