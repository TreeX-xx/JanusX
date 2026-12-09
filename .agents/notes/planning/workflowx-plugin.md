---
{
  "schema": "harness-note/2",
  "id": "01c0836d-bd0f-46a3-8f8b-ae609b82dc34",
  "kind": "decision",
  "lifecycle": "accepted",
  "created": "2026-12-09",
  "updated": "2026-12-09T03:36:32Z",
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

首发归入 JanusX **0.9.13**。WorkflowX 原仓库继续维护 Skills、工程原则和 Note 模板，并从同一提交构建独立的 stdio MCP。JanusX 市场包 `official.workflowx` 首版为 **0.1.0**，锁定上游 MCP **1.0.0**。包内保存压缩产物、完整提交 SHA 和 SHA-256，构建时校验并解包，运行时读取已安装版本的规则。只提供工具调用的客户端可用 `workflowx_read` 的 `list` 参数查找资源。[上游实现](https://github.com/TreeX-xx/WorkFlowX) · [产物锁](../../../plugins/workflowx/upstream/workflowx-release.json)

| 使用入口 | 启用条件 | 行为 |
| --- | --- | --- |
| JanusX 普通项目聊天 | 已启用市场插件，工程回合可调用工具 | 连接 MCP，向模型提供服务说明和规则读取工具。纯聊天、只读分析、后台维护及 SuperAgent 主控沿用各自的工具限制。 |
| JanusX 内的 Codex 与 Claude Code | 市场插件已启用，当前有注册项目 | 按会话传入 CLI 参数。用户自己启动 CLI 时，可在插件设置中另行注册稳定入口。撤销和卸载只删除与登记记录一致的配置项。 |
| SuperAgent 的 Codex 与 Claude Worker | 项目可用该插件，且已打开「Worker 默认使用 WorkflowX」 | 新启动或重新启动的 Worker 使用所选规则。开关默认关闭。派工、报告、原生审批和其他继承扩展的隔离继续由 Worker 宿主管理。已打开开关但服务不可用时，启动报告原因。 |

清晰的工程实施任务默认走 `xdo`，普通 `xdo` 无需创建 Task。已有记录过时或产生长期决策时按 `noteX` 维护 Note。项目原有约定继续生效，本次明确指定的模式、只分析或跳过要求优先。`xdel` 和 `xflow` 由具备相应能力的宿主实际委派和评审。受管 Worker 的原生子代理权限仍由宿主控制。[会话配置](../../../src/main/plugins/session-mcp.ts) · [Worker 适配](../../../src/main/janus/superagent/workflow-mcp.ts)

已启用插件的普通 Codex 终端通过 CLI 读取本次启动生效的 MCP 名称。已登记相同启动器时复用其工具权限和超时设置。其他同名服务在本次会话中停用，插件使用空闲名称。Codex Worker 从原生线程的隔离配置中选择名称。Claude 终端使用会话参数，Claude Worker 使用独立的服务清单。上述选择不写入用户或项目配置。[Codex 会话适配](../../../src/main/plugins/codex-session-mcp.ts)

### 版本同步与首发

1. 上游推送与 MCP 包版本一致的 `mcp-vX.Y.Z` 标签，CI 发布可执行文件、压缩包及提交与摘要元数据。配置 `JANUSX_SYNC_TOKEN` 后通知 JanusX。JanusX 也支持定时检查和手动指定标签。
2. JanusX 校验正式 Release、标签对应的提交以及下载内容。已经锁定的同版本发生变化时，校验失败。新版本通过签名包安装与协议测试后，CI 以独立 PR 提交上游锁、压缩包和市场插件版本更新。[同步工作流](../../../.github/workflows/sync-workflowx.yml)
3. 兼容桌面版公开后，发布流水线校验上游公开附件、使用 JanusX 正式签名、上传到 `TreeX-xx/JanusX-Plugins`，再从公开地址核验并更新签名目录。首发需要上游标签、已发布的 0.9.13、既有签名密钥及对插件发行仓库有写权限的 `JANUSX_PLUGIN_RELEASE_TOKEN`。SuperAgent 设置界面随 0.9.13 对应的插件 **0.1.2** 交付。[发布入口](../../../.github/workflows/release-workflowx.yml) · [签名与目录发布](../../../.github/workflows/release-plugin.yml)

### 本地验收

- 空目录中的 MCP 客户端读到 47 份规则与模板。测试签名包在全新配置中安装、启用、更新、回退和卸载。旧连接保留原规则，新连接读到新版内容。卸载后项目 Note 与用户已有的同名客户端配置保留。[签名包与生命周期回归](../../../tests/unit/workflowx-plugin.test.ts)
- 普通项目聊天通过真实 MCP 读取规则并执行受控文件修改。真实 Codex CLI 在无预装规则的仓库中修复代码并通过检查。在已有 WorkflowX 规则的仓库中，同一修复只执行一次，原有规则文件保持原样。两次机械修复均未生成 Note 或 Task。有写权限时原位更新已变更的决策，默认沙箱保护 Note 目录时报告权限限制。明确要求只分析并跳过时，工作树保持干净。[普通聊天回归](../../../tests/unit/llm/chat-turn-guard.test.ts)
- 在 macOS 上，两种原生 Worker 通过本地测试模型服务读取了 `xdo` 规则并提交报告。已有同名 HTTP 服务时，Codex 终端和 Worker 均接入了选中插件。Claude 终端完成修复，Worker 保留原生审批。Claude 守护进程明确拒收首条派工并报告仍在启动时，宿主等待后重试，等待上限为十秒。回执丢失时不会重发。另行使用 Claude 在线服务的验收遇到 HTTP 429。[Codex 终端和 Worker](../../../tests/unit/darwin-managed-codex.test.ts) · [Claude 终端和 Worker](../../../tests/unit/claude-worker-native.test.ts) · [派工回执回归](../../../tests/unit/claude-conversation.test.ts)
- 上游协议测试覆盖 `xdel` 和 `xflow` 规则读取。真实委派和独立评审未在本次 `xdo` 验收中运行。
- 上游版本同步的测试覆盖规则变更、移动标签、损坏产物和重复运行。当前状态为本地候选版本，公开的上游标签、0.9.13 桌面版与市场目录按正式发版流程交付。[同步回归](../../../tests/plugins/workflowx-sync.test.mjs)

## Alternatives considered

同步 Skills 到仓库适合希望把工程约定纳入版本控制的团队，但把它作为市场安装方式会给用户项目增加配置文件，也增加卸载成本。在 JanusX 再维护一份规则容易与上游产生版本偏差。在会话启动时拉取上游主分支，则无法仅凭已安装版本复现一次任务采用的规则。

## Consequences

现有清理已完成。提交 `3de3466a` 移除了普通 Worker 提示词中默认维护 Note 的要求，`9de49950` 移除了桌面专用的 WorkflowX 安装检测、聊天流程注入和内置执行入口。工作流规则由上游 MCP 提供。桌面端保留用户选择、稳定启动器和会话适配，默认 Worker 提示词不承担 Note 维护。[旧接入与历史读取](../blueprint/workflowx-v2-adoption.md)

蓝图的 `janusx-note` 为终端提供项目 Note 读写和已有审核建议，可在未安装 WorkflowX 时独立使用。通用插件 MCP 启动器负责校验并运行已安装的包，`janus_worker` 负责向受管 Worker 提供派工内容和接收执行报告。这些入口各有现用调用方。旧版终端注册的 `note-mcp` 启动文件仍指向蓝图服务。[蓝图 Note MCP](../blueprint/note-mcp.md) · [兼容启动入口](../../../src/main/plugins/note-mcp-launcher.ts)
