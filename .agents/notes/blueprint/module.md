---
{
  "schema": "harness-note/2",
  "id": "f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-03",
  "class": "architecture",
  "tags": ["note","blueprint"],
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/notes/note-provider.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/main/blueprint/blueprint-composition.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/ui/Graph.tsx",
      "role": "implementation"
    }
  ],
  "interfaces": [
    {"name":"NoteReadSnapshot","direction":"provides"},
    {"name":"HarnessWorkspaceStatus","direction":"provides"}
  ],
  "relations": [
    {"type":"governed-by","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/47c7be36-5a48-4a27-aa86-d4f9dffb641c"}
  ],
  "updated": "2026-12-17T03:50:24.106Z",
  "moduleState": "partial"
}
---

# 工程 Note 与蓝图

## Responsibility

蓝图把当前工作树中的原始 Note 展示为模块、文件与关系。插件负责阅读、讨论、审核和文件预览。文档身份、索引及事务由共享 Note 服务提供。

## Design

[蓝图原生服务](../../../plugins/blueprint/src/main/service.ts)从宿主取得获准的项目上下文。[工作区接入](workspaces/module.md)选择实际根目录，[文档读取](documents/module.md)解析身份、内容与来源版本，[模块导航](navigation/module.md)据此生成画布和阅读区。布局、已读状态和审核建议保存在原文之外。

[维护对话](maintenance/module.md)区分只读讨论和确认写入。[审核与复核](review/module.md)负责取证和生成，[建议管理](review/suggestions/module.md)维护当前版本的意见。外部终端与 Worker 经 [WorkflowX](note-mcp.md)维护同一份项目原文。当前发布版允许单独安装蓝图并直接查看项目原文。

## 当前演进方向

[官方插件交付](blueprint-official-plugin.md)记录独立打包和兼容性。[工程文档与个人画像的边界](product-direction.md)说明为何项目知识随仓库维护，个人偏好由[画像插件](../knowledge/module.md)管理。

下一版蓝图优先交付可视化管理与直接交互，内部对话和审核流后置。[初始交互 Demo](../../../docs/assets/blueprint/preview.html) 沿用 JanusX 工作台风格，用示例文档演示从模块总览到关联聚焦、文档追溯的连续操作。蓝图依赖[脉络 MCP 插件](note-mcp.md)。脉络是 WorkflowX 的新产品名。

[资产整理与日常协作](project-knowledge-workflow.md)规定同一事实只维护一处，苏格拉底式协作和工程规范默认生效。[项目资产数据结构草案](asset-model.md)用主题、验收条件与证据说明如何组织原文。按[联合实施计划](evolution-roadmap.md)，先验证脉络能独立接续[一次真实工程变更](requirements/knowledge-to-delivery.md)，再让蓝图接入同一套项目资产。存量 Note 由项目负责人后续自行重整。

## Acceptance criteria

- [x] AC-1: 工程内容由共同 Note 来源读取，视图不维护第二份文档身份或关系真源。
- [x] AC-2: 文档呈现与 Task 执行、回执职责分别拥有明确入口。
