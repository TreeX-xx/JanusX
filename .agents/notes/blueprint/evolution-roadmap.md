---
{
  "schema": "harness-note/2",
  "id": "b0a0d944-7714-49c3-b748-e6183a31b1d8",
  "kind": "idea",
  "lifecycle": "proposed",
  "created": "2026-10-09",
  "updated": "2026-12-16T16:06:46.084Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "tags": ["blueprint","planning","review","mcp","personal-memory"],
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/51526e9f-b473-4f21-aa81-c70dd8654531"}
  ]
}
---

# 蓝图交付范围与后续验证

## Intent

区分已独立交付的蓝图能力与仍需在真实环境验证的场景。

## 已确认的最新交付规则

官方蓝图提供阅读、导航、讨论、审核和确认修改。WorkflowX 独立提供工程规范与 Note MCP。两者通过工作树中的原文协作。

## 排期原则与当前进度

插件安装、授权、来源读取、模型调用和实际写入分别验证。早期将独立 MCP 与蓝图打成同一包的安排已经结束。

## 阶段安排

[工作区接入](workspaces/module.md)确定来源，[模块导航](navigation/module.md)展示结构，[审核服务](review/module.md)发布版本化建议，[维护对话](maintenance/module.md)处理获准变更。

### 后续方向（尚未交付）

按[项目知识维护决策](project-knowledge-workflow.md)，先验证单个 Agent 从资料、需求到实现与验收的完整过程，改进蓝图中的文档导航。接着按项目需要试验专属视图、里程碑和可选甘特图，具体用例见[首期需求与扩展验证](requirements/knowledge-to-delivery.md)。新增多智能体编排与自动分发后置。

[项目时间旅行](project-time-travel.md)留作远期想法。近期优先让重要变更有依据可查，不要求用户先建立完整的历史快照。

## 依赖与实施顺序

优先确认仓库身份、文档格式和来源覆盖，再检查模型取证和写入。没有可用模型时仍可阅读和定位结构问题。

## 工期与检查点

原工期估算已失效。插件版本和兼容范围由[发布配置](../../../plugins/blueprint/release.json)维护。

## 可独立交付的成果

[蓝图插件](blueprint-official-plugin.md)与 [WorkflowX 插件](../plugins/workflowx-plugin.md)可以独立安装，权限和数据分别管理。

## 待讨论清单

持续核对大型工作区的加载成本和真实模型审核质量。

## 后续实施的验证重点

复核工作树切换、来源版本冲突、并发修改和审核失败恢复。外部客户端按实际发现和调用工具的结果确认兼容性。

## Open questions

旧版客户端测试的适用范围见[历史基线](implementation-baseline.md)，现行外部入口见[接入说明](note-mcp.md)。
