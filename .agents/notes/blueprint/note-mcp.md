---
{
  "schema": "harness-note/2",
  "id": "974eb491-a926-4553-8a1d-500da5a25325",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-10-09",
  "updated": "2026-12-16T17:12:35.293Z",
  "class": "architecture",
  "tags": ["note","mcp","onboarding","blueprint"],
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/51526e9f-b473-4f21-aa81-c70dd8654531"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/bd7fd0c6-48d1-4d1c-8c6b-b675d7e489bd"}
  ]
}
---

# 蓝图与脉络的 MCP 接入和依赖边界

## Intent

JanusX 通过 [WorkflowX 插件](../../../plugins/workflowx/manifest.json)的 `native.mcp` 入口加载 MCP，宿主按[会话配置](../../../src/main/plugins/session-mcp.ts)绑定项目与工具权限。蓝图和智能体围绕同一工作树中的 Note 协作。

### 下一版的依赖边界

根据[共同设计决策](project-knowledge-workflow.md)，下一版 WorkflowX 对外称为脉络。蓝图依赖脉络，脉络可单独用于项目会话。插件可以分别打包发布，开发和升级时需要联合验证。判断依赖是否可用时，要区分插件已安装、已启用、MCP 可调用以及当前项目获准读写。仅能打开设置页或看到本地文件不足以证明知识维护可用。具体验收见[首期需求](requirements/knowledge-to-delivery.md)。

### 日常协作的接入方式

按[已确认的分工](project-knowledge-workflow.md)，下一版将常驻规则、按需读取的 Skill 和 Note 工具随同一个 MCP 插件交付。用户只需启用脉络。规则由上游统一维护，各客户端的实际覆盖范围待联调验证。

| 内容 | 何时使用 | 责任边界 |
| --- | --- | --- |
| 简短的会话规则 | 启用脉络的项目会话从第一轮起可见，恢复和压缩后检查仍然生效 | 讨论时主动质疑、建议和追问关键取舍。开发时默认遵循工程规范，最小改动、复用、自检和据实验证无需另行触发。持续判断知识是否需要更新 |
| 详细 Skill | 深入讨论时读取 `socratesX`，实施与自检时按需查阅 `engineeringX` 全文 | 复用 `workflowx_read`。基础要求不依赖模型先选中某个工具。工程摘要与上游规范保持一致 |
| 项目工具 | 需要事实时定位原文，结论成立且达到既定保存条件时再提交 | 宿主与服务校验工作树、权限和版本。只讨论时可以深入分析，禁止写入。读取 Skill 不授予写权限 |

JanusX 可通过已有的会话入口传入短规则。对外部客户端分别验证说明是否进入模型上下文。若客户端只暴露工具，可通过其支持且已获授权的受管入口加载同源摘要，保留用户配置，避免重复注入。无法提供入口时只承诺工具可用，不承诺自动触发。插件停用后不再附加规则。能力验证见[实施计划阶段 2](evolution-roadmap.md)。

可对照 [MCP 工具调用模型](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) 和 [Agent Skills 按需加载机制](https://agentskills.io/home)理解两者的分工。

## 当前实现与实际兼容性

- 已在本地校验[锁定的 MCP 1.1.0](../../../plugins/workflowx/upstream/workflowx-release.json)产物并直接读取规则。`workflowx_read` 省略参数时与 `xdo` 返回相同内容，包含 orchestrateX、engineeringX、noteX 和 proseX。单独读取 `skills/socratesX/SKILL.md` 成功，原规则明确排除 xdo、xdel 自动加载。当前默认说明未包含这项日常协作要求。
- [项目聊天](../../../src/main/llm/chat-orchestrator.ts)在符合条件的项目回合里将[连接返回的说明](../../../src/main/plugins/workflow-chat.ts)加入上下文，工具和写权限另行控制。[终端配置](../../../src/main/plugins/session-mcp.ts)提供 MCP 启动参数。成功连接只能证明接入可用，日常表现仍需分别实测。
- 单独安装蓝图即可浏览图谱、在 Janus 对话中读取项目原文、生成维护提案、预览文件差异并确认应用。蓝图原生服务维护已保存的审核建议和处理状态。[原生服务](../../../plugins/blueprint/src/main/service.ts) · [读写验收](../../../tests/unit/blueprint-native.test.ts)
- 蓝图设置提供 WorkflowX 入口。未安装时打开市场详情，已经安装但未启用时打开插件管理，已启用时进入 WorkflowX 自己的设置。查看蓝图或打开入口均不授予插件权限。[设置入口](../../../plugins/blueprint/src/ui/WorkflowXSettings.tsx)
- 单独安装 WorkflowX 即可在获准的工作区按工程标准维护原始 Note。MCP 提供规则、项目 Note 列表、分页原文、模块上下文、初始化和按源版本校验的事务写入。蓝图和 WorkflowX 使用相同的 `harness-note/2` 身份与格式。启用插件本身不会在项目创建文件。[市场设计与同步](../plugins/workflowx-plugin.md) · [协议验收](../../../tests/unit/workflowx-note-mcp.test.ts)
- 0.9.13 配套的蓝图 1.0.12 直接移除了 `janusx-note`、旧启动文件和终端配置导入。旧版的客户端验收记录属于原服务，新的外部注册由 WorkflowX 设置管理。已手动登记旧命令的用户可在原客户端移除该条目。蓝图审核建议保存在插件自己的数据库中。[历史验收](../../../docs/validation/blueprint-refactor/clients.json)

## Open questions

需要在 JanusX、Codex 和 Claude Code 分别核对三个问题。首次对话、恢复会话和压缩上下文后，基础规则是否仍可见且没有重复？模型能否对关键分歧主动追问，同时直接处理已明确的改动？移除旧指令入口后，工程规范是否仍能约束实际差异、测试选择和结果说明？按[验收用例](requirements/knowledge-to-delivery.md)分别检查规则送达与实际行为。

下一版仍需确定安装阶段如何处理缺失的脉络插件，以及 MCP 暂不可用时是否允许只读查看已有 Note。即使保留只读浏览，也需要明确提示哪些操作不可用。

外部客户端的注册、权限和真实读写要按各版本分别验证。蓝图不再分发独立的 janusx-note 服务。发布范围见[蓝图清单](../../../plugins/blueprint/manifest.json)和 [WorkflowX 清单](../../../plugins/workflowx/manifest.json)。
