---
{
  "schema": "harness-note/2",
  "id": "01c0836d-bd0f-46a3-8f8b-ae609b82dc34",
  "kind": "decision",
  "lifecycle": "accepted",
  "created": "2026-12-09",
  "updated": "2026-12-09T13:50:18Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/1aef97e6-77fe-4bae-af51-ff560a737282",
  "relations": [
    { "type": "related-to", "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/7359ef5b-8cbb-4e30-a727-9a4907ac5fa0" },
    { "type": "related-to", "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/974eb491-a926-4553-8a1d-500da5a25325" }
  ]
}
---

# WorkflowX 市场插件与上游版本同步

## Problem

未安装 WorkflowX 的项目也需要在普通聊天和 AI 终端里使用工程规则。SuperAgent 用户还需要单独决定后台 Worker 的默认工作方式。市场安装、运行时配置和上游更新分别由对应的所有者维护。

## Decision

首发归入 JanusX **0.9.13**。WorkflowX 原仓库继续维护 入口、角色约束、Skills、工程原则、Note 标准与实现，并从同一提交构建独立的 stdio MCP。JanusX 市场包 `official.workflowx` 首版为 **0.1.0**，锁定上游 MCP **1.1.0**。包内保存压缩产物、完整提交 SHA 和 SHA-256，构建时校验并解包，运行时使用已安装版本的规则和读写器。只提供工具调用的客户端可用 `workflowx_read` 的 `list` 参数查找资源。[上游实现](https://github.com/TreeX-xx/WorkFlowX) · [产物锁](../../../plugins/workflowx/upstream/workflowx-release.json)

| 使用入口 | 启用条件 | 行为 |
| --- | --- | --- |
| JanusX 普通项目聊天 | 已启用市场插件，工程回合可调用工具 | 连接 MCP，向模型提供工程规则及当前工作区获准的 Note 工具。纯聊天、只读分析、后台维护及 SuperAgent 主控沿用各自的工具限制。 |
| JanusX 内的 Codex 与 Claude Code | 市场插件已启用，当前有注册项目 | 按会话传入 CLI 参数。用户自己启动 CLI 时，可在插件设置中另行注册稳定入口。撤销和卸载只删除与登记记录一致的配置项。 |
| SuperAgent 的 Codex 与 Claude Worker | 项目可用该插件，且已打开「Worker 默认使用 WorkflowX」 | 新启动或重新启动的 Worker 按所选规则工作，可在派工的工作树中维护 Note。开关默认关闭，安装并启用插件后可打开。SuperAgent 设置与蓝图设置都按安装状态提供市场详情、插件管理或插件设置入口。派工、报告、原生审批和其他继承扩展的隔离继续由 Worker 宿主管理。已打开开关但服务不可用时，启动报告原因。 |
| 蓝图 | 可单独安装 | 原生 Janus 读取 Note 并支持维护提案、差异预览和确认应用。设置可打开 WorkflowX 市场详情或管理已安装的插件。 |

`workflowx_read` 提供工程规则、角色约束、模板和标准。`workflowx_note_list` 用于查找，`workflowx_note_read` 按页读取原文，`workflowx_note_context` 读取选中 Note 与所属模块。需要新建仓库时，`workflowx_note_init` 先返回预览，再按授权应用。`workflowx_note_write` 一次提交创建、更新、移动和删除，修改既有文件需要同一连接读到的源版本。宿主固定工作树并控制写权限，Worker 的 Task 文档只读。

清晰的工程实施任务默认走 `xdo`，普通 `xdo` 无需创建 Task。已有记录过时或产生长期决策时按 `noteX` 维护 Note。项目原有约定继续生效，本次明确指定的模式、只分析或跳过要求优先。`xdel` 和 `xflow` 由具备相应能力的宿主实际委派和评审。受管 Worker 的原生子代理权限仍由宿主控制。[会话配置](../../../src/main/plugins/session-mcp.ts) · [Worker 适配](../../../src/main/janus/superagent/workflow-mcp.ts)

已启用插件的普通 Codex 终端通过 CLI 读取本次启动生效的 MCP 名称。已登记相同启动器时复用其工具权限和超时设置。其他同名服务在本次会话中停用，插件使用空闲名称。Codex Worker 从原生线程的隔离配置中选择名称。Claude 终端使用会话参数，Claude Worker 使用独立的服务清单。上述选择不写入用户或项目配置。[Codex 会话适配](../../../src/main/plugins/codex-session-mcp.ts)

外部终端设置按客户端展示图标、登记状态及可用操作。写入携带读取时的配置版本，操作完成后重新读取状态。同名冲突和不可读配置仅提供状态说明与刷新。卸载时，运行中的独立 MCP 客户端须先退出。宿主按插件 ID 查找登记记录，当前版本移除 MCP 声明后仍会清理旧版本的登记。只有与登记一致的配置项会被删除；用户接管的同名项、无法解析的用户文件及项目 Notes 保留。已确认归属的配置无法写回时，宿主保留插件和登记记录供重试。[终端设置](../../../plugins/workflowx/settings.tsx) · [登记清理](../../../src/main/plugins/mcp-clients.ts)

### 版本同步与首发

1. 上游推送与 MCP 包版本一致的 `mcp-vX.Y.Z` 标签，CI 发布可执行文件、压缩包及提交与摘要元数据。配置 `JANUSX_SYNC_TOKEN` 后通知 JanusX。JanusX 也支持定时检查和手动指定标签。
2. JanusX 校验正式 Release、标签对应的提交以及下载内容。已经锁定的同版本发生变化时，校验失败。新版本通过签名包安装与协议测试后，CI 以独立 PR 提交上游锁、压缩包和市场插件版本更新。[同步工作流](../../../.github/workflows/sync-workflowx.yml)
3. 插件仓库可先归档为预发布版本。审核提交与构建输入均已固定，生产签名绑定独立插件仓库地址。兼容桌面版公开后再更新正式市场目录。以后自动上传新版本使用有发行仓库写权限的令牌，目录更新单独校验已发布的签名包。[发布入口](../../../.github/workflows/release-workflowx.yml) · [签名与目录发布](../../../.github/workflows/release-plugin.yml)

WorkflowX 0.1.0、SuperAgent 0.1.2 和蓝图 1.0.12 已在插件仓库公开，完整安装包通过匿名下载、内容摘要、生产签名以及 0.9.13 宿主兼容性验证。上游 MCP 1.1.0 的标签与上游 main 同指 `1e28193`。验收时目录序列为 `1796740585`，0.9.12 仍可安装 SuperAgent 0.1.1 和蓝图 1.0.11。[WorkflowX](https://github.com/TreeX-xx/JanusX-Plugins/releases/tag/workflowx-v0.1.0) · [SuperAgent](https://github.com/TreeX-xx/JanusX-Plugins/releases/tag/superagent-v0.1.2) · [蓝图](https://github.com/TreeX-xx/JanusX-Plugins/releases/tag/blueprint-v1.0.12) · [生产签名](https://github.com/TreeX-xx/JanusX/actions/runs/48248825213)

2026-12-09 上架前，公开稳定桌面版为 0.9.12，当时的签名目录含 7 项。本机 0.9.13 读取了同一份目录，在全新配置中开启本地开发模式后，经「开发者 → 添加本地插件 → 导入插件包」成功导入 WorkflowX 预发布包并进入待授权状态。[桌面发布](https://github.com/TreeX-xx/JanusX/releases/tag/v0.9.12) · [官方目录](https://treex-xx.github.io/JanusX/plugins/index.json)

正式市场已收录 WorkflowX 0.1.0，SuperAgent 0.1.3 替换 0.1.1。两个条目均要求 JanusX 0.9.13 至 1.0.0 之前的版本，支持 macOS arm64 和 Windows x64。0.9.12 的市场新装入口随替换关闭。本地构建的 0.9.13 与发行版读取同一签名目录。使用全新配置从 macOS arm64 DMG 启动后，已从市场安装两者，并验证插件启用状态、Worker 开关自动保存和设置跳转。[发布输入](https://github.com/TreeX-xx/JanusX/pull/20) · [WorkflowX 上架](https://github.com/TreeX-xx/JanusX/actions/runs/48281600975) · [SuperAgent 上架](https://github.com/TreeX-xx/JanusX/actions/runs/48282540381)

收录后，WorkflowX 在「工作与协作」下显示。桌面端按 `official.workflowx` 为市场列表、详情、权限审阅和已安装列表提供同一个图标。图标从左上圆点进入橙色判断菱形，一条路线直接完成，另一条先经过左下的处理步骤。两条箭头都指向带勾的终点。[图标](../../../src/renderer/src/assets/plugins/workflowx.svg) · [市场映射](../../../src/renderer/src/components/plugins/PluginIcon.tsx)

### 本地验收

- 在测试签名包中，工程客户端通过 MCP 创建仓库、读取源版本、更新原文；卸载后项目 Note 保留。单独安装蓝图的桌面测试从设置页进入 WorkflowX 市场，原生 Janus 的提案仍经预览、确认后写入。独立构建的蓝图包通过签名安装及重装验收。[原生蓝图](../../../tests/unit/blueprint-native.test.ts) · [完整桌面](../../../tests/e2e/blueprint-local.spec.ts)
- 在 macOS 隔离工作树，真实 Codex Worker 按源版本更新模块，读取模式只获得读取工具。真实 Claude Worker 读取原文索引，经 JanusX 显示的原生审批创建专题。两者均使用本地确定性模型服务。[Codex](../../../tests/unit/darwin-managed-codex.test.ts) · [Claude Code](../../../tests/unit/claude-worker-native.test.ts)
- 空目录中的 MCP 客户端读到 56 份入口、规则、模板和标准资源。测试签名包在全新配置中安装、启用、更新、回退和卸载。旧连接保留原规则，新连接读到新版内容。卸载后项目 Note 与用户已有的同名客户端配置保留。[签名包与生命周期回归](../../../tests/unit/workflowx-plugin.test.ts)
- 普通项目聊天通过真实 MCP 读取规则并执行受控文件修改。真实 Codex CLI 在无预装规则的仓库中修复代码并通过检查。在已有 WorkflowX 规则的仓库中，同一修复只执行一次，原有规则文件保持原样。两次机械修复均未生成 Note 或 Task。有写权限时原位更新已变更的决策，默认沙箱保护 Note 目录时报告权限限制。明确要求只分析并跳过时，工作树保持干净。[普通聊天回归](../../../tests/unit/llm/chat-turn-guard.test.ts)
- 在 macOS 上，两种原生 Worker 通过本地测试模型服务读取了 `xdo` 规则并提交报告。已有同名 HTTP 服务时，Codex 终端和 Worker 均接入了选中插件。Claude 终端完成修复，Worker 保留原生审批。Claude 守护进程明确拒收首条派工并报告仍在启动时，宿主等待后重试，等待上限为十秒。回执丢失时不会重发。另行使用 Claude 在线服务的验收遇到 HTTP 429。[Codex 终端和 Worker](../../../tests/unit/darwin-managed-codex.test.ts) · [Claude 终端和 Worker](../../../tests/unit/claude-worker-native.test.ts) · [派工回执回归](../../../tests/unit/claude-conversation.test.ts)
- 上游协议测试覆盖 `xdel` 和 `xflow` 规则读取。真实委派和独立评审未在本次 `xdo` 验收中运行。
- 上游版本同步的测试覆盖规则变更、移动标签、损坏产物和重复运行。上游正式附件与锁定版本逐字节一致。[同步回归](../../../tests/plugins/workflowx-sync.test.mjs)

## Alternatives considered

同步 Skills 到仓库适合希望把工程约定纳入版本控制的团队，但把它作为市场安装方式会给用户项目增加配置文件，也增加卸载成本。在 JanusX 再维护一份规则容易与上游产生版本偏差。在会话启动时拉取上游主分支，则无法仅凭已安装版本复现一次任务采用的规则。

## Consequences

现有清理已完成。提交 `3de3466a` 移除了普通 Worker 提示词中默认维护 Note 的要求，`9de49950` 移除了桌面专用的 WorkflowX 安装检测、聊天流程注入和内置执行入口。工作流规则由上游 MCP 提供。桌面端保留用户选择、稳定启动器和会话适配，默认 Worker 提示词不承担 Note 维护。[旧接入与历史读取](../blueprint/workflowx-v2-adoption.md)

蓝图 1.0.12 直接使用 WorkflowX 的市场安装入口。旧的蓝图 MCP 服务和专用启动器已移除。通用插件启动器校验已安装的 WorkflowX 签名包，`janus_worker` 继续提供派工内容和接收报告。用户以前自行登记的旧客户端配置可由本人移除。[蓝图与独立安装](../blueprint/note-mcp.md) · [项目工具验收](../../../tests/unit/workflowx-note-mcp.test.ts)
