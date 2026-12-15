---
{
  "schema": "harness-note/2",
  "id": "24617149-0dfb-498e-96a6-c0fe23ea90b3",
  "kind": "requirement",
  "lifecycle": "proposed",
  "created": "2026-10-04",
  "class": "feature",
  "tags": ["harness","agentX","janus","blueprint","onboarding"],
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/bd7fd0c6-48d1-4d1c-8c6b-b675d7e489bd"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/b69b7ec5-cbf6-4242-bd29-3b48703979c5"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/4f49c9ba-45cf-4fee-9f5b-343852512fc7"}
  ],
  "updated": "2026-12-08T16:49:24Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd"
}
---

# Janus 生态 Note 链路整体优化：共享能力、工作区蓝图与项目配置

## Expected behavior

Janus 复用 agentX 的通用工程与 Note 能力。蓝图按工作区展示文档，允许用户初始化空仓库或在已有项目起草 Note。外部工具的工作流由用户配置。

## Scope

范围包含共享能力、工作区切换与显式初始化。Janus 与蓝图遵循目标仓库的文档格式。

交付顺序：

1. [agentX 共享底座](../agentx-harness-inheritance.md)提供通用工具、MCP、脚本和 Note 服务。
2. [工作区切换与初始化生成](../workspaces/requirements/blueprint-empty-init.md)：工作区完整列表、逐工作区状态、初始化预览撤销及 Janus 起草入口。只依赖共享底座。
3. [WorkflowX 导入检测](../workspaces/requirements/workflowx-onboarding.md)已退役，原验收记录可查。

## Acceptance criteria

- [x] AC-1: 共享能力提供初始化接口，蓝图切换与初始化生成独立于启动和设置流程交付。
- [ ] AC-2: 空工作区 7 日内首 Note 率与起草提案采纳率可度量且 rising。
- [ ] AC-3: 三篇子 Note 的 AC 全部关闭，本 initiative 方可验收。
