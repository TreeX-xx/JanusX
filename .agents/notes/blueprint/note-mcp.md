---
{
  "schema": "harness-note/2",
  "id": "974eb491-a926-4553-8a1d-500da5a25325",
  "kind": "idea",
  "lifecycle": "accepted",
  "created": "2026-10-09",
  "updated": "2026-12-09T07:10:43Z",
  "class": "architecture",
  "tags": ["note", "mcp", "onboarding", "blueprint"],
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "relations": [
    {"type": "related-to", "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/51526e9f-b473-4f21-aa81-c70dd8654531"},
    {"type": "related-to", "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/bd7fd0c6-48d1-4d1c-8c6b-b675d7e489bd"}
  ]
}
---

# 蓝图与 WorkflowX 的 Note 维护入口

## Intent

蓝图可单独安装，用于可视化项目里的 WorkflowX Note。外部终端和受管 Worker 也需要独立采用同一套工程要求与维护标准。两个插件通过磁盘上的项目原文共享结果，各自按发布版本安装。

## 当前实现与实际兼容性

- 单独安装蓝图即可浏览图谱、在 Janus 对话中读取项目原文、生成维护提案、预览文件差异并确认应用。蓝图原生服务维护已保存的审核建议和处理状态。[原生服务](../../../plugins/blueprint/src/main/service.ts) · [读写验收](../../../tests/unit/blueprint-native.test.ts)
- 蓝图设置提供 WorkflowX 入口。未安装时打开市场详情，已经安装但未启用时打开插件管理，已启用时进入 WorkflowX 自己的设置。查看蓝图或打开入口均不授予插件权限。[设置入口](../../../plugins/blueprint/src/ui/WorkflowXSettings.tsx)
- 单独安装 WorkflowX 即可在获准的工作区按工程标准维护原始 Note。MCP 提供规则、项目 Note 列表、分页原文、模块上下文、初始化和按源版本校验的事务写入。蓝图和 WorkflowX 使用相同的 `harness-note/2` 身份与格式。启用插件本身不会在项目创建文件。[市场设计与同步](../planning/workflowx-plugin.md) · [协议验收](../../../tests/unit/workflowx-note-mcp.test.ts)
- 0.9.13 配套的蓝图 1.0.12 直接移除了 `janusx-note`、旧启动文件和终端配置导入。旧版的客户端验收记录属于原服务，新的外部注册由 WorkflowX 设置管理。已手动登记旧命令的用户可在原客户端移除该条目。蓝图审核建议保存在插件自己的数据库中。[历史验收](../../../docs/validation/blueprint-refactor/clients.json)

## Open questions

蓝图与 WorkflowX 的官方签名安装包已在插件仓库公开，可在兼容宿主手动导入。签名市场目录的上架验收随桌面 0.9.13 公开后进行。[蓝图安装包](https://github.com/TreeX-xx/JanusX-Plugins/releases/tag/blueprint-v1.0.12) · [WorkflowX 安装包](https://github.com/TreeX-xx/JanusX-Plugins/releases/tag/workflowx-v0.1.0)
