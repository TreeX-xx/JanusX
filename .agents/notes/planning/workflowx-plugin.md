---
{
  "schema": "harness-note/2",
  "id": "01c0836d-bd0f-46a3-8f8b-ae609b82dc34",
  "kind": "decision",
  "lifecycle": "draft",
  "created": "2026-12-09",
  "updated": "2026-12-09T02:21:16Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/1aef97e6-77fe-4bae-af51-ff560a737282",
  "relations": [
    { "type": "related-to", "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/7359ef5b-8cbb-4e30-a727-9a4907ac5fa0" },
    { "type": "related-to", "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/974eb491-a926-4553-8a1d-500da5a25325" }
  ]
}
---

# WorkflowX 市场插件与上游版本同步

## Problem

目标是让尚未安装 WorkflowX 的项目也能在普通项目聊天或 AI 终端中使用其工程规则，并让 SuperAgent 用户另行决定后台 Worker 的默认工作方式。市场插件、Worker 开关和跨仓自动发布均待实施。

## Decision

WorkflowX 原仓库维护流程规则、工程原则和 Note 模板，继续提供现有 Skills，并从同一版本构建可独立运行的 MCP 服务。服务在连接说明中给出默认路由，按需提供完整规则及其引用的模板。构建时可将 Markdown 转为包内 JSON 资源，让新项目直接从已安装的服务取得规则。[上游仓库](https://github.com/TreeX-xx/WorkFlowX)

JanusX 拟以 `official.workflowx` 发布签名市场包，在清单中通过 `native.mcp` 声明服务入口。用户可在 JanusX 的普通项目会话或其启动的 AI 终端中启用服务。自行启动终端的用户可选择向客户端注册一次稳定的入口。安装使用插件目录与所选注册项。工程任务按 `noteX` 在项目内维护值得留存的事实和决策，卸载时保留这些项目文档。[插件 MCP 契约](../../../packages/plugin-sdk/README.md)

SuperAgent 设置拟增加默认关闭的「Worker 默认使用 WorkflowX」。关闭时按原方式派工，仓库自身的约定仍由客户端读取。开启后只给新启动的 Worker 接入该服务，清晰的工程实施任务默认走 `xdo`，在派工范围内实施、自审、验证并按需维护 Note，普通 `xdo` 无需创建 Task。用户本次明确指定的模式或范围优先。只要求分析时只做分析，要求独立评审时由具备委派和评审能力的宿主安排。

### 上游发布和升级

1. WorkflowX 从固定提交发布带规则和模板的 MCP 产物。发布事件触发 JanusX 的版本更新 PR，记录上游版本、完整 Git 提交 SHA 和产物 SHA-256。市场插件使用自己的版本号，单独修复宿主适配时也可发版。
2. JanusX 校验产物和宿主兼容性，并在没有 WorkflowX 文件的工作区验证 MCP 能提供 `xdo` 和相关规则。通过后用现有流程签名 `.jxp`，发布到 `JanusX-Plugins` 并更新市场目录。首次接入需登记受信原生插件并打通终端与 Worker 的会话连接。[单插件发布流程](../../../.github/workflows/release-plugin.yml)
3. 用户升级后，新连接解析已安装的新版本，正在运行的 MCP 进程持有启动时的包直到退出。规则变更可以独立于兼容的桌面版本发布。

## Alternatives considered

同步 Skills 到仓库适合希望把工程约定纳入版本控制的团队，但把它作为市场安装方式会给用户项目增加配置文件，也增加卸载成本。在 JanusX 再维护一份规则容易与上游产生版本偏差。在会话启动时拉取上游主分支，则无法仅凭已安装版本复现一次任务采用的规则。

## Consequences

提交 `9de49950` 已移除桌面专用的 WorkflowX 安装检测、聊天流程注入和内置执行入口。当前桌面运行代码中未发现仍注册的 WorkflowX 专用 MCP 服务。拟议方案将工作流规则交给上游 MCP，宿主按用户选择把已启用插件的连接传给本次会话。[旧接入与历史读取](../blueprint/workflowx-v2-adoption.md)

蓝图的 `janusx-note` 为终端提供项目 Note 读写和已有审核建议，可在未安装 WorkflowX 时独立使用。通用插件 MCP 启动器负责校验并运行已安装的包，`janus_worker` 负责向受管 Worker 提供派工内容和接收执行报告。这些入口各有现用调用方。旧版终端注册的 `note-mcp` 启动文件仍指向蓝图服务。[蓝图 Note MCP](../blueprint/note-mcp.md) · [兼容启动入口](../../../src/main/plugins/note-mcp-launcher.ts)
