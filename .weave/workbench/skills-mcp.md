---
id: workbench-skills-mcp
role: decision
state: confirmed
inputs:
  - src/shared/local-integrations.ts
  - src/main/local-integrations/service.ts
  - src/main/local-integrations/project-policy.ts
  - src/main/ipc/local-integrations-handlers.ts
  - src/main/plugins/service.ts
  - src/main/agent/runtime/configured-mcp.ts
  - scripts/engine-directory-reads.mjs
  - src/main/llm/chat-orchestrator.ts
  - src/renderer/src/components/LocalIntegrationsPanel.tsx
  - src/renderer/src/components/LocalIntegrationsPanel.module.css
  - tests/unit/local-integrations.test.ts
  - tests/unit/plugin-skills.test.ts
  - tests/unit/mcp-catalog.test.ts
  - tests/e2e/local-integrations.spec.ts
---
# 本机 Skills 和 MCP 的管理范围

从项目入口打开设置时，默认展示该项目的 Janus 规则。全局资源库管理共享来源。写入前确认客户端、实际来源和目标作用域，避免改动其他项目。

## 项目规则
<!-- weave: decision id=project -->

2026-12-26，用户采纳 Kettu 分析中的项目选择，并要求 Skills 和 MCP 同时使用相同机制和交互。两类资源分别保存规则。默认继承全局，排除所选时新增资源沿用原授权，仅启用所选时新增资源默认关闭。开关始终表示项目是否允许使用。切换两种清单时保留当前可选资源的开关状态，恢复继承时清除例外。应用前展示项目、资源类型和变更项。

规则按工作区身份保存在本机应用数据中，按版本检查后原子写入。插件技能以插件和技能标识区分，Janus 用户级 MCP 以原始服务名识别。项目规则不能扩大原授权。项目视图中的 Janus MCP 通过全局来源入口维护，临时检测只表示该次握手结果。

## 管理交互

Skills 和 MCP 共用项目与客户端选择器。列表行展开来源和详情，右侧开关只改当前项目的草稿。规则菜单说明新增资源如何处理，批量操作仅影响筛选结果中可调整的项。待应用清单保留筛选后不可见的改动，支持逐项撤销或整批取消。

在列表中按 `/` 聚焦搜索，按上下方向键移动焦点，按 Enter 展开资源。Esc 依次收起详情和清除筛选，保留待应用的更改。

## 运行边界

Janus 对插件技能的发现与读取使用同一规则。配置在 `~/.janus/mcp.json` 的服务按项目过滤状态、搜索、按需连接、模型工具清单与调用。共享连接不会因另一个项目排除此服务而断开。使用 run-worktree 身份的工作树继承所属工作区规则。已经发送的上下文和已发出的调用不会被撤回。

Codex、Claude Code、Antigravity 和 OpenCode 自行扫描原生配置。设置页保留来源、继承、同名提示及原生文件维护。扫描结果无法证明会话已加载，项目开关也不约束这些外部进程。插件直接提供的会话工具继续按各自授权管理。
