---
{
  "schema": "harness-note/2",
  "id": "974eb491-a926-4553-8a1d-500da5a25325",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-10-09",
  "updated": "2026-12-16T16:29:04.862Z",
  "class": "architecture",
  "tags": ["note","mcp","onboarding","blueprint"],
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/51526e9f-b473-4f21-aa81-c70dd8654531"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/bd7fd0c6-48d1-4d1c-8c6b-b675d7e489bd"}
  ]
}
---

# 蓝图与 WorkflowX 的 MCP 接入和依赖边界

## Intent

JanusX 通过 [WorkflowX 插件](../../../plugins/workflowx/manifest.json)的 `native.mcp` 入口加载 MCP，宿主按[会话配置](../../../src/main/plugins/session-mcp.ts)绑定项目与工具权限。蓝图和智能体围绕同一工作树中的 Note 协作。

### 下一版的依赖边界

根据[共同设计决策](project-knowledge-workflow.md)，蓝图依赖 WorkflowX。插件可以分别打包发布，开发和升级时需要联合验证。判断依赖是否可用时，要区分插件已安装、已启用、MCP 可调用以及当前项目获准读写。仅能打开设置页或看到本地文件不足以证明知识维护可用。具体验收见[首期需求](requirements/knowledge-to-delivery.md)。

## 当前实现与实际兼容性

- 单独安装蓝图即可浏览图谱、在 Janus 对话中读取项目原文、生成维护提案、预览文件差异并确认应用。蓝图原生服务维护已保存的审核建议和处理状态。[原生服务](../../../plugins/blueprint/src/main/service.ts) · [读写验收](../../../tests/unit/blueprint-native.test.ts)
- 蓝图设置提供 WorkflowX 入口。未安装时打开市场详情，已经安装但未启用时打开插件管理，已启用时进入 WorkflowX 自己的设置。查看蓝图或打开入口均不授予插件权限。[设置入口](../../../plugins/blueprint/src/ui/WorkflowXSettings.tsx)
- 单独安装 WorkflowX 即可在获准的工作区按工程标准维护原始 Note。MCP 提供规则、项目 Note 列表、分页原文、模块上下文、初始化和按源版本校验的事务写入。蓝图和 WorkflowX 使用相同的 `harness-note/2` 身份与格式。启用插件本身不会在项目创建文件。[市场设计与同步](../plugins/workflowx-plugin.md) · [协议验收](../../../tests/unit/workflowx-note-mcp.test.ts)
- 0.9.13 配套的蓝图 1.0.12 直接移除了 `janusx-note`、旧启动文件和终端配置导入。旧版的客户端验收记录属于原服务，新的外部注册由 WorkflowX 设置管理。已手动登记旧命令的用户可在原客户端移除该条目。蓝图审核建议保存在插件自己的数据库中。[历史验收](../../../docs/validation/blueprint-refactor/clients.json)

## Open questions

下一版仍需确定安装阶段如何处理缺失的 WorkflowX，以及 MCP 暂不可用时是否允许只读查看已有 Note。即使保留只读浏览，也需要明确提示哪些操作不可用。

外部客户端的注册、权限和真实读写要按各版本分别验证。蓝图不再分发独立的 janusx-note 服务。发布范围见[蓝图清单](../../../plugins/blueprint/manifest.json)和 [WorkflowX 清单](../../../plugins/workflowx/manifest.json)。
