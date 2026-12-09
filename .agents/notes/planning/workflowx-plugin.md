---
{
  "schema": "harness-note/2",
  "id": "01c0836d-bd0f-46a3-8f8b-ae609b82dc34",
  "kind": "decision",
  "lifecycle": "draft",
  "created": "2026-12-09",
  "updated": "2026-12-09T02:32:01Z",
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

### 首版实施计划

| 阶段 | 负责位置 | 交付物与通过条件 |
| --- | --- | --- |
| 1. 独立 MCP | WorkflowX 原仓库 | 从同一提交构建现有 Skills 和本地 stdio MCP。随服务打包 `xdo`、`engineeringX`、`noteX` 及其引用的写作规则、模板和格式定义。在干净工作区关闭 JanusX 后启动服务，客户端能读取默认模式及全部必要引用。 |
| 2. 可安装的市场包 | JanusX 插件平台与 `plugins/workflowx/` | 新增市场清单、受信原生插件登记、兼容版本和上游产物锁定信息。先用测试签名构建自包含的 `.jxp`。在全新用户配置中验证安装、启用、从稳定入口启动、停用和卸载。仅安装插件时项目文件无变化。 |
| 3. 普通聊天与终端 | JanusX 项目聊天和终端启动器 | 把用户选择的 MCP 连接和服务说明传给当前会话，让 Agent 能按需读取包内规则。JanusX 启动的 Codex、Claude 使用本次会话的配置。自行启动 CLI 的用户可选择一次性注册稳定入口。验收普通聊天和两种终端在未启用 SuperAgent 时的实际工程任务。 |
| 4. SuperAgent Worker | SuperAgent 设置、受管 Worker 启动器 | 实现默认关闭的开关。Codex 的启动适配随 JanusX 锁定的引擎包交付，Claude 使用桌面侧的独立 MCP 清单。只把用户选中的插件接给新 Worker，沿用原有的派工、报告和工作区权限。分开验证两种 Worker 的开启、关闭、显式覆盖及插件缺失或连接失败时的状态。[Codex 启动适配](../../../src/main/janus/superagent/worker-launch.ts) · [Claude 启动适配](../../../src/main/janus/superagent/claude-worker.ts) |
| 5. 上游版本同步 | WorkflowX 发布流程与 JanusX 插件 CI | 上游正式 Release 触发 JanusX 的更新 PR，固定上游版本、完整 Git 提交 SHA 和产物 SHA-256。市场插件独立编号。CI 校验摘要、宿主兼容性，并在干净工作区运行 MCP 和规则读取测试。用一次上游规则变更验证市场候选包确实取得新内容。 |
| 6. 首次上架 | JanusX 桌面与插件发布 | 在兼容宿主完成下列端到端验收，再发布支持该插件的桌面版本。复用单插件签名流程，将正式 `.jxp` 发布到 `JanusX-Plugins`，校验公开附件并更新市场目录。此后兼容的规则更新可单独发布插件。[单插件发布流程](../../../.github/workflows/release-plugin.yml) |

阶段 1、2 先打通从上游产物到本地安装的路径。阶段 3、4 可并行开发，阶段 5 可同时接入候选版本。公开上架前，普通入口、Worker 和版本升级都应有实际运行结果。

### 首发验收场景

- **没有预装 WorkflowX 的项目。** 从普通聊天、Codex 和 Claude 各发起一次不带前缀的修复请求，检查实际修改和测试结果。机械修改无需生成 Note 或 Task，再用一项改变已有设计事实的任务验证 Agent 原位更新对应 Note。对尚无 Note 的项目，只有确有长期内容要记录时才建立必要文档。
- **Worker 开关和用户指令。** 在两种 Worker 上分别验证开关只影响新启动的 Worker。开启时普通实施按 `xdo` 执行，关闭时由项目原有约定决定。本次明确要求只分析或跳过 WorkflowX 时遵从该要求。显式请求 `xdel` 时验证一次真实委派，请求 `xflow` 时还需验证独立评审。宿主能力不足或插件未连接时，界面应如实显示本次可用的流程。
- **已有项目约定。** 在已配置 WorkflowX 的仓库里检查同一派工只执行一次，安装、启用和升级不覆盖已有 `AGENTS.md`、`CLAUDE.md` 或客户端自有配置。外部终端登记和撤销只操作用户选择且归插件所有的注册项。
- **跨版本和卸载。** 用两个有可辨识规则差异的版本验证用户升级后新连接读取新版，已连接的 MCP 进程按旧版完成。再验证回退和关闭客户端后的卸载，检查工作区 Note 仍可读取，蓝图 Note MCP 与 Worker 的派工和报告仍可独立使用。[MCP 版本保留与回退测试](../../../tests/unit/plugin-mcp-launcher.test.ts)

## Alternatives considered

同步 Skills 到仓库适合希望把工程约定纳入版本控制的团队，但把它作为市场安装方式会给用户项目增加配置文件，也增加卸载成本。在 JanusX 再维护一份规则容易与上游产生版本偏差。在会话启动时拉取上游主分支，则无法仅凭已安装版本复现一次任务采用的规则。

## Consequences

现有清理已完成。提交 `3de3466a` 移除了普通 Worker 提示词中默认维护 Note 的要求，`9de49950` 移除了桌面专用的 WorkflowX 安装检测、聊天流程注入和内置执行入口。当前桌面运行代码中未发现仍注册的 WorkflowX 专用 MCP 服务。拟议方案将工作流规则交给上游 MCP，宿主按用户选择把已启用插件的连接传给本次会话。[旧接入与历史读取](../blueprint/workflowx-v2-adoption.md)

蓝图的 `janusx-note` 为终端提供项目 Note 读写和已有审核建议，可在未安装 WorkflowX 时独立使用。通用插件 MCP 启动器负责校验并运行已安装的包，`janus_worker` 负责向受管 Worker 提供派工内容和接收执行报告。这些入口各有现用调用方。旧版终端注册的 `note-mcp` 启动文件仍指向蓝图服务。[蓝图 Note MCP](../blueprint/note-mcp.md) · [兼容启动入口](../../../src/main/plugins/note-mcp-launcher.ts)
