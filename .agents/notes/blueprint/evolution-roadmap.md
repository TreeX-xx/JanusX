---
{
  "schema": "harness-note/2",
  "id": "b0a0d944-7714-49c3-b748-e6183a31b1d8",
  "kind": "idea",
  "lifecycle": "proposed",
  "created": "2026-10-09",
  "updated": "2026-12-16T16:29:04.862Z",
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

1. **先验证单智能体日常工作。** 按[知识维护与 Skill 分工决策](project-knowledge-workflow.md)，从自然语言输入开始，验证主动探索、按成熟程度判断知识、阶段写入、工程实施与核验。首期不使用 Task 文件，也不复刻旧完整工作流。
2. **让用户在蓝图中看懂进度。** 改进模块、原文和代码之间的导航，从验收依据显示进展与缺口。按项目需要试验专属视图、里程碑和可选甘特图，见[首期用例与扩展验证](requirements/knowledge-to-delivery.md)。
3. **留待重新评估。** 多智能体协作另行设计，届时再决定交接形式。[项目时间旅行](project-time-travel.md)保留为远期想法。当前先保留重要变更的依据。

## 依赖与实施顺序

下一版先验证 JanusX 加载 WorkflowX 插件并接入 MCP，再验证蓝图和智能体能在同一获准工作树中相互读到最新变更。升级任一插件时，按[联动验收条件](requirements/knowledge-to-delivery.md)复核依赖可用性、版本兼容和异常恢复。

检查模型取证和写入前，核对仓库身份、文档格式和来源覆盖。没有可用模型时仍可阅读和定位结构问题。

## 工期与检查点

原工期估算已失效。插件版本和兼容范围由[发布配置](../../../plugins/blueprint/release.json)维护。

## 可独立交付的成果

当前发布的[蓝图插件](blueprint-official-plugin.md)与 [WorkflowX 插件](../plugins/workflowx-plugin.md)可以独立安装，权限和数据分别管理。下一版蓝图的功能依赖见[接入说明](note-mcp.md)。

## 待讨论清单

持续核对大型工作区的加载成本和真实模型审核质量。

## 后续实施的验证重点

复核工作树切换、来源版本冲突、并发修改和审核失败恢复。外部客户端按实际发现和调用工具的结果确认兼容性。

## Open questions

旧版客户端测试的适用范围见[历史基线](implementation-baseline.md)，现行外部入口见[接入说明](note-mcp.md)。
